/**
 * Configuración global, esquema de cabeceras y acceso centralizado al libro de Google Sheets.
 */

var APP_CONFIG = {
  APP_NAME: 'Control de Pagos — Viaje a Turquía',
  TIMEZONE: 'Europe/Madrid',
  SESSION_TTL_SECONDS: 3600,
  NOMBRE_SUBTIPOLOGIA_EXCEDENTE: 'Excedente',
  ROLES: {
    ADMIN: 'admin',
    USER: 'usuario'
  },
  SHEETS: {
    CONFIG: 'Configuracion',
    USUARIOS: 'Usuarios',
    PRESUPUESTOS: 'Presupuestos',
    SUBTIPOLOGIAS: 'Subtipologias',
    PERSONAS: 'Personas',
    PAGOS: 'Pagos',
    AUDITORIA: 'Auditoria'
  },
  SHEET_HEADERS: {
    Configuracion: ['Clave', 'Valor', 'Descripcion', 'ActualizadoEn'],
    Usuarios: ['Usuario', 'PasswordHash', 'Salt', 'Rol', 'Activo', 'CreadoEn'],
    Presupuestos: ['ID', 'Nombre', 'Descripcion', 'TopeTotal', 'Moneda', 'Activo', 'CreadoEn'],
    Subtipologias: ['ID', 'ID_Presupuesto', 'Nombre', 'TopePorPersona', 'Prioridad', 'Activa'],
    Personas: ['ID', 'ID_Presupuesto', 'Nombre', 'Contacto', 'TipoTope', 'ObjetivoManual', 'FechaAlta', 'Notas'],
    Pagos: [
      'ID_Pago',
      'ID_Movimiento',
      'FechaHoraRegistro',
      'FechaPago',
      'ID_Persona',
      'ID_Presupuesto',
      'ID_Subtipologia',
      'Importe',
      'MetodoPago',
      'Concepto',
      'RegistradoPor'
    ],
    Auditoria: ['ID_Evento', 'Fecha', 'Hora', 'Actor', 'Accion', 'Entidad', 'ID_Entidad', 'Detalle']
  },
  RESPONSE_CODES: {
    OK: 'OK',
    ERROR: 'ERROR',
    UNAUTHORIZED: 'UNAUTHORIZED',
    VALIDATION_ERROR: 'VALIDATION_ERROR',
    NOT_FOUND: 'NOT_FOUND'
  }
};

/**
 * Obtiene el Spreadsheet activo o el configurado en ScriptProperties.
 * @returns {GoogleAppsScript.Spreadsheet.Spreadsheet}
 */
function getSpreadsheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) {
    return ss;
  }

  var spreadsheetId = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!spreadsheetId) {
    throw new Error('No se encontró un Spreadsheet activo ni la propiedad SPREADSHEET_ID.');
  }
  return SpreadsheetApp.openById(spreadsheetId);
}
