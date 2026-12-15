import {
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  AudioInputData,
  SustainabilityReport,
} from '../../models/sustainability.models';
import { ConfigService } from '../../services/config.service';
import { GeminiAudioService } from '../../services/gemini-audio.service';
import { ReportHistoryService } from '../../services/report-history.service';
import { SheetsService } from '../../services/sheets.service';
import { UserSessionService } from '../../services/user-session.service';
import { formatBytes, formatDuration, isNoStoreMentioned } from '../../utils/formatters';

/** Etapas visuales del flujo de procesamiento de audio con Gemini y Google Sheets. */
type AnalysisStage = 'idle' | 'analyzing-gemini' | 'done';

/**
 * Panel principal de captura de audio: grabación en vivo (`MediaRecorder`) desde el botón
 * central y carga de archivos desde dispositivo, con ficha inmediata de resultados de IA.
 */
@Component({
  selector: 'app-audio-analyzer',
  standalone: true,
  imports: [],
  templateUrl: './audio-analyzer.html',
  styleUrl: './audio-analyzer.scss',
})
export class AudioAnalyzerComponent implements OnDestroy {
  protected readonly configService = inject(ConfigService);
  protected readonly sheetsService = inject(SheetsService);
  protected readonly reportHistory = inject(ReportHistoryService);
  protected readonly userSession = inject(UserSessionService);
  private readonly geminiService = inject(GeminiAudioService);

  /** Audio actualmente capturado o seleccionado en espera/después de análisis. */
  protected readonly audioInput = signal<AudioInputData | null>(null);
  /** Resalta visualmente la tarjeta de carga al arrastrar un archivo sobre ella. */
  protected readonly dragActive = signal(false);
  /** Nivel instantáneo de volumen del micrófono [0..1] para animar el aura al grabar. */
  protected readonly micAudioLevel = signal(0);
  /** Verdadero mientras el micrófono del navegador está grabando chunks de voz. */
  protected readonly isRecording = signal(false);
  /** Controla si al detener la grabación se dispara de inmediato `analyzeCurrentAudio()`. */
  protected readonly autoSubmitOnStop = signal(true);
  /** Contador de segundos transcurridos durante una grabación en curso. */
  protected readonly recordingSeconds = signal(0);
  /** Etapa actual del análisis (`idle`, `analyzing-gemini`, `done`). */
  protected readonly stage = signal<AnalysisStage>('idle');
  /** Mensaje dinámico de progreso transmitido en tiempo real desde `/api/analyze`. */
  protected readonly progressStatus = signal<string>(
    'Consultando Supervisores, analizando audio con Gemini y guardando en Registro...',
  );
  /** Mensaje de error bloqueante mostrado bajo la zona de captura o botón analizar. */
  protected readonly errorMessage = signal<string | null>(null);
  /** Advertencia parcial (p. ej. Gemini respondió pero faltó escribir en Sheets). */
  protected readonly warningMessage = signal<string | null>(null);
  /** Bandera temporal (`transcription`) para confirmar visualmente copiado en portapapeles. */
  protected readonly copiedField = signal<string | null>(null);
  /** Reporte recién creado mostrado en la ventana emergente de confirmación con chulito. */
  protected readonly successPopupReport = signal<SustainabilityReport | null>(null);
  /** Resalta brevemente la ficha recién renderizada tras hacer auto-scroll. */
  protected readonly highlightResult = signal(false);

  /** Referencia al card inferior de resultado para hacer scroll automático al registrar un reporte. */
  private readonly resultCard = viewChild<ElementRef<HTMLElement>>('resultCard');

  /** Ficha del reporte actualmente seleccionado para mostrarse debajo de los controles. */
  protected readonly currentReport = computed<SustainabilityReport | null>(() =>
    this.reportHistory.selectedReport(),
  );

  /** Señal derivada que bloquea controles duplicados mientras Gemini procesa el audio. */
  protected readonly isBusy = computed(() => this.stage() === 'analyzing-gemini');

  private mediaRecorder: MediaRecorder | null = null;
  private mediaStream: MediaStream | null = null;
  private recordingChunks: Blob[] = [];
  private recordingIntervalId: ReturnType<typeof setInterval> | null = null;
  private audioContext: AudioContext | null = null;
  private analyserNode: AnalyserNode | null = null;
  private levelRafId: number | null = null;
  private scrollTimerId: ReturnType<typeof setTimeout> | null = null;
  private successTimerId: ReturnType<typeof setTimeout> | null = null;
  private highlightTimerId: ReturnType<typeof setTimeout> | null = null;

  protected readonly formatBytes = formatBytes;
  protected readonly formatDuration = formatDuration;
  protected readonly isNoStoreMentioned = isNoStoreMentioned;

  /** Cierra la ventana emergente de confirmación al presionar Escape y enfoca el reporte abajo. */
  @HostListener('document:keydown.escape')
  protected onEscapeKey(): void {
    if (this.successPopupReport()) {
      this.dismissSuccessPopup();
    }
  }

  /** Libera micrófono activo, temporizadores de UI y ObjectURL del audio al destruir el componente. */
  ngOnDestroy(): void {
    this.clearCelebrationTimers();
    this.stopRecordingInternal(true);
    this.revokeCurrentAudioUrl();
  }

  /** Activa el estado visual de arrastre cuando se acerca un archivo de audio. */
  protected onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragActive.set(true);
  }

  /** Desactiva el estado visual de arrastre al salir del área de carga. */
  protected onDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.dragActive.set(false);
  }

  /** Recibe el primer archivo soltado en la tarjeta y valida su formato de audio. */
  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragActive.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      this.setUploadedAudio(file);
    }
  }

  /** Procesa el archivo elegido desde `<input type="file">` y limpia el input para reutilizarlo. */
  protected onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      this.setUploadedAudio(file);
    }
    input.value = '';
  }

  /**
   * Alterna entre iniciar y detener la grabación en vivo con `MediaRecorder`.
   * Al detener, ensambla el `Blob` y, si `autoSubmitOnStop` está activo, envía a Gemini.
   */
  protected async onBigRecordButtonClick(): Promise<void> {
    if (this.isBusy()) return;

    if (this.isRecording()) {
      this.stopRecordingInternal(false);
      return;
    }

    this.errorMessage.set(null);
    this.warningMessage.set(null);

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      this.errorMessage.set(
        'Tu navegador no soporta grabación de micrófono directa. Usa el botón de abajo para subir un archivo de audio.',
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.mediaStream = stream;
      this.recordingChunks = [];

      const mimeType = this.pickRecorderMimeType();
      // Comprime la voz (~32 kbps) para acelerar subida desde celular y análisis en Gemini.
      const recorder = this.createVoiceRecorder(stream, mimeType);

      this.mediaRecorder = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          this.recordingChunks.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const finalMime = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(this.recordingChunks, { type: finalMime });
        const duration = this.recordingSeconds();
        const ext = finalMime.includes('ogg')
          ? 'ogg'
          : finalMime.includes('mp4')
            ? 'm4a'
            : 'webm';
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

        if (blob.size > 0) {
          this.replaceAudio({
            blob,
            fileName: `audio_tienda_${stamp}.${ext}`,
            mimeType: finalMime,
            sizeBytes: blob.size,
            durationSeconds: duration,
            source: 'recording',
            objectUrl: URL.createObjectURL(blob),
          });

          if (this.autoSubmitOnStop() && this.configService.apiReachable()) {
            void this.analyzeCurrentAudio();
          }
        }

        this.cleanupMediaStream();
      };

      recorder.start(250);
      this.isRecording.set(true);
      this.recordingSeconds.set(0);
      this.startAudioLevelMonitor(stream);
      this.recordingIntervalId = setInterval(() => {
        this.recordingSeconds.update((v) => v + 1);
      }, 1000);
    } catch {
      this.cleanupMediaStream();
      this.errorMessage.set(
        'No se pudo activar el micrófono. Concede permiso al navegador o sube un audio desde tu dispositivo.',
      );
    }
  }

  /** Actualiza la duración exacta del audio una vez que el reproductor `<audio>` lee sus metadatos. */
  protected onAudioMetadataLoaded(event: Event): void {
    const audioEl = event.target as HTMLAudioElement;
    const current = this.audioInput();
    if (!current) return;
    if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
      this.audioInput.set({
        ...current,
        durationSeconds: audioEl.duration,
      });
    }
  }

  /** Limpia el audio cargado, revoca su URL temporal y reinicia alertas en pantalla. */
  protected clearAudio(): void {
    this.revokeCurrentAudioUrl();
    this.audioInput.set(null);
    this.errorMessage.set(null);
    this.warningMessage.set(null);
  }

  /** Envía el audio actual a `/api/analyze`, registra el resultado y refresca el directorio si estaba vacío. */
  protected async analyzeCurrentAudio(): Promise<void> {
    const audio = this.audioInput();
    if (!audio || this.isBusy()) return;

    if (!this.userSession.hasActiveUser()) {
      this.warningMessage.set(
        'Antes de enviar el reporte, selecciona arriba qué persona tiene la sesión iniciada (pestaña Usuarios).',
      );
      return;
    }

    this.errorMessage.set(null);
    this.warningMessage.set(null);
    this.progressStatus.set(
      'Enviando audio al servidor de Sostenibilidad y consultando Supervisores...',
    );
    this.stage.set('analyzing-gemini');

    try {
      const response = await this.geminiService.analyzeAudio(audio, (statusText) => {
        this.progressStatus.set(statusText);
      });
      this.reportHistory.recordAnalyzedReport(response.report);

      if (response.warning) {
        this.warningMessage.set(
          `Análisis completado y guardado localmente, pero falló la escritura en Google Sheets: ${response.warning}`,
        );
      }

      if (this.sheetsService.entries().length === 0 && this.configService.hasSheetsConfig()) {
        void this.sheetsService.syncDirectory().catch(() => {
          // Opcional en UI.
        });
      }

      this.stage.set('done');
      this.celebrateCreatedReport(response.report);
    } catch (err) {
      this.stage.set('idle');
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Error inesperado analizando el audio.',
      );
    }
  }

  /** Reintenta guardar en la pestaña `Registro` un reporte previamente analizado. */
  protected async retryPersistReport(reportId: string): Promise<void> {
    this.errorMessage.set(null);
    this.warningMessage.set(null);
    const updated = await this.reportHistory.persistToGoogleSheets(reportId);
    if (updated.sheetsSyncStatus !== 'synced' && updated.sheetsSyncError) {
      this.warningMessage.set(updated.sheetsSyncError);
    }
  }

  /** Cierra la ventana emergente de éxito y asegura el enfoque visual en la ficha del reporte. */
  protected dismissSuccessPopup(): void {
    if (this.successTimerId) {
      clearTimeout(this.successTimerId);
      this.successTimerId = null;
    }
    this.successPopupReport.set(null);
    this.scrollToLatestReport();
  }

  /** Recalcula los supervisores del historial local contra el maestro `Supervisores` vigente. */
  protected recalculateCurrentSupervisor(): void {
    this.reportHistory.recalculateSupervisors();
  }

  /** Copia al portapapeles el texto literal de la transcripción generada por Gemini. */
  protected copyTranscription(report: SustainabilityReport): void {
    this.copyToClipboard(report.transcripcion, 'transcription');
  }

  /** Muestra confirmación emergente con chulito, resalta la ficha nueva y baja la pantalla. */
  private celebrateCreatedReport(report: SustainabilityReport): void {
    this.clearCelebrationTimers();
    this.successPopupReport.set(report);
    this.highlightResult.set(true);

    // Espera un ciclo breve para asegurar que `#resultCard` ya exista en el DOM tras el signal.
    this.scrollTimerId = setTimeout(() => {
      this.scrollToLatestReport();
      this.scrollTimerId = null;
    }, 90);

    this.successTimerId = setTimeout(() => {
      this.successPopupReport.set(null);
      this.successTimerId = null;
      this.scrollToLatestReport();
    }, 2600);

    this.highlightTimerId = setTimeout(() => {
      this.highlightResult.set(false);
      this.highlightTimerId = null;
    }, 3600);
  }

  /** Desplaza suavemente la ventana hasta la ficha del reporte recién creado debajo del grabador. */
  private scrollToLatestReport(): void {
    const el = this.resultCard()?.nativeElement;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  /** Cancela temporizadores activos de confirmación y desplazamiento para evitar fugas. */
  private clearCelebrationTimers(): void {
    if (this.scrollTimerId) {
      clearTimeout(this.scrollTimerId);
      this.scrollTimerId = null;
    }
    if (this.successTimerId) {
      clearTimeout(this.successTimerId);
      this.successTimerId = null;
    }
    if (this.highlightTimerId) {
      clearTimeout(this.highlightTimerId);
      this.highlightTimerId = null;
    }
  }

  /** Valida extensión/MIME del archivo subido y reemplaza el audio activo en memoria. */
  private setUploadedAudio(file: File): void {
    this.errorMessage.set(null);
    this.warningMessage.set(null);

    const isAudio =
      file.type.startsWith('audio/') ||
      /\.(mp3|wav|ogg|m4a|aac|flac|webm|opus|3gp)$/i.test(file.name);

    if (!isAudio) {
      this.errorMessage.set(
        `El archivo "${file.name}" no es un formato de audio válido (usa MP3, WAV, M4A, OGG, WEBM, AAC o FLAC).`,
      );
      return;
    }

    this.replaceAudio({
      blob: file,
      fileName: file.name,
      mimeType: file.type || 'audio/mp3',
      sizeBytes: file.size,
      source: 'upload',
      objectUrl: URL.createObjectURL(file),
    });
  }

  /** Reemplaza el audio activo revocando antes el ObjectURL previo para evitar fugas de memoria. */
  private replaceAudio(next: AudioInputData): void {
    this.revokeCurrentAudioUrl();
    this.audioInput.set(next);
  }

  /** Libera la URL `blob:` generada localmente en el navegador cuando ya no se usa. */
  private revokeCurrentAudioUrl(): void {
    const prev = this.audioInput();
    if (prev?.objectUrl) {
      URL.revokeObjectURL(prev.objectUrl);
    }
  }

  /** Instancia `MediaRecorder` con bitrate optimizado para voz (32 kbps) y fallback seguro. */
  private createVoiceRecorder(stream: MediaStream, mimeType: string): MediaRecorder {
    const options: MediaRecorderOptions = mimeType
      ? { mimeType, audioBitsPerSecond: 32_000 }
      : { audioBitsPerSecond: 32_000 };
    try {
      return new MediaRecorder(stream, options);
    } catch {
      return mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    }
  }

  /** Selecciona el primer códec de grabación soportado por el navegador (priorizando Opus). */
  private pickRecorderMimeType(): string {
    const candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/ogg;codecs=opus',
      'audio/mp4',
    ];
    for (const mime of candidates) {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    }
    return '';
  }

  /** Inicia lectura en tiempo real del nivel de volumen (`AudioContext` + `AnalyserNode`) para animar el aura. */
  private startAudioLevelMonitor(stream: MediaStream): void {
    this.stopAudioLevelMonitor();
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);

      const samples = new Uint8Array(analyser.fftSize);
      this.audioContext = ctx;
      this.analyserNode = analyser;

      const tick = () => {
        if (!this.analyserNode || !this.isRecording()) {
          this.micAudioLevel.set(0);
          return;
        }
        this.analyserNode.getByteTimeDomainData(samples);
        let sumSquares = 0;
        for (let i = 0; i < samples.length; i++) {
          const normalized = (samples[i] - 128) / 128;
          sumSquares += normalized * normalized;
        }
        const rms = Math.sqrt(sumSquares / samples.length);
        // Amplifica la voz real filtrando ruido de fondo leve para expandir el aura suavemente.
        const rawLevel = rms < 0.015 ? 0 : Math.min(1, (rms - 0.015) * 4.2);
        const smoothed = this.micAudioLevel() * 0.45 + rawLevel * 0.55;
        this.micAudioLevel.set(Number(smoothed.toFixed(3)));
        this.levelRafId = requestAnimationFrame(tick);
      };

      this.levelRafId = requestAnimationFrame(tick);
    } catch {
      // Si el navegador restringe Web Audio API, mantiene la grabación normal sin animación extra.
    }
  }

  /** Detiene el análisis de volumen en vivo y libera `AudioContext` / `requestAnimationFrame`. */
  private stopAudioLevelMonitor(): void {
    if (this.levelRafId !== null) {
      cancelAnimationFrame(this.levelRafId);
      this.levelRafId = null;
    }
    this.analyserNode = null;
    if (this.audioContext) {
      void this.audioContext.close().catch(() => {});
      this.audioContext = null;
    }
    this.micAudioLevel.set(0);
  }

  /** Detiene cronómetro y `MediaRecorder`, opcionalmente descartando el audio al destruir vista. */
  private stopRecordingInternal(discard: boolean): void {
    if (this.recordingIntervalId) {
      clearInterval(this.recordingIntervalId);
      this.recordingIntervalId = null;
    }
    this.isRecording.set(false);
    this.stopAudioLevelMonitor();

    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      if (discard) {
        this.mediaRecorder.onstop = null;
      }
      this.mediaRecorder.stop();
    } else {
      this.cleanupMediaStream();
    }
  }

  /** Cierra todas las pistas de hardware (`MediaStreamTrack`) para apagar el indicador de micrófono. */
  private cleanupMediaStream(): void {
    this.stopAudioLevelMonitor();
    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        track.stop();
      }
      this.mediaStream = null;
    }
    this.mediaRecorder = null;
  }

  /** Escribe texto en el portapapeles y activa una confirmación visual durante 2 segundos. */
  private async copyToClipboard(text: string, fieldKey: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.copiedField.set(fieldKey);
      setTimeout(() => {
        if (this.copiedField() === fieldKey) {
          this.copiedField.set(null);
        }
      }, 2000);
    } catch {
      // Ignore clipboard errors.
    }
  }
}
