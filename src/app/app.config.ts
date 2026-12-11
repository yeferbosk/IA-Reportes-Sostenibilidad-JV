import { provideHttpClient, withFetch } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';

import { routes } from './app.routes';

/**
 * Configuración global de inyección de dependencias para la aplicación Angular standalone.
 *
 * - `provideBrowserGlobalErrorListeners()`: captura errores no controlados del navegador.
 * - `provideRouter(routes)`: registra el enrutador de Angular.
 * - `provideHttpClient(withFetch())`: habilita `HttpClient` respaldado por la API nativa `fetch`
 *   para comunicarse con las Netlify Functions (`/api/*`).
 */
export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideHttpClient(withFetch()),
  ],
};
