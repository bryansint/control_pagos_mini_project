/**
 * Capa de acceso a datos compartida sobre Google Sheets.
 * Centraliza locks, lectura/escritura por cabeceras dinámicas, fechas y respuestas estándar.
 */

/**
 * Ejecuta una función bajo bloqueo de script para evitar colisiones de escritura.
 * @param {Function} fn
 * @returns {*}
 */
function withScriptLock(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    return fn();
  } finally {
    try {
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
  }
}

/**
 * Normaliza booleanos de Google Sheets (incluyendo valores en español).
 * @param {*} val
 * @returns {boolean}
 */
function isTruthyFlag(val) {
  if (val === true) {
    return true;
  }
  var norm = String(val || '').trim().toUpperCase();
  return norm === 'TRUE' || norm === 'VERDADERO' || norm === '1';
}

/**
 * Formatea una fecha en la zona horaria configurada (Europe/Madrid).
 * @param {Date} date
 * @param {string} pattern
 * @returns {string}
 */
function formatDateMadrid(date, pattern) {
  return Utilities.formatDate(date || new Date(), APP_CONFIG.TIMEZONE, pattern || 'yyyy-MM-dd HH:mm:ss');
}

/**
 * Serializa un valor de fecha/hora leído de Sheets a string seguro para google.script.run.
 * @param {*} value
 * @param {string} pattern
 * @returns {string}
 */
function serializeSheetDate(value, pattern) {
  if (value instanceof Date) {
    return formatDateMadrid(value, pattern);
  }
  return String(value || '').trim();
}

/**
 * Construye una respuesta estándar para el frontend.
 * @param {boolean} ok
 * @param {string} code
 * @param {string} message
 * @param {*=} data
 * @returns {{ ok: boolean, code: string, message: string, data: * }}
 */
function buildResponse(ok, code, message, data) {
  return {
    ok: Boolean(ok),
    code: code || (ok ? APP_CONFIG.RESPONSE_CODES.OK : APP_CONFIG.RESPONSE_CODES.ERROR),
    message: message || '',
    data: data === undefined ? null : data
  };
}

/**
 * Obtiene una hoja por nombre o lanza error si no existe.
 * @param {string} sheetName
 * @returns {GoogleAppsScript.Spreadsheet.Sheet}
 */
function getRequiredSheet_(sheetName) {
  var sheet = getSpreadsheet().getSheetByName(sheetName);
  if (!sheet) {
    throw new Error('No existe la hoja requerida: ' + sheetName);
  }
  return sheet;
}

/**
 * Lee todas las filas de datos de una hoja como objetos indexados por sus cabeceras.
 * @param {string} sheetName
 * @returns {Array<Object>}
 */
function readSheetObjects(sheetName) {
  var sheet = getRequiredSheet_(sheetName);
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) {
    return [];
  }

  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = values[0];
  var rows = [];

  for (var i = 1; i < values.length; i++) {
    var rowValues = values[i];
    var isEmpty = rowValues.every(function (cell) {
      return cell === '' || cell === null || cell === undefined;
    });
    if (isEmpty) {
      continue;
    }

    var item = { _rowNumber: i + 1 };
    for (var c = 0; c < headers.length; c++) {
      var header = String(headers[c] || '').trim();
      if (header) {
        item[header] = rowValues[c];
      }
    }
    rows.push(item);
  }

  return rows;
}

/**
 * Añade un objeto como nueva fila alineada exactamente a las cabeceras de la hoja.
 * @param {string} sheetName
 * @param {Object} obj
 * @returns {Object}
 */
function appendSheetObject(sheetName, obj) {
  var sheet = getRequiredSheet_(sheetName);
  var lastCol = sheet.getLastColumn();
  var headers = lastCol > 0
    ? sheet.getRange(1, 1, 1, lastCol).getValues()[0]
    : (APP_CONFIG.SHEET_HEADERS[sheetName] || []);

  var row = headers.map(function (header) {
    return obj[header] !== undefined ? obj[header] : '';
  });

  sheet.appendRow(row);
  return obj;
}

/**
 * Actualiza parcialmente una fila buscando por el valor exacto de su columna ID.
 * @param {string} sheetName
 * @param {string} idColName
 * @param {string} idValue
 * @param {Object} partialObj
 * @returns {Object|null} Objeto actualizado o null si no se encontró
 */
function updateSheetRowById(sheetName, idColName, idValue, partialObj) {
  var sheet = getRequiredSheet_(sheetName);
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) {
    return null;
  }

  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = values[0];
  var idColIndex = headers.indexOf(idColName);
  if (idColIndex === -1) {
    throw new Error('Columna ID no encontrada (' + idColName + ') en ' + sheetName);
  }

  for (var i = 1; i < values.length; i++) {
    if (String(values[i][idColIndex]) === String(idValue)) {
      var rowNumber = i + 1;
      var updated = { _rowNumber: rowNumber };

      for (var c = 0; c < headers.length; c++) {
        var header = String(headers[c] || '').trim();
        if (!header) {
          continue;
        }
        if (partialObj.hasOwnProperty(header)) {
          values[i][c] = partialObj[header];
          sheet.getRange(rowNumber, c + 1).setValue(partialObj[header]);
        }
        updated[header] = values[i][c] instanceof Date
          ? formatDateMadrid(values[i][c], 'yyyy-MM-dd HH:mm:ss')
          : values[i][c];
      }
      return updated;
    }
  }

  return null;
}

/**
 * Elimina físicamente una fila por su ID y devuelve el snapshot previo para auditoría.
 * @param {string} sheetName
 * @param {string} idColName
 * @param {string} idValue
 * @returns {Object|null}
 */
function deleteSheetRowById(sheetName, idColName, idValue) {
  var sheet = getRequiredSheet_(sheetName);
  var rows = readSheetObjects(sheetName);
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][idColName] || '').trim() === String(idValue).trim()) {
      var deletedSnapshot = rows[i];
      sheet.deleteRow(deletedSnapshot._rowNumber);
      return deletedSnapshot;
    }
  }
  return null;
}
