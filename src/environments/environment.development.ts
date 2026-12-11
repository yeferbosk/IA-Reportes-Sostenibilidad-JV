import { envConfig } from './environment.generated';

export const environment = {
  production: false,
  geminiModel: envConfig.geminiModel || 'gemini-2.5-flash',
  googleSheetsId:
    envConfig.googleSheetsId || '1eOIR8vvEu6YZegCdzRTxxAUEt95-GPidWNFIXMVg630',
  supervisorsSheetName: envConfig.supervisorsSheetName || 'Supervisores',
  registroSheetName: envConfig.registroSheetName || 'Registro',
};
