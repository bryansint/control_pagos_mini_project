/**
 * Servicio de configuración del viaje: tope mínimo global y subtipologías con prioridades.
 */

/**
 * Obtiene la configuración global y las subtipologías ordenadas por Prioridad ascendente.
 * @param {string} token
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function obtenerConfiguracion(token) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var configRows = readSheetObjects(APP_CONFIG.SHEETS.CONFIG);
  var configMap = {};
  configRows.forEach(function (row) {
    configMap[String(row.Clave || '').trim()] = row.Valor;
  });

  var subtipologias = readSheetObjects(APP_CONFIG.SHEETS.SUBTIPOLOGIAS).map(function (s) {
    return {
      ID: String(s.ID || ''),
      Nombre: String(s.Nombre || ''),
      TopePorPersona: Number(s.TopePorPersona || 0),
      Prioridad: Number(s.Prioridad || 999),
      Activa: s.Activa === true || String(s.Activa).toUpperCase() === 'TRUE'
    };
  });

  subtipologias.sort(function (a, b) {
    return a.Prioridad - b.Prioridad;
  });

  var sumaSubtipologiasActivas = subtipologias.reduce(function (acc, s) {
    return s.Activa ? acc + s.TopePorPersona : acc;
  }, 0);

  return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Configuración cargada.', {
    objetivoMinimoGlobal: Number(configMap.OBJETIVO_MINIMO_GLOBAL || 0),
    moneda: String(configMap.MONEDA || 'EUR'),
    nombreViaje: String(configMap.NOMBRE_VIAJE || APP_CONFIG.APP_NAME),
    sumaSubtipologiasActivas: Math.round(sumaSubtipologiasActivas * 100) / 100,
    subtipologias: subtipologias
  });
}

/**
 * Actualiza los parámetros globales en la hoja Configuracion.
 * @param {string} token
 * @param {{ objetivoMinimoGlobal: number, moneda?: string, nombreViaje?: string }} payload
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function guardarConfiguracionGlobal(token, payload) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var data = payload || {};
  var objetivo = Number(data.objetivoMinimoGlobal);
  if (isNaN(objetivo) || objetivo <= 0) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'El tope mínimo global debe ser mayor que 0.', null);
  }

  var moneda = String(data.moneda || 'EUR').trim().toUpperCase();
  var nombreViaje = String(data.nombreViaje || 'Viaje a Turquía').trim();
  if (!moneda || !nombreViaje) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'Moneda y nombre del viaje son obligatorios.', null);
  }

  return withScriptLock(function () {
    var ahora = formatDateMadrid(new Date(), 'yyyy-MM-dd HH:mm:ss');
    var actuales = readSheetObjects(APP_CONFIG.SHEETS.CONFIG);
    var antes = {};
    actuales.forEach(function (r) {
      antes[r.Clave] = r.Valor;
    });

    var cambios = {
      OBJETIVO_MINIMO_GLOBAL: objetivo,
      MONEDA: moneda,
      NOMBRE_VIAJE: nombreViaje
    };

    Object.keys(cambios).forEach(function (clave) {
      var updated = updateSheetRowById(APP_CONFIG.SHEETS.CONFIG, 'Clave', clave, {
        Valor: cambios[clave],
        ActualizadoEn: ahora
      });
      if (!updated) {
        appendSheetObject(APP_CONFIG.SHEETS.CONFIG, {
          Clave: clave,
          Valor: cambios[clave],
          Descripcion: clave,
          ActualizadoEn: ahora
        });
      }
    });

    registrarAuditoria('CONFIG', 'Configuracion', 'GLOBAL', auth.usuario, {
      antes: antes,
      despues: cambios
    });

    return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Configuración global guardada.', cambios);
  });
}

/**
 * Crea o actualiza una subtipología de gasto.
 * @param {string} token
 * @param {{ ID?: string, Nombre: string, TopePorPersona: number, Prioridad?: number, Activa?: boolean }} subData
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function guardarSubtipologia(token, subData) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var input = subData || {};
  var nombre = String(input.Nombre || '').trim();
  var tope = Number(input.TopePorPersona);
  if (!nombre) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'El nombre de la subtipología es obligatorio.', null);
  }
  if (isNaN(tope) || tope < 0) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'El tope por persona debe ser mayor o igual a 0.', null);
  }

  return withScriptLock(function () {
    var existentes = readSheetObjects(APP_CONFIG.SHEETS.SUBTIPOLOGIAS);
    var id = String(input.ID || '').trim();
    var esAlta = !id;
    var activa = input.Activa !== undefined ? Boolean(input.Activa) : true;

    var duplicada = existentes.some(function (s) {
      var misma = String(s.ID) === id;
      var sActiva = s.Activa === true || String(s.Activa).toUpperCase() === 'TRUE';
      return !misma && sActiva && activa && String(s.Nombre || '').trim().toLowerCase() === nombre.toLowerCase();
    });

    if (duplicada) {
      return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'Ya existe otra subtipología activa con ese nombre.', null);
    }

    if (esAlta) {
      var maxPrioridad = existentes.reduce(function (maxP, s) {
        return Math.max(maxP, Number(s.Prioridad || 0));
      }, 0);
      var nueva = {
        ID: 'SUB_' + Utilities.getUuid().slice(0, 8),
        Nombre: nombre,
        TopePorPersona: Math.round(tope * 100) / 100,
        Prioridad: input.Prioridad ? Number(input.Prioridad) : maxPrioridad + 1,
        Activa: activa
      };
      appendSheetObject(APP_CONFIG.SHEETS.SUBTIPOLOGIAS, nueva);
      registrarAuditoria('INSERT', 'Subtipologia', nueva.ID, auth.usuario, nueva);
      return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Subtipología creada.', nueva);
    }

    var previa = null;
    for (var i = 0; i < existentes.length; i++) {
      if (String(existentes[i].ID) === id) {
        previa = existentes[i];
        break;
      }
    }
    if (!previa) {
      return buildResponse(false, APP_CONFIG.RESPONSE_CODES.NOT_FOUND, 'Subtipología no encontrada.', null);
    }

    var cambios = {
      Nombre: nombre,
      TopePorPersona: Math.round(tope * 100) / 100,
      Prioridad: input.Prioridad !== undefined ? Number(input.Prioridad) : Number(previa.Prioridad),
      Activa: activa
    };

    var actualizada = updateSheetRowById(APP_CONFIG.SHEETS.SUBTIPOLOGIAS, 'ID', id, cambios);
    registrarAuditoria('UPDATE', 'Subtipologia', id, auth.usuario, {
      antes: previa,
      despues: actualizada
    });

    return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Subtipología actualizada.', actualizada);
  });
}

/**
 * Reordena las prioridades de las subtipologías según el array de IDs recibido.
 * @param {string} token
 * @param {Array<string>} idsOrdenados
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function reordenarPrioridades(token, idsOrdenados) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  if (!Array.isArray(idsOrdenados) || idsOrdenados.length === 0) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'Debes indicar el orden de las subtipologías.', null);
  }

  return withScriptLock(function () {
    for (var i = 0; i < idsOrdenados.length; i++) {
      updateSheetRowById(APP_CONFIG.SHEETS.SUBTIPOLOGIAS, 'ID', idsOrdenados[i], {
        Prioridad: i + 1
      });
    }

    registrarAuditoria('CONFIG', 'Subtipologia', 'PRIORIDADES', auth.usuario, {
      nuevoOrden: idsOrdenados
    });

    return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Prioridades actualizadas correctamente.', {
      orden: idsOrdenados
    });
  });
}

/**
 * Elimina físicamente una subtipología solo si no tiene pagos asociados.
 * @param {string} token
 * @param {string} subtipologiaId
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function eliminarSubtipologia(token, subtipologiaId) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var id = String(subtipologiaId || '').trim();
  if (!id) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'ID de subtipología obligatorio.', null);
  }

  return withScriptLock(function () {
    var pagos = readSheetObjects(APP_CONFIG.SHEETS.PAGOS);
    var tienePagos = pagos.some(function (p) {
      return String(p.ID_Subtipologia) === id;
    });

    if (tienePagos) {
      return buildResponse(
        false,
        APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR,
        'No se puede eliminar porque tiene pagos asociados. Desactívala en su lugar.',
        null
      );
    }

    var eliminada = deleteSheetRowById(APP_CONFIG.SHEETS.SUBTIPOLOGIAS, 'ID', id);
    if (!eliminada) {
      return buildResponse(false, APP_CONFIG.RESPONSE_CODES.NOT_FOUND, 'Subtipología no encontrada.', null);
    }

    // Recompactar prioridades restantes
    var restantes = readSheetObjects(APP_CONFIG.SHEETS.SUBTIPOLOGIAS);
    restantes.sort(function (a, b) {
      return Number(a.Prioridad || 999) - Number(b.Prioridad || 999);
    });
    for (var i = 0; i < restantes.length; i++) {
      updateSheetRowById(APP_CONFIG.SHEETS.SUBTIPOLOGIAS, 'ID', restantes[i].ID, {
        Prioridad: i + 1
      });
    }

    registrarAuditoria('DELETE', 'Subtipologia', id, auth.usuario, eliminada);
    return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Subtipología eliminada.', eliminada);
  });
}
