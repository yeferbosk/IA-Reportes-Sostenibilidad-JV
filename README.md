<!-- Banner Principal Animado en Paleta Oficial Juan Valdez (#D70021) -->
<p align="center">
  <img src="https://capsule-render.vercel.app/api?type=waving&color=0:8c0015,100:d70021&height=200&section=header&text=Juan%20Valdez%C2%AE%20Sostenibilidad%20IA&fontSize=34&fontColor=ffffff&animation=fadeIn&fontAlignY=38&desc=Reportes%20de%20Visitas%20e%20Incidencias%20%C2%B7%20%C3%81rea%20de%20Sostenibilidad%20Procafecol&descSize=16&descAlignY=58" alt="Banner Juan Valdez Sostenibilidad IA" width="100%" />
</p>

<p align="center">
  <img src="./public/assets/logo_juan_valdez.png" alt="Logo Oficial Juan Valdez" width="120" />
</p>

<p align="center">
  <a href="https://git.io/typing-svg">
    <img src="https://readme-typing-svg.demolab.com?font=Plus+Jakarta+Sans&weight=700&size=21&pause=1100&color=D70021&center=true&vCenter=true&width=680&lines=Angular+21+Standalone+%2B+Signals+(Mobile-First);Gemini+2.5+Flash+Multimodal+%2B+JSON+Schema;Serverless+Netlify+Functions+%2B+RS256+JWT;Google+Sheets+API+v4+como+Base+de+Datos" alt="Typing SVG" />
  </a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Angular-21.0.0-D70021?style=for-the-badge&logo=angular&logoColor=white" alt="Angular 21" />
  <img src="https://img.shields.io/badge/TypeScript-5.9-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Gemini_2.5_Flash-Multimodal_AI-8E75B2?style=for-the-badge&logo=googlegemini&logoColor=white" alt="Gemini 2.5 Flash" />
  <img src="https://img.shields.io/badge/Google_Sheets-Service_Account_v4-166534?style=for-the-badge&logo=googlesheets&logoColor=white" alt="Google Sheets" />
  <img src="https://img.shields.io/badge/Netlify_Functions-Serverless-00C7B7?style=for-the-badge&logo=netlify&logoColor=white" alt="Netlify Functions" />
  <img src="https://img.shields.io/badge/Vitest-4.0.8-6E9F18?style=for-the-badge&logo=vitest&logoColor=white" alt="Vitest" />
</p>

---

## 🎯 Propósito del Proyecto

<table>
  <tr>
    <td width="62%" valign="top">
      <p>
        Aplicación web <strong>Mobile-First</strong> desarrollada específicamente para <strong>supervisores y profesionales del Área de Sostenibilidad de Procafecol S.A. (Juan Valdez®)</strong>. Está diseñada como herramienta de campo para usar durante las <strong>visitas a tiendas</strong>, permitiendo grabar notas de voz o cargar audios para documentar <strong>incidencias</strong> o el <strong>estado general de sostenibilidad</strong> de cada punto de venta de manera ágil y estandarizada.
      </p>
      <blockquote>
        <strong>Importante sobre el flujo de usuario:</strong> este aplicativo <strong>no está dirigido al personal operativo de las tiendas</strong>, sino exclusivamente al equipo de Sostenibilidad y supervisores que realizan recorridos, auditorías o visitas de seguimiento y necesitan centralizar sus hallazgos en Google Sheets sin digitar formularios extensos desde el celular.
      </blockquote>
      <ul>
        <li>👥 <strong>Enfocado en visitas de campo:</strong> pensado para que el supervisor o analista de Sostenibilidad reporte por voz novedades ambientales, incidencias o estado de cumplimiento al recorrer cada tienda.</li>
        <li>🎙️ <strong>Grabación directa en móvil (1-tap):</strong> botón central optimizado para captura inmediata mediante <code>MediaRecorder</code> Web API o carga de notas de voz grabadas durante la visita.</li>
        <li>🧠 <strong>IA Multimodal con catálogo vivo de tiendas:</strong> antes de analizar el audio, el backend lee la pestaña <code>Supervisores</code> y le entrega el listado oficial a <strong>Gemini 2.5 Flash</strong> para identificar la tienda evaluada (o marcar <code>"Sin tienda mencionada"</code> en reportes transversales).</li>
        <li>🔎 <strong>Asignación automática de responsable (<code>SUPERVISOR TIENDA</code>):</strong> normaliza prefijos (<code>TJV</code>, <code>TVJ</code>, <code>CC</code>), tildes y variaciones del lenguaje hablado con distancia de Levenshtein + similitud de Jaccard para vincular automáticamente la tienda visitada con su supervisor asignado.</li>
        <li>🔐 <strong>Seguridad Cero-Secretos en el navegador:</strong> ni la <code>GEMINI_API_KEY</code> ni la llave privada de Google Cloud se exponen en el frontend compilado.</li>
      </ul>
    </td>
    <td width="38%" align="center">
      <img src="https://media.giphy.com/media/qgQUggAC3Pfv687qPC/giphy.gif" alt="Desarrollo Web e Inteligencia Artificial" width="290" />
    </td>
  </tr>
</table>

### 📋 Escenarios Reales de Uso en Visitas de Campo

| Escenario durante la visita | Qué dicta el Supervisor / Área de Sostenibilidad | Resultado automático en `Registro` |
| :--- | :--- | :--- |
| **🚨 Reporte de Incidencia** | *"Estoy de visita en la tienda Marriott, el punto ecológico de barra tiene la bolsa verde dañada y falta señalización de residuos..."* | Identifica `TJV MARRIOT`, cruza al supervisor responsable (`Yeferson Acosta`), redacta resumen ejecutivo y lista acciones correctivas en `SIGUIENTES PASOS`. |
| **✅ Reporte de Estado de Visita** | *"Revisión mensual en Puente Aéreo: separación de borra de café al día, vasos reutilizables activos y sin novedades..."* | Identifica `TVJ PUENTE AEREO`, asigna su supervisor (`Diana Pinzon`), deja trazabilidad histórica con fecha exacta `AAAA/MM/DD:HH:MM:SS`. |
| **📣 Reporte General sin Tienda** | *"Recordatorio para la campaña regional de empaques compostables del próximo mes..."* | Detecta que no se evaluó una sede puntual, registra `"Sin tienda mencionada"` y conserva los siguientes pasos en la bitácora del área. |

---

## 🧭 Tabla de Contenidos

- [Stack Tecnológico](#-stack-tecnológico)
- [Arquitectura del Sistema](#-arquitectura-del-sistema)
- [Flujo End-to-End de Análisis](#-flujo-end-to-end-de-análisis)
- [Decisiones de Ingeniería y Buenas Prácticas](#-decisiones-de-ingeniería-y-buenas-prácticas)
- [Estructura y Esquema de Datos](#-estructura-y-esquema-de-datos)
- [Ejecución Local y Despliegue en Netlify](#-ejecución-local-y-despliegue-en-netlify)

---

## 🛠️ Stack Tecnológico

<p align="center">
  <img src="https://skillicons.dev/icons?i=angular,ts,scss,nodejs,netlify,git" alt="Stack Tecnológico" />
</p>

| Capa | Tecnología | Rol dentro de la solución |
| :--- | :--- | :--- |
| **Frontend UI** | **Angular 21** (`Standalone Components`, `Signals`, `@if`/`@for`) | Interfaz **Mobile-First** con barra de navegación inferior en celulares, grabación en vivo y exportación CSV/JSON. |
| **Estilos & Marca** | **SCSS Modular** + CSS Custom Properties | Paleta corporativa oficial extraída del branding Juan Valdez (`#D70021` y `#FFFFFF`) respetando presupuestos de bundle (`< 4 kB`). |
| **Backend Serverless** | **Netlify Functions v2** (Node.js ESM sin dependencias externas) | Endpoints `/api/health`, `/api/supervisores`, `/api/registro` y `/api/analyze`. |
| **Autenticación Cloud** | **JWT RS256 nativo** (`node:crypto`) + Google Service Account | Firma aserciones PKCS#8 en memoria contra `oauth2.googleapis.com/token` con caché de 59 minutos, evitando login OAuth en celulares. |
| **IA Generativa** | **Google Gemini 2.5 Flash** (`responseSchema` JSON estricto) | Transcripción fiel, resumen ejecutivo, plan de acción (`SIGUIENTES PASOS`) e identificación exacta de tienda. |
| **Persistencia (BD)** | **Google Sheets API v4** | Pestaña `Supervisores` como maestro de consulta y pestaña `Registro` como base de datos transaccional. |
| **Testing** | **Vitest 4** + Angular `TestBed` | Pruebas unitarias de formateo estricto de fechas, emparejamiento difuso, servicios y renderizado. |

---

## 🏗️ Arquitectura del Sistema

El proyecto separa estrictamente la **capa de presentación (Angular SPA)** de la **capa de integración y credenciales (Netlify Functions)**, permitiendo desplegar ambos juntos desde un único repositorio sin administrar servidores dedicados ni exponer llaves privadas al cliente.

```mermaid
flowchart LR
    subgraph Client["📱 Navegador / Celular (Angular 21 SPA)"]
        UI["AudioAnalyzer · Reportes · Estadísticas · Tiendas"]
        REC["MediaRecorder API / File Input"]
        SVC["Services (Config · Sheets · GeminiAudio · History)"]
        REC --> UI --> SVC
    end

    subgraph Serverless["⚡ Netlify Functions / Servidor Local (/api/*)"]
        AUTH["ServiceAccountTokenManager\n(JWT RS256 + Caché 59 min)"]
        CORE["sustainability-core.mjs\n(Mappers + Fuzzy Matcher)"]
        FN_SUP["GET /api/supervisores"]
        FN_REG["GET/POST /api/registro"]
        FN_ANA["POST /api/analyze"]
    end

    subgraph Cloud["☁️ Google Cloud & AI"]
        OAUTH["oauth2.googleapis.com/token"]
        GEMINI["Gemini 2.5 Flash API\n(Audio + JSON Schema)"]
        SHEETS["Google Sheets API v4\n(Supervisores & Registro)"]
    end

    SVC -->|"HTTP /api/*"| Serverless
    FN_SUP --> AUTH
    FN_REG --> AUTH
    FN_ANA --> AUTH
    AUTH -->|"JWT firmado PKCS#8"| OAUTH
    FN_ANA -->|"Base64 Audio + Catálogo"| GEMINI
    FN_SUP & FN_REG & FN_ANA -->|"Bearer Token"| SHEETS
```

---

## 🔄 Flujo End-to-End de Análisis

```mermaid
sequenceDiagram
    actor U as Supervisor / Área de Sostenibilidad (Móvil)
    participant A as Angular Frontend
    participant F as Netlify Function (/api/analyze)
    participant S as Google Sheets (Supervisores & Registro)
    participant G as Gemini 2.5 Flash

    U->>A: En visita a tienda, graba o sube reporte de incidencia/estado
    A->>F: POST /api/analyze (audioBase64 + mimeType)
    F->>S: Lee rango Supervisores!A:B (Cuenta de Servicio)
    S-->>F: Listado vivo TIENDA → SUPERVISOR
    F->>G: Envía audio + catálogo Supervisores + responseSchema
    G-->>F: JSON estricto (transcripcion, resumen, pasos, tienda)
    F->>S: Lee IDs de Registro!A:G para evitar colisiones
    Note over F: Genera ID (JV-SOST-AAAAMMDD-NNN)<br/>Fecha local AAAA/MM/DD:HH:MM:SS<br/>Cruza TIENDA visitada → SUPERVISOR TIENDA
    F->>S: POST Registro!A:G:append (7 columnas)
    S-->>F: HTTP 200 (Fila persistida)
    F-->>A: Ficha completa + estado "synced"
    A-->>U: Muestra resultado y actualiza Estadísticas y Reportes
```

---

## 💡 Decisiones de Ingeniería y Buenas Prácticas

1. **¿Por qué Cuenta de Servicio en Serverless y no directamente desde Angular?**
   Google bloquea CORS en `https://oauth2.googleapis.com/token` para llamadas directas desde navegadores y exige proteger la llave privada (`private_key`). Encapsular la firma JWT RS256 en [`netlify/functions/lib/google-auth.mjs`](netlify/functions/lib/google-auth.mjs) permite que los supervisores y especialistas del Área de Sostenibilidad operen desde cualquier celular durante sus visitas de campo sin iniciar sesión con Google ni exponer secretos.
2. **Emparejamiento tolerante a dictado natural en visitas ([`store-matcher.ts`](src/app/utils/store-matcher.ts)):**
   Al terminar o recorrer una tienda, el supervisor o gestor de Sostenibilidad suele dictar frases naturales como *"visité la tienda Marriott"*, *"en Puente Aéreo hay una novedad..."*, *"la 1959"* o *"Floresta"*, mientras que en Sheets figuran como `TJV MARRIOT`, `TVJ PUENTE AEREO`, `TVJ 1959` o `TVJ FLORESTA`. El algoritmo normaliza diacríticos, remueve prefijos operativos (`TJV`, `TVJ`, `JV`, `Tienda`, `C.C.`) y combina coincidencia exacta, subcadenas, Jaccard y distancia de Levenshtein, además de pasar el catálogo completo dentro del `systemInstruction` de Gemini.
3. **Resiliencia Offline / Cola de Reintentos:**
   Si se pierde conectividad momentáneamente al escribir en Google Sheets, la ficha analizada queda almacenada localmente (`localStorage`) con estado `Pendiente` para reintentar su subida a `Registro` con un toque desde **Reportes**.
4. **Cero dependencias pesadas en el backend:**
   Toda la autenticación RSA-SHA256, el parseo de `.env` y las llamadas REST se implementaron sobre APIs nativas de Node.js (`node:crypto`, `fetch`, `node:http`), logrando builds rápidos y empaquetado liviano en `esbuild`.

---

## 📦 Estructura y Esquema de Datos

<details>
<summary><strong>📁 Ver estructura modular del repositorio</strong></summary>

```text
AgentBot-sostenibilidad/
├── netlify.toml                              # Configuración de build, publish, functions y redirects (/api/*)
├── netlify/functions/
│   ├── health.mjs                            # GET /api/health (diagnóstico seguro sin exponer llaves)
│   ├── supervisores.mjs                      # GET /api/supervisores (lee TIENDA y SUPERVISOR)
│   ├── registro.mjs                          # GET / POST /api/registro (historial y reintentos)
│   ├── analyze.mjs                           # POST /api/analyze (orquesta Sheets + Gemini + Registro)
│   └── lib/
│       ├── env-loader.mjs                    # Lector unificado .env / Netlify Environment Variables
│       ├── google-auth.mjs                   # Generador de JWT RS256 para Cuenta de Servicio Google
│       └── sustainability-core.mjs           # Prompts Gemini, normalizadores, matcher y Sheets REST
├── public/assets/logo_juan_valdez.png        # Recurso gráfico oficial (Angular 21 public/assets)
├── scripts/
│   ├── dev.mjs                               # Lanza simultáneamente funciones /api locales y ng serve
│   ├── local-functions-server.mjs            # Adaptador HTTP local para ejecutar netlify/functions/*
│   └── sync-env.mjs                          # Sincroniza metadatos públicos no sensibles a Angular
├── src/app/
│   ├── models/sustainability.models.ts       # Contratos TypeScript estrictos del dominio
│   ├── services/                             # ConfigService, SheetsService, GeminiAudioService, ReportHistoryService
│   ├── utils/                                # formatters.ts (AAAA/MM/DD:HH:MM:SS) y store-matcher.ts
│   └── components/
│       ├── audio-analyzer/                   # Botón central de grabación, carga de audio y ficha IA
│       ├── report-history/                   # Listado de Registro, filtros, reintentos y exportación CSV
│       ├── stats-panel/                      # KPIs y barras de distribución por tienda y supervisor
│       └── store-directory/                  # Directorio Supervisores + probador de coincidencia en vivo
└── .env.example                              # Plantilla documentada de variables de entorno
```

</details>

<details>
<summary><strong>📊 Estructura exacta en Google Sheets y Contrato JSON</strong></summary>

- **Pestaña `Supervisores`**: `TIENDA | SUPERVISOR`
- **Pestaña `Registro`**: `ID | FECHA | TRANCRIPCION | RESUMEN DE LA TRANSCRIPCION | SIGUIENTES PASOS | TIENDA | SUPERVISOR TIENDA`
  - `ID`: secuencial diario (`JV-SOST-AAAAMMDD-NNN`).
  - `FECHA`: formato estricto local `AAAA/MM/DD:HH:MM:SS`.
  - `TIENDA`: nombre oficial resuelto o exactamente `"Sin tienda mencionada"`.

```json
{
  "ID": "JV-SOST-20261210-001",
  "FECHA": "2026/12/10:18:53:05",
  "TRANCRIPCION": "...",
  "RESUMEN DE LA TRANSCRIPCION": "...",
  "SIGUIENTES PASOS": [
    "Acción 1 priorizada",
    "Acción 2 priorizada"
  ],
  "TIENDA": "TJV MARRIOT",
  "SUPERVISOR TIENDA": "Yeferson Acosta"
}
```

</details>

---

## 🚀 Ejecución Local y Despliegue en Netlify

<details>
<summary><strong>⚙️ Paso a paso para correr en local o publicar en Netlify</strong></summary>

### 1. Variables de Entorno (`.env` en local / *Environment Variables* en Netlify)
Copia `.env.example` como `.env` (ignorado en Git) y define las variables sin subir ningún archivo `.json`:

```dotenv
GEMINI_API_KEY=tu_api_key_de_google_ai_studio
GEMINI_MODEL=gemini-2.5-flash

GOOGLE_SHEETS_ID=tu_id_de_tu_google_sheet
GOOGLE_SHEETS_SUPERVISORS_TAB=Supervisores
GOOGLE_SHEETS_REGISTRO_TAB=Registro

GOOGLE_SERVICE_ACCOUNT_EMAIL=tu-cuenta@tu-proyecto.iam.gserviceaccount.com
GOOGLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
PORT=3001
```

> **Requisito en Google Cloud y Google Sheets:** habilita **Google Sheets API** en tu proyecto de Google Cloud y comparte el Google Sheet con `GOOGLE_SERVICE_ACCOUNT_EMAIL` con permiso de **Editor**.

### 2. Comandos de desarrollo y pruebas

```bash
npm install                   # Instala dependencias
npm start                     # Levanta /api (127.0.0.1:3001) + Angular (http://localhost:4200)
npm run build                 # Compila el bundle de producción en dist/juan-valdez-sostenibilidad/browser
npm test -- --watch=false     # Ejecuta la suite unitaria en Vitest
```

### 3. Despliegue en Netlify
1. Conecta este repositorio en **Netlify**.
2. [`netlify.toml`](netlify.toml) configura automáticamente `npm run build`, la carpeta `dist/juan-valdez-sostenibilidad/browser` y `netlify/functions`.
3. En **Site configuration → Environment variables**, agrega:
   - Credenciales y configuración: `GEMINI_API_KEY`, `GEMINI_MODEL`, `GOOGLE_SHEETS_ID`, `GOOGLE_SHEETS_SUPERVISORS_TAB`, `GOOGLE_SHEETS_REGISTRO_TAB`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY` (sin definir `PORT`, que es solo para desarrollo local).
   - Para evitar falsos positivos del **Netlify Secrets Scanner** sobre palabras de la interfaz/modelo (`"Registro"`, `"Supervisores"`, `"gemini-2.5-flash"`), manteniendo protegidas tus llaves reales, agrega también:
     `SECRETS_SCAN_OMIT_KEYS` = `GOOGLE_SHEETS_REGISTRO_TAB,GOOGLE_SHEETS_SUPERVISORS_TAB,GEMINI_MODEL`

</details>

---

<table align="center">
  <tr>
    <td align="center">
      <img src="https://media.giphy.com/media/L1R1tvI9svkIWwpVYr/giphy.gif" width="180" alt="Tech Animation" />
    </td>
    <td>
      <h3>Desarrollado para el Área de Sostenibilidad y Supervisores · Juan Valdez® (Procafecol)</h3>
      <p>Proyecto full-stack serverless orientado a <strong>visitas de campo y seguimiento de incidencias/estado en tiendas</strong>, con interfaz <strong>Mobile-First</strong>, código limpio tipado, pruebas automatizadas y <strong>arquitectura segura sin exposición de credenciales</strong>.</p>
    </td>
  </tr>
</table>

<p align="center">
  <img src="https://capsule-render.vercel.app/api?type=waving&color=0:8c0015,100:d70021&height=110&section=footer" alt="Footer Juan Valdez" width="100%" />
</p>
