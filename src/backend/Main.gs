/**
 * Puntos de entrada principales de Google Apps Script (Web App y Google Sheets)
 * y auto-sincronización incremental del esquema de hojas.
 */

var DEFAULT_CONFIG_KEYS = [
  {
    Clave: 'OBJETIVO_MINIMO_GLOBAL',
    Valor: 500,
    Descripcion: 'Tope mínimo global por persona en EUR'
  },
  {
    Clave: 'MONEDA',
    Valor: 'EUR',
    Descripcion: 'Moneda principal del viaje'
  },
  {
    Clave: 'NOMBRE_VIAJE',
    Valor: 'Viaje a Turquía',
    Descripcion: 'Título visible en la aplicación'
  }
];

/**
 * Calcula una firma determinista del esquema esperado (hojas, cabeceras y claves base).
 * @returns {string}
 */
function getExpectedSchemaSignature() {
  var payload = JSON.stringify({
    sheets: APP_CONFIG.SHEETS,
    headers: APP_CONFIG.SHEET_HEADERS,
    defaults: DEFAULT_CONFIG_KEYS.map(function (d) { return d.Clave; })
  });
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, payload, Utilities.Charset.UTF_8);
  return digest.map(function (b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

/**
 * Verifica de forma rápida (CacheService + ScriptProperties) si el esquema está sincronizado.
 * Si detecta cambios tras un clasp push o primera ejecución, sincroniza automáticamente.
 */
function ensureSchemaReady() {
  var signature = getExpectedSchemaSignature();
  var cacheKey = 'SCHEMA_VERIFICADO_' + signature;
  var cache = CacheService.getScriptCache();

  if (cache.get(cacheKey) === '1') {
    return;
  }

  var props = PropertiesService.getScriptProperties();
  var savedSignature = props.getProperty('SCHEMA_SIGNATURE');

  if (savedSignature !== signature) {
    sincronizarEstructuraSheets();
    props.setProperty('SCHEMA_SIGNATURE', signature);
  }

  cache.put(cacheKey, '1', 21600); // 6 horas en caché
}

/**
 * Crea el menú personalizado al abrir el Google Sheets.
 */
function onOpen() {
  try {
    ensureSchemaReady();
  } catch (e) {
    // En triggers simples con restricciones de permisos, doGet() y loginUsuario() garantizan la sincronización.
  }

  SpreadsheetApp.getUi()
    .createMenu('Control de Pagos')
    .addItem('Forzar sincronización de hojas', 'sincronizarEstructuraSheets')
    .addToUi();
}

/**
 * Punto de entrada de la Web App (/dev y /exec).
 * @returns {GoogleAppsScript.HTML.HtmlOutput}
 */
function doGet() {
  ensureSchemaReady();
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
 * Sincroniza de forma idempotente hojas, cabeceras (migración incremental),
 * claves por defecto en Configuracion y usuario admin inicial Carolina.
 * @returns {{ ok: boolean, code: string, message: string, data: Object }}
 */
function sincronizarEstructuraSheets() {
  return withScriptLock(function () {
    var ss = getSpreadsheet();
    var sheetKeys = Object.keys(APP_CONFIG.SHEETS);
    var ahora = formatDateMadrid(new Date(), 'yyyy-MM-dd HH:mm:ss');
    var cambiosRealizados = [];

    sheetKeys.forEach(function (key) {
      var nombre = APP_CONFIG.SHEETS[key];
      var sheet = ss.getSheetByName(nombre);
      if (!sheet) {
        sheet = ss.insertSheet(nombre);
        cambiosRealizados.push('Hoja creada: ' + nombre);
      }

      var expectedHeaders = APP_CONFIG.SHEET_HEADERS[nombre] || [];
      if (expectedHeaders.length === 0) {
        return;
      }

      if (sheet.getLastRow() === 0) {
        var headerRange = sheet.getRange(1, 1, 1, expectedHeaders.length);
        headerRange.setValues([expectedHeaders]);
        headerRange.setFontWeight('bold');
        sheet.setFrozenRows(1);
        cambiosRealizados.push('Cabeceras creadas en ' + nombre);
      } else {
        var lastCol = sheet.getLastColumn();
        var currentHeaders = lastCol > 0
          ? sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h || '').trim(); })
          : [];
        var missingHeaders = expectedHeaders.filter(function (h) {
          return currentHeaders.indexOf(h) === -1;
        });

        if (missingHeaders.length > 0) {
          var startCol = lastCol + 1;
          var newRange = sheet.getRange(1, startCol, 1, missingHeaders.length);
          newRange.setValues([missingHeaders]);
          newRange.setFontWeight('bold');
          cambiosRealizados.push('Columnas añadidas en ' + nombre + ': [' + missingHeaders.join(', ') + ']');
        }
      }
    });

    // Claves por defecto en Configuracion (sin sobrescribir las existentes)
    var configRows = readSheetObjects(APP_CONFIG.SHEETS.CONFIG);
    var clavesExistentes = {};
    configRows.forEach(function (r) {
      clavesExistentes[String(r.Clave || '').trim()] = true;
    });

    DEFAULT_CONFIG_KEYS.forEach(function (item) {
      if (!clavesExistentes[item.Clave]) {
        appendSheetObject(APP_CONFIG.SHEETS.CONFIG, {
          Clave: item.Clave,
          Valor: item.Valor,
          Descripcion: item.Descripcion,
          ActualizadoEn: ahora
        });
        cambiosRealizados.push('Clave añadida en Configuracion: ' + item.Clave);
      }
    });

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
      cambiosRealizados.push('Usuario inicial creado: Carolina');
    }

    // Presupuesto base si Presupuestos está vacía
    var presupuestos = readSheetObjects(APP_CONFIG.SHEETS.PRESUPUESTOS);
    if (presupuestos.length === 0) {
      appendSheetObject(APP_CONFIG.SHEETS.PRESUPUESTOS, {
        ID: 'PRE_DEFAULT',
        Nombre: 'Viaje a Turquía',
        Descripcion: 'Presupuesto principal del viaje',
        TopeTotal: 500,
        Moneda: 'EUR',
        Activo: true,
        CreadoEn: ahora
      });
      cambiosRealizados.push('Presupuesto base creado: PRE_DEFAULT');
    }

    // Vincular huérfanos sin ID_Presupuesto al presupuesto por defecto
    [
      { sheet: APP_CONFIG.SHEETS.SUBTIPOLOGIAS, idCol: 'ID', label: 'Subtipologias' },
      { sheet: APP_CONFIG.SHEETS.PERSONAS, idCol: 'ID', label: 'Personas' },
      { sheet: APP_CONFIG.SHEETS.PAGOS, idCol: 'ID_Pago', label: 'Pagos' }
    ].forEach(function (cfg) {
      var rows = readSheetObjects(cfg.sheet);
      var migrados = 0;
      rows.forEach(function (r) {
        if (!String(r.ID_Presupuesto || '').trim()) {
          updateSheetRowById(cfg.sheet, cfg.idCol, r[cfg.idCol], { ID_Presupuesto: 'PRE_DEFAULT' });
          migrados++;
        }
      });
      if (migrados > 0) {
        cambiosRealizados.push('Vinculados ' + migrados + ' registro(s) huérfano(s) en ' + cfg.label + ' a PRE_DEFAULT');
      }
    });

    if (cambiosRealizados.length > 0) {
      registrarAuditoria('CONFIG', 'Sistema', 'AUTO_SYNC', 'sistema', {
        cambios: cambiosRealizados
      });
    }

    var signature = getExpectedSchemaSignature();
    PropertiesService.getScriptProperties().setProperty('SCHEMA_SIGNATURE', signature);
    CacheService.getScriptCache().put('SCHEMA_VERIFICADO_' + signature, '1', 21600);

    return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Estructura de hojas sincronizada.', {
      cambios: cambiosRealizados,
      timestamp: ahora
    });
  });
}

/**
 * Alias compatible para llamadas previas a inicializarEstructuraSheets().
 * @returns {{ ok: boolean, code: string, message: string, data: Object }}
 */
function inicializarEstructuraSheets() {
  return sincronizarEstructuraSheets();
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
