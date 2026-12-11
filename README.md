# Juan Valdez® — IA Sostenibilidad Procafecol (Angular + Netlify Functions)

Aplicación **mobile-first** en Angular lista para desplegar en **Netlify**, conectada con **Gemini API** y **Google Sheets API v4** mediante **Cuenta de Servicio** configurada 100% por variables de entorno (`.env` en local / *Environment Variables* en Netlify).

## Cómo funciona (Local y en Netlify)

- **En desarrollo local (`npm start`)**: arranca Angular (`http://localhost:4200`) + el ejecutor local de las mismas Netlify Functions (`http://127.0.0.1:3001`) leyendo únicamente [`.env`](.env).
- **En Netlify (Producción)**: [`netlify.toml`](netlify.toml) compila Angular (`dist/juan-valdez-sostenibilidad/browser`), despliega `netlify/functions/*` y redirige `/api/*` → `/.netlify/functions/:splat`.
- **Flujo de datos**:
  1. `GET /api/supervisores`: lee la pestaña `Supervisores` (`TIENDA`, `SUPERVISOR`) usando la Cuenta de Servicio.
  2. `POST /api/analyze`: lee `Supervisores`, envía el listado completo + audio a **Gemini**, interpreta el JSON, genera `ID` (`JV-SOST-AAAAMMDD-NNN`) y `FECHA` (`AAAA/MM/DD:HH:MM:SS`), cruza `SUPERVISOR TIENDA` y escribe la fila automáticamente en **`Registro`**.
  3. `GET /api/registro`: alimenta las pestañas **Reportes** y **Estadísticas** desde Google Sheets.

## Variables de entorno necesarias (`.env` y Netlify)

No se requiere ningún archivo `.json` en el repositorio. En **Netlify → Site settings → Environment variables** define exactamente las mismas variables que en [`.env.example`](.env.example):

- `GEMINI_API_KEY`
- `GEMINI_MODEL` (`gemini-2.5-flash`)
- `GOOGLE_SHEETS_ID` (`1eOIR8vvEu6YZegCdzRTxxAUEt95-GPidWNFIXMVg630`)
- `GOOGLE_SHEETS_SUPERVISORS_TAB` (`Supervisores`)
- `GOOGLE_SHEETS_REGISTRO_TAB` (`Registro`)
- `GOOGLE_SERVICE_ACCOUNT_EMAIL` (`script-editor-sheets-clickup@sincere-bay-512904-t5.iam.gserviceaccount.com`)
- `GOOGLE_PRIVATE_KEY` *(la `private_key` completa con `\n`)*

## Comandos

```bash
npm install
npm start          # Inicia Angular + funciones /api locales (http://localhost:4200)
npm run build      # Compilación de producción para Netlify
npm test -- --watch=false
```
