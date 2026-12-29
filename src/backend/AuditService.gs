/**
 * Servicio de auditoría inmutable: registra cada INSERT, UPDATE, DELETE, CONFIG y LOGIN
 * con fecha y hora exacta en la hoja Auditoria.
 */

/**
 * Registra un evento en la hoja de auditoría.
 * @param {string} accion INSERT | UPDATE | DELETE | LOGIN | CONFIG
 * @param {string} entidad Nombre de la entidad afectada
 * @param {string} entidadId Identificador del registro afectado
 * @param {string} actor Usuario que realizó la operación
 * @param {Object|string} detalleObj Resumen o snapshot antes/después del cambio
 */
function registrarAuditoria(accion, entidad, entidadId, actor, detalleObj) {
  var sheet = getSpreadsheet().getSheetByName(APP_CONFIG.SHEETS.AUDITORIA);
  if (!sheet) {
    return;
  }

  var ahora = new Date();
  var detalleTexto = typeof detalleObj === 'string'
    ? detalleObj
    : JSON.stringify(detalleObj || {});

  appendSheetObject(APP_CONFIG.SHEETS.AUDITORIA, {
    ID_Evento: Utilities.getUuid(),
    Fecha: formatDateMadrid(ahora, 'yyyy-MM-dd'),
    Hora: formatDateMadrid(ahora, 'HH:mm:ss'),
    Actor: actor || 'sistema',
    Accion: accion,
    Entidad: entidad,
    ID_Entidad: entidadId || '',
    Detalle: detalleTexto
  });
}

/**
 * Lista los eventos de auditoría ordenados del más reciente al más antiguo.
 * @param {string} token
 * @param {{ accion?: string, entidad?: string, texto?: string }=} filtros
 * @returns {{ ok: boolean, code: string, message: string, data: Array<Object>|null }}
 */
function listarAuditoria(token, filtros) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var rows = readSheetObjects(APP_CONFIG.SHEETS.AUDITORIA);
  var opts = filtros || {};
  var accionFiltro = opts.accion ? String(opts.accion).toUpperCase().trim() : '';
  var entidadFiltro = opts.entidad ? String(opts.entidad).toLowerCase().trim() : '';
  var textoFiltro = opts.texto ? String(opts.texto).toLowerCase().trim() : '';

  var mapeados = rows.map(function (ev) {
    return {
      ID_Evento: String(ev.ID_Evento || ''),
      Fecha: serializeSheetDate(ev.Fecha, 'yyyy-MM-dd'),
      Hora: serializeSheetDate(ev.Hora, 'HH:mm:ss'),
      Actor: String(ev.Actor || ''),
      Accion: String(ev.Accion || ''),
      Entidad: String(ev.Entidad || ''),
      ID_Entidad: String(ev.ID_Entidad || ''),
      Detalle: String(ev.Detalle || '')
    };
  });

  var filtrados = mapeados.filter(function (ev) {
    if (accionFiltro && ev.Accion.toUpperCase() !== accionFiltro) {
      return false;
    }
    if (entidadFiltro && ev.Entidad.toLowerCase() !== entidadFiltro) {
      return false;
    }
    if (textoFiltro) {
      var contenido = [ev.Actor, ev.Accion, ev.Entidad, ev.ID_Entidad, ev.Detalle].join(' ').toLowerCase();
      if (contenido.indexOf(textoFiltro) === -1) {
        return false;
      }
    }
    return true;
  });

  filtrados.sort(function (a, b) {
    var tsA = a.Fecha + ' ' + a.Hora;
    var tsB = b.Fecha + ' ' + b.Hora;
    return tsB.localeCompare(tsA);
  });

  return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Auditoría cargada.', filtrados);
}
