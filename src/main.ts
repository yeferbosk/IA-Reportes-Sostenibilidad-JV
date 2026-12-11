/**
 * @fileoverview Punto de entrada principal de la aplicación Angular (Juan Valdez® Sostenibilidad).
 * Inicializa la aplicación standalone `App` junto con su configuración global `appConfig`.
 */
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

// Arranca el árbol de componentes en el navegador y registra cualquier fallo crítico de arranque.
bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));
