import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import {
  AudioInputData,
  SustainabilityReport,
} from '../../models/sustainability.models';
import { ConfigService } from '../../services/config.service';
import { GeminiAudioService } from '../../services/gemini-audio.service';
import { ReportHistoryService } from '../../services/report-history.service';
import { SheetsService } from '../../services/sheets.service';
import { formatBytes, formatDuration, isNoStoreMentioned } from '../../utils/formatters';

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
  private readonly geminiService = inject(GeminiAudioService);

  protected readonly audioInput = signal<AudioInputData | null>(null);
  protected readonly dragActive = signal(false);
  protected readonly isRecording = signal(false);
  protected readonly autoSubmitOnStop = signal(true);
  protected readonly recordingSeconds = signal(0);
  protected readonly stage = signal<AnalysisStage>('idle');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly warningMessage = signal<string | null>(null);
  protected readonly copiedField = signal<string | null>(null);

  protected readonly currentReport = computed<SustainabilityReport | null>(() =>
    this.reportHistory.selectedReport(),
  );

  protected readonly isBusy = computed(() => this.stage() === 'analyzing-gemini');

  private mediaRecorder: MediaRecorder | null = null;
  private mediaStream: MediaStream | null = null;
  private recordingChunks: Blob[] = [];
  private recordingIntervalId: ReturnType<typeof setInterval> | null = null;

  protected readonly formatBytes = formatBytes;
  protected readonly formatDuration = formatDuration;
  protected readonly isNoStoreMentioned = isNoStoreMentioned;

  ngOnDestroy(): void {
    this.stopRecordingInternal(true);
    this.revokeCurrentAudioUrl();
  }

  protected onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragActive.set(true);
  }

  protected onDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.dragActive.set(false);
  }

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragActive.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      this.setUploadedAudio(file);
    }
  }

  protected onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      this.setUploadedAudio(file);
    }
    input.value = '';
  }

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
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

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

  protected clearAudio(): void {
    this.revokeCurrentAudioUrl();
    this.audioInput.set(null);
    this.errorMessage.set(null);
    this.warningMessage.set(null);
  }

  protected async analyzeCurrentAudio(): Promise<void> {
    const audio = this.audioInput();
    if (!audio || this.isBusy()) return;

    this.errorMessage.set(null);
    this.warningMessage.set(null);
    this.stage.set('analyzing-gemini');

    try {
      const response = await this.geminiService.analyzeAudio(audio);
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
    } catch (err) {
      this.stage.set('idle');
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Error inesperado analizando el audio.',
      );
    }
  }

  protected async retryPersistReport(reportId: string): Promise<void> {
    this.errorMessage.set(null);
    this.warningMessage.set(null);
    const updated = await this.reportHistory.persistToGoogleSheets(reportId);
    if (updated.sheetsSyncStatus !== 'synced' && updated.sheetsSyncError) {
      this.warningMessage.set(updated.sheetsSyncError);
    }
  }

  protected async runDemo(withStore: boolean): Promise<void> {
    this.errorMessage.set(null);
    this.warningMessage.set(null);
    await this.reportHistory.createDemoReport(withStore);
  }

  protected recalculateCurrentSupervisor(): void {
    this.reportHistory.recalculateSupervisors();
  }

  protected copyJson(report: SustainabilityReport): void {
    const payload = {
      ID: report.id,
      FECHA: report.fecha,
      TRANCRIPCION: report.transcripcion,
      'RESUMEN DE LA TRANSCRIPCION': report.resumen,
      'SIGUIENTES PASOS': report.siguientesPasos,
      TIENDA: report.tienda,
      'SUPERVISOR TIENDA': report.supervisorTienda,
    };
    this.copyToClipboard(JSON.stringify(payload, null, 2), 'json');
  }

  protected copyTranscription(report: SustainabilityReport): void {
    this.copyToClipboard(report.transcripcion, 'transcription');
  }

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

  private replaceAudio(next: AudioInputData): void {
    this.revokeCurrentAudioUrl();
    this.audioInput.set(next);
  }

  private revokeCurrentAudioUrl(): void {
    const prev = this.audioInput();
    if (prev?.objectUrl) {
      URL.revokeObjectURL(prev.objectUrl);
    }
  }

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

  private stopRecordingInternal(discard: boolean): void {
    if (this.recordingIntervalId) {
      clearInterval(this.recordingIntervalId);
      this.recordingIntervalId = null;
    }
    this.isRecording.set(false);

    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      if (discard) {
        this.mediaRecorder.onstop = null;
      }
      this.mediaRecorder.stop();
    } else {
      this.cleanupMediaStream();
    }
  }

  private cleanupMediaStream(): void {
    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        track.stop();
      }
      this.mediaStream = null;
    }
    this.mediaRecorder = null;
  }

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
