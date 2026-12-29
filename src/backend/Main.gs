/**
 * Puntos de entrada principales de Google Apps Script (Web App y Google Sheets).
 */

/**
 * Crea el menú personalizado al abrir el Google Sheets.
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Control de Pagos')
    .addItem('Abrir aplicación (Sidebar)', 'abrirSidebar')
    .addItem('Inicializar estructura de hojas', 'inicializarEstructuraSheets')
    .addToUi();
}

/**
 * Punto de entrada de la Web App (/dev y /exec).
 * @returns {GoogleAppsScript.HTML.HtmlOutput}
 */
function doGet() {
  return HtmlService.createTemplateFromFile('frontend/index')
    .evaluate()
    .setTitle(APP_CONFIG.APP_NAME)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/**
 * Inserta archivos parciales HTML dentro de las plantillas de frontend.
 * @param {string} filename Ruta relativa dentro de src/ (ej. 'frontend/styles').
 * @returns {string}
 */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * Abre la interfaz en una barra lateral dentro de Google Sheets.
 */
function abrirSidebar() {
  var html = HtmlService.createTemplateFromFile('frontend/index')
    .evaluate()
    .setTitle(APP_CONFIG.APP_NAME);
  SpreadsheetApp.getUi().showSidebar(html);
}

/**
 * Inicializa las 6 hojas base, cabeceras, configuración por defecto y usuario admin inicial.
 * Es idempotente: no duplica cabeceras, claves ni usuarios si ya existen.
 * @returns {{ ok: boolean, code: string, message: string, data: Object }}
 */
function inicializarEstructuraSheets() {
  return withScriptLock(function () {
    var ss = getSpreadsheet();
    var sheetKeys = Object.keys(APP_CONFIG.SHEETS);
    var ahora = formatDateMadrid(new Date(), 'yyyy-MM-dd HH:mm:ss');

    sheetKeys.forEach(function (key) {
      var nombre = APP_CONFIG.SHEETS[key];
      var sheet = ss.getSheetByName(nombre);
      if (!sheet) {
        sheet = ss.insertSheet(nombre);
      }

      var headers = APP_CONFIG.SHEET_HEADERS[nombre] || [];
      if (sheet.getLastRow() === 0 && headers.length > 0) {
        var headerRange = sheet.getRange(1, 1, 1, headers.length);
        headerRange.setValues([headers]);
        headerRange.setFontWeight('bold');
        sheet.setFrozenRows(1);
      }
    });

    // Valores por defecto en Configuracion si está vacía
    var configRows = readSheetObjects(APP_CONFIG.SHEETS.CONFIG);
    if (configRows.length === 0) {
      var defaults = [
        {
          Clave: 'OBJETIVO_MINIMO_GLOBAL',
          Valor: 500,
          Descripcion: 'Tope mínimo global por persona en EUR',
          ActualizadoEn: ahora
        },
        {
          Clave: 'MONEDA',
          Valor: 'EUR',
          Descripcion: 'Moneda principal del viaje',
          ActualizadoEn: ahora
        },
        {
          Clave: 'NOMBRE_VIAJE',
          Valor: 'Viaje a Turquía',
          Descripcion: 'Título visible en la aplicación',
          ActualizadoEn: ahora
        }
      ];
      defaults.forEach(function (item) {
        appendSheetObject(APP_CONFIG.SHEETS.CONFIG, item);
      });
    }

    // Usuario admin inicial Carolina / 1234 si no existe
    var usuarios = readSheetObjects(APP_CONFIG.SHEETS.USUARIOS);
    var existeCarolina = usuarios.some(function (u) {
      return String(u.Usuario || '').toLowerCase() === 'carolina';
    });

    if (!existeCarolina) {
      var salt = Utilities.getUuid().replace(/-/g, '').substring(0, 16);
      var passwordHash = hashPassword('1234', salt);
      appendSheetObject(APP_CONFIG.SHEETS.USUARIOS, {
        Usuario: 'Carolina',
        PasswordHash: passwordHash,
        Salt: salt,
        Rol: APP_CONFIG.ROLES.ADMIN,
        Activo: true,
        CreadoEn: ahora
      });
    }

    registrarAuditoria('CONFIG', 'Sistema', 'INIT', 'sistema', {
      evento: 'Inicialización/verificación de estructura de hojas'
    });

    return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Estructura de hojas inicializada correctamente.', {
      timestamp: ahora
    });
  });
}

/**
 * Endpoint mínimo de diagnóstico para verificar conexión frontend-backend.
 * @returns {{ ok: boolean, app: string, timestamp: string }}
 */
function apiPing() {
  return {
    ok: true,
    app: APP_CONFIG.APP_NAME,
    timestamp: formatDateMadrid(new Date(), 'yyyy-MM-dd HH:mm:ss')
  };
}
