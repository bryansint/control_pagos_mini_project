/**
 * Servicio de configuración del viaje: presupuestos, tope global y subtipologías con prioridades.
 */

/**
 * Lista todos los presupuestos con sus subtipologías agrupadas y ordenadas por Prioridad.
 * @param {string} token
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function listarPresupuestos(token) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var presupuestosRaw = readSheetObjects(APP_CONFIG.SHEETS.PRESUPUESTOS);
  var subtipologiasRaw = readSheetObjects(APP_CONFIG.SHEETS.SUBTIPOLOGIAS);

  var subsPorPresupuesto = {};
  subtipologiasRaw.forEach(function (s) {
    var pid = String(s.ID_Presupuesto || 'PRE_DEFAULT').trim();
    if (!subsPorPresupuesto[pid]) {
      subsPorPresupuesto[pid] = [];
    }
    subsPorPresupuesto[pid].push({
      ID: String(s.ID || ''),
      ID_Presupuesto: pid,
      Nombre: String(s.Nombre || ''),
      TopePorPersona: Number(s.TopePorPersona || 0),
      Prioridad: Number(s.Prioridad || 999),
      Activa: isTruthyFlag(s.Activa)
    });
  });

  var presupuestos = presupuestosRaw.map(function (p) {
    var id = String(p.ID || '');
    var subs = (subsPorPresupuesto[id] || []).sort(function (a, b) {
      return a.Prioridad - b.Prioridad;
    });
    var sumaActivas = subs.reduce(function (acc, s) {
      return s.Activa ? acc + s.TopePorPersona : acc;
    }, 0);

    return {
      ID: id,
      Nombre: String(p.Nombre || ''),
      Descripcion: String(p.Descripcion || ''),
      TopeTotal: Number(p.TopeTotal || 0),
      Moneda: String(p.Moneda || 'EUR'),
      Activo: isTruthyFlag(p.Activo),
      CreadoEn: String(p.CreadoEn || ''),
      sumaSubtipologiasActivas: Math.round(sumaActivas * 100) / 100,
      subtipologias: subs
    };
  });

  return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Presupuestos cargados.', {
    presupuestos: presupuestos
  });
}

/**
 * Obtiene la configuración global y los presupuestos con sus subtipologías.
 * @param {string} token
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function obtenerConfiguracion(token) {
  var resPre = listarPresupuestos(token);
  if (!resPre.ok) {
    return resPre;
  }

  var configRows = readSheetObjects(APP_CONFIG.SHEETS.CONFIG);
  var configMap = {};
  configRows.forEach(function (row) {
    configMap[String(row.Clave || '').trim()] = row.Valor;
  });

  var presupuestos = resPre.data.presupuestos || [];
  var todasSubtipologias = [];
  presupuestos.forEach(function (p) {
    (p.subtipologias || []).forEach(function (s) {
      todasSubtipologias.push(s);
    });
  });

  return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Configuración cargada.', {
    objetivoMinimoGlobal: Number(configMap.OBJETIVO_MINIMO_GLOBAL || 0),
    moneda: String(configMap.MONEDA || 'EUR'),
    nombreViaje: String(configMap.NOMBRE_VIAJE || APP_CONFIG.APP_NAME),
    presupuestos: presupuestos,
    subtipologias: todasSubtipologias
  });
}

/**
 * Crea o actualiza un presupuesto.
 * @param {string} token
 * @param {{ ID?: string, Nombre: string, Descripcion?: string, TopeTotal: number, Moneda?: string, Activo?: boolean }} presupuestoData
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function guardarPresupuesto(token, presupuestoData) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var input = presupuestoData || {};
  var nombre = String(input.Nombre || '').trim();
  var topeTotal = Number(input.TopeTotal);
  var moneda = String(input.Moneda || 'EUR').trim().toUpperCase();
  var descripcion = String(input.Descripcion || '').trim();
  var activo = input.Activo !== undefined ? Boolean(input.Activo) : true;

  if (!nombre) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'El nombre del presupuesto es obligatorio.', null);
  }
  if (isNaN(topeTotal) || topeTotal <= 0) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'El tope total por persona debe ser mayor que 0.', null);
  }

  return withScriptLock(function () {
    var id = String(input.ID || '').trim();
    var ahora = formatDateMadrid(new Date(), 'yyyy-MM-dd HH:mm:ss');

    if (!id) {
      var nuevo = {
        ID: 'PRE_' + Utilities.getUuid().slice(0, 8),
        Nombre: nombre,
        Descripcion: descripcion,
        TopeTotal: Math.round(topeTotal * 100) / 100,
        Moneda: moneda || 'EUR',
        Activo: activo,
        CreadoEn: ahora
      };
      appendSheetObject(APP_CONFIG.SHEETS.PRESUPUESTOS, nuevo);
      registrarAuditoria('INSERT', 'Presupuesto', nuevo.ID, auth.usuario, nuevo);
      return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Presupuesto creado.', nuevo);
    }

    var existentes = readSheetObjects(APP_CONFIG.SHEETS.PRESUPUESTOS);
    var previo = null;
    for (var i = 0; i < existentes.length; i++) {
      if (String(existentes[i].ID) === id) {
        previo = existentes[i];
        break;
      }
    }
    if (!previo) {
      return buildResponse(false, APP_CONFIG.RESPONSE_CODES.NOT_FOUND, 'Presupuesto no encontrado.', null);
    }

    var cambios = {
      Nombre: nombre,
      Descripcion: descripcion,
      TopeTotal: Math.round(topeTotal * 100) / 100,
      Moneda: moneda || 'EUR',
      Activo: activo
    };
    var actualizado = updateSheetRowById(APP_CONFIG.SHEETS.PRESUPUESTOS, 'ID', id, cambios);
    registrarAuditoria('UPDATE', 'Presupuesto', id, auth.usuario, {
      antes: previo,
      despues: actualizado
    });
    return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Presupuesto actualizado.', actualizado);
  });
}

/**
 * Elimina un presupuesto si no tiene personas o pagos vinculados.
 * Si tiene partidas/subtipologías sin pagos, permite borrado en cascada con forzarPartidas = true.
 * @param {string} token
 * @param {string} presupuestoId
 * @param {boolean=} forzarPartidas
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function eliminarPresupuesto(token, presupuestoId, forzarPartidas) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var id = String(presupuestoId || '').trim();
  if (!id) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'ID de presupuesto obligatorio.', null);
  }

  return withScriptLock(function () {
    var personas = readSheetObjects(APP_CONFIG.SHEETS.PERSONAS);
    if (personas.some(function (p) { return String(p.ID_Presupuesto) === id; })) {
      return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'No se puede eliminar: hay personas vinculadas a este presupuesto.', null);
    }

    var pagos = readSheetObjects(APP_CONFIG.SHEETS.PAGOS);
    if (pagos.some(function (p) { return String(p.ID_Presupuesto) === id; })) {
      return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'No se puede eliminar: hay pagos vinculados a este presupuesto.', null);
    }

    var subs = readSheetObjects(APP_CONFIG.SHEETS.SUBTIPOLOGIAS).filter(function (s) {
      return String(s.ID_Presupuesto) === id;
    });

    if (subs.length > 0 && !forzarPartidas) {
      return buildResponse(
        false,
        APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR,
        'Este presupuesto tiene ' + subs.length + ' partida(s) sin pagos asociados. ¿Deseas eliminar el presupuesto junto con sus partidas?',
        { requiereConfirmacionPartidas: true, cantidadPartidas: subs.length }
      );
    }

    var partidasEliminadas = [];
    if (subs.length > 0) {
      var sheetSubs = getRequiredSheet_(APP_CONFIG.SHEETS.SUBTIPOLOGIAS);
      subs.sort(function (a, b) { return b._rowNumber - a._rowNumber; });
      subs.forEach(function (s) {
        sheetSubs.deleteRow(s._rowNumber);
        partidasEliminadas.push(s);
      });
    }

    var eliminado = deleteSheetRowById(APP_CONFIG.SHEETS.PRESUPUESTOS, 'ID', id);
    if (!eliminado) {
      return buildResponse(false, APP_CONFIG.RESPONSE_CODES.NOT_FOUND, 'Presupuesto no encontrado.', null);
    }

    registrarAuditoria('DELETE', 'Presupuesto', id, auth.usuario, {
      presupuesto: eliminado,
      partidasEliminadas: partidasEliminadas
    });
    return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Presupuesto eliminado.', eliminado);
  });
}

/**
 * Crea o actualiza una subtipología dentro de un presupuesto concreto.
 * @param {string} token
 * @param {{ ID?: string, ID_Presupuesto: string, Nombre: string, TopePorPersona: number, Prioridad?: number, Activa?: boolean }} subData
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function guardarSubtipologia(token, subData) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var input = subData || {};
  var presupuestoId = String(input.ID_Presupuesto || '').trim();
  var nombre = String(input.Nombre || '').trim();
  var tope = Number(input.TopePorPersona);

  if (!presupuestoId) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'Debes indicar el presupuesto de la partida.', null);
  }
  if (!nombre) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'El nombre de la partida es obligatorio.', null);
  }
  if (isNaN(tope) || tope < 0) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'El tope por persona debe ser mayor o igual a 0.', null);
  }

  return withScriptLock(function () {
    var presupuestos = readSheetObjects(APP_CONFIG.SHEETS.PRESUPUESTOS);
    if (!presupuestos.some(function (p) { return String(p.ID) === presupuestoId; })) {
      return buildResponse(false, APP_CONFIG.RESPONSE_CODES.NOT_FOUND, 'El presupuesto seleccionado no existe.', null);
    }

    var existentes = readSheetObjects(APP_CONFIG.SHEETS.SUBTIPOLOGIAS);
    var id = String(input.ID || '').trim();
    var esAlta = !id;
    var activa = input.Activa !== undefined ? Boolean(input.Activa) : true;

    var subsDelPresupuesto = existentes.filter(function (s) {
      return String(s.ID_Presupuesto) === presupuestoId;
    });

    var duplicada = subsDelPresupuesto.some(function (s) {
      var misma = String(s.ID) === id;
      return !misma && isTruthyFlag(s.Activa) && activa && String(s.Nombre || '').trim().toLowerCase() === nombre.toLowerCase();
    });

    if (duplicada) {
      return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'Ya existe otra partida activa con ese nombre en este presupuesto.', null);
    }

    if (esAlta) {
      var maxPrioridad = subsDelPresupuesto.reduce(function (maxP, s) {
        return Math.max(maxP, Number(s.Prioridad || 0));
      }, 0);
      var nueva = {
        ID: 'SUB_' + Utilities.getUuid().slice(0, 8),
        ID_Presupuesto: presupuestoId,
        Nombre: nombre,
        TopePorPersona: Math.round(tope * 100) / 100,
        Prioridad: input.Prioridad ? Number(input.Prioridad) : maxPrioridad + 1,
        Activa: activa
      };
      appendSheetObject(APP_CONFIG.SHEETS.SUBTIPOLOGIAS, nueva);
      registrarAuditoria('INSERT', 'Subtipologia', nueva.ID, auth.usuario, nueva);
      return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Partida creada.', nueva);
    }

    var previa = null;
    for (var i = 0; i < existentes.length; i++) {
      if (String(existentes[i].ID) === id) {
        previa = existentes[i];
        break;
      }
    }
    if (!previa) {
      return buildResponse(false, APP_CONFIG.RESPONSE_CODES.NOT_FOUND, 'Partida no encontrada.', null);
    }

    var cambios = {
      ID_Presupuesto: presupuestoId,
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

    return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Partida actualizada.', actualizada);
  });
}

/**
 * Reordena las prioridades de las subtipologías dentro de un presupuesto.
 * @param {string} token
 * @param {string} presupuestoId
 * @param {Array<string>} idsOrdenados
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function reordenarPrioridades(token, presupuestoId, idsOrdenados) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  if (!presupuestoId || !Array.isArray(idsOrdenados) || idsOrdenados.length === 0) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'Debes indicar el presupuesto y el orden de las partidas.', null);
  }

  return withScriptLock(function () {
    for (var i = 0; i < idsOrdenados.length; i++) {
      updateSheetRowById(APP_CONFIG.SHEETS.SUBTIPOLOGIAS, 'ID', idsOrdenados[i], {
        Prioridad: i + 1
      });
    }

    registrarAuditoria('CONFIG', 'Subtipologia', 'PRIORIDADES_' + presupuestoId, auth.usuario, {
      presupuestoId: presupuestoId,
      nuevoOrden: idsOrdenados
    });

    return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Prioridades actualizadas correctamente.', {
      presupuestoId: presupuestoId,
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
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'ID de partida obligatorio.', null);
  }

  return withScriptLock(function () {
    var pagos = readSheetObjects(APP_CONFIG.SHEETS.PAGOS);
    if (pagos.some(function (p) { return String(p.ID_Subtipologia) === id; })) {
      return buildResponse(
        false,
        APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR,
        'No se puede eliminar porque tiene pagos asociados. Desactívala en su lugar.',
        null
      );
    }

    var eliminada = deleteSheetRowById(APP_CONFIG.SHEETS.SUBTIPOLOGIAS, 'ID', id);
    if (!eliminada) {
      return buildResponse(false, APP_CONFIG.RESPONSE_CODES.NOT_FOUND, 'Partida no encontrada.', null);
    }

    var presupuestoId = String(eliminada.ID_Presupuesto || '');
    var restantes = readSheetObjects(APP_CONFIG.SHEETS.SUBTIPOLOGIAS).filter(function (s) {
      return String(s.ID_Presupuesto) === presupuestoId;
    });
    restantes.sort(function (a, b) {
      return Number(a.Prioridad || 999) - Number(b.Prioridad || 999);
    });
    for (var i = 0; i < restantes.length; i++) {
      updateSheetRowById(APP_CONFIG.SHEETS.SUBTIPOLOGIAS, 'ID', restantes[i].ID, {
        Prioridad: i + 1
      });
    }

    registrarAuditoria('DELETE', 'Subtipologia', id, auth.usuario, eliminada);
    return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Partida eliminada.', eliminada);
  });
}
