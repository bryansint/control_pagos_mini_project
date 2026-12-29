/**
 * Servicio de pagos: reparto automático por prioridad, registro, edición,
 * eliminación física completa con auditoría e historial filtrable.
 */

/**
 * Busca o crea la subtipología especial "Excedente" dentro de un presupuesto (bajo withScriptLock).
 * @param {string} presupuestoId
 * @param {string} actor
 * @returns {string} ID de la subtipología Excedente
 */
function asegurarSubtipologiaExcedente_(presupuestoId, actor) {
  var nombreExc = APP_CONFIG.NOMBRE_SUBTIPOLOGIA_EXCEDENTE;
  var existentes = readSheetObjects(APP_CONFIG.SHEETS.SUBTIPOLOGIAS);
  for (var i = 0; i < existentes.length; i++) {
    var s = existentes[i];
    if (
      String(s.ID_Presupuesto || 'PRE_DEFAULT').trim() === presupuestoId &&
      isTruthyFlag(s.Activa) &&
      String(s.Nombre || '').trim().toLowerCase() === nombreExc.toLowerCase()
    ) {
      return String(s.ID);
    }
  }

  var nueva = {
    ID: 'SUB_' + Utilities.getUuid().slice(0, 8),
    ID_Presupuesto: presupuestoId,
    Nombre: nombreExc,
    TopePorPersona: 0,
    Prioridad: 999,
    Activa: true
  };
  appendSheetObject(APP_CONFIG.SHEETS.SUBTIPOLOGIAS, nueva);
  registrarAuditoria('INSERT', 'Subtipologia', nueva.ID, actor || 'sistema', nueva);
  return nueva.ID;
}

/**
 * Calcula la distribución automática de un importe para una persona según prioridades activas.
 * Si no hay partidas o hay sobrante, lo dirige a la partida especial "Excedente".
 * @param {string} personaId
 * @param {number} importe
 * @returns {Object}
 */
function calcularDistribucionAutomatica(personaId, importe) {
  var personas = readSheetObjects(APP_CONFIG.SHEETS.PERSONAS);
  var persona = null;
  for (var pIdx = 0; pIdx < personas.length; pIdx++) {
    if (String(personas[pIdx].ID) === String(personaId)) {
      persona = personas[pIdx];
      break;
    }
  }
  if (!persona) {
    throw new Error('La persona seleccionada no existe.');
  }

  var presupuestoId = String(persona.ID_Presupuesto || 'PRE_DEFAULT').trim();
  var presupuestos = readSheetObjects(APP_CONFIG.SHEETS.PRESUPUESTOS);
  var preObj = null;
  for (var prIdx = 0; prIdx < presupuestos.length; prIdx++) {
    if (String(presupuestos[prIdx].ID) === presupuestoId) {
      preObj = presupuestos[prIdx];
      break;
    }
  }
  var topePresupuesto = preObj ? round2_(preObj.TopeTotal) : 0;
  var tipoTope = String(persona.TipoTope || 'GENERAL').toUpperCase();
  var objetivoPersona = tipoTope === 'MANUAL' ? round2_(persona.ObjetivoManual) : topePresupuesto;

  var nombreExc = APP_CONFIG.NOMBRE_SUBTIPOLOGIA_EXCEDENTE.toLowerCase();
  var todasActivas = readSheetObjects(APP_CONFIG.SHEETS.SUBTIPOLOGIAS)
    .filter(function (s) {
      return isTruthyFlag(s.Activa) && String(s.ID_Presupuesto || 'PRE_DEFAULT').trim() === presupuestoId;
    })
    .map(function (s) {
      return {
        ID: String(s.ID),
        Nombre: String(s.Nombre),
        TopePorPersona: round2_(s.TopePorPersona),
        Prioridad: Number(s.Prioridad || 999)
      };
    });

  var partidaExcedente = null;
  var partidasNormales = [];
  todasActivas.forEach(function (s) {
    if (s.Nombre.trim().toLowerCase() === nombreExc) {
      partidaExcedente = s;
    } else {
      partidasNormales.push(s);
    }
  });
  partidasNormales.sort(function (a, b) {
    return a.Prioridad - b.Prioridad;
  });

  var pagosPersona = readSheetObjects(APP_CONFIG.SHEETS.PAGOS).filter(function (p) {
    return String(p.ID_Persona) === String(personaId);
  });

  var pagadoPorSub = {};
  var totalPagadoActual = 0;
  pagosPersona.forEach(function (p) {
    var sid = String(p.ID_Subtipologia);
    var imp = Number(p.Importe || 0);
    pagadoPorSub[sid] = (pagadoPorSub[sid] || 0) + imp;
    totalPagadoActual += imp;
  });
  totalPagadoActual = round2_(totalPagadoActual);

  var restante = round2_(importe);
  var lineas = [];

  for (var i = 0; i < partidasNormales.length; i++) {
    var sub = partidasNormales[i];
    var yaPagado = round2_(pagadoPorSub[sub.ID] || 0);
    var pendiente = round2_(Math.max(0, sub.TopePorPersona - yaPagado));
    var asignado = 0;

    if (restante > 0 && pendiente > 0) {
      asignado = round2_(Math.min(restante, pendiente));
      restante = round2_(restante - asignado);
    }

    lineas.push({
      idSubtipologia: sub.ID,
      nombre: sub.Nombre,
      prioridad: sub.Prioridad,
      tope: sub.TopePorPersona,
      yaPagado: yaPagado,
      pendienteAntes: pendiente,
      esExcedente: false,
      importe: asignado
    });
  }

  var hayExcedentePartidas = restante > 0;
  var importeExcedentePartidas = round2_(restante);
  if (hayExcedentePartidas) {
    lineas.push({
      idSubtipologia: partidaExcedente ? partidaExcedente.ID : '__AUTO_EXCEDENTE__',
      nombre: APP_CONFIG.NOMBRE_SUBTIPOLOGIA_EXCEDENTE,
      prioridad: 999,
      tope: 0,
      yaPagado: partidaExcedente ? round2_(pagadoPorSub[partidaExcedente.ID] || 0) : 0,
      pendienteAntes: 0,
      esExcedente: true,
      crearaAutomaticamente: !partidaExcedente,
      importe: importeExcedentePartidas
    });
  }

  // Ajuste de céntimo residual para cuadrar exactamente con el importe total
  var sumaActual = round2_(lineas.reduce(function (acc, l) { return acc + l.importe; }, 0));
  var diff = round2_(round2_(importe) - sumaActual);
  if (Math.abs(diff) >= 0.01 && lineas.length > 0) {
    lineas[lineas.length - 1].importe = round2_(lineas[lineas.length - 1].importe + diff);
  }

  var nuevoTotalPersona = round2_(totalPagadoActual + round2_(importe));
  var excesoSobreTopePersona = round2_(Math.max(0, nuevoTotalPersona - objetivoPersona));
  var superaTopePersona = objetivoPersona > 0 && excesoSobreTopePersona > 0;

  var mensajes = [];
  if (superaTopePersona) {
    mensajes.push(
      'Con este ingreso, ' + persona.Nombre + ' acumulará ' + nuevoTotalPersona.toFixed(2) +
      ' € (supera su tope de ' + objetivoPersona.toFixed(2) + ' € en +' + excesoSobreTopePersona.toFixed(2) + ' €).'
    );
  }
  if (hayExcedentePartidas) {
    mensajes.push(
      'Sobran ' + importeExcedentePartidas.toFixed(2) + ' € sin asignar a partidas específicas. ' +
      'Se enviarán automáticamente a la subtipología "Excedente"' +
      (!partidaExcedente ? ' (se creará automáticamente si no existe).' : '.')
    );
  }

  return {
    lineas: lineas,
    hayExcedentePartidas: hayExcedentePartidas,
    importeExcedentePartidas: importeExcedentePartidas,
    superaTopePersona: superaTopePersona,
    objetivoPersona: objetivoPersona,
    nuevoTotalPersona: nuevoTotalPersona,
    excesoSobreTopePersona: excesoSobreTopePersona,
    crearaSubtipologiaExcedente: hayExcedentePartidas && !partidaExcedente,
    mensajeExcedente: mensajes.join(' ')
  };
}

/**
 * Endpoint para previsualizar el reparto automático antes de confirmar el pago.
 * @param {string} token
 * @param {string} personaId
 * @param {number} importe
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function previsualizarDistribucion(token, personaId, importe) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var imp = round2_(importe);
  if (!personaId || isNaN(imp) || imp <= 0) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'Indica una persona y un importe mayor que 0.', null);
  }

  try {
    var resultado = calcularDistribucionAutomatica(personaId, imp);
    return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Previsualización calculada.', resultado);
  } catch (e) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, e.message, null);
  }
}

/**
 * Valida que ninguna partida normal supere su pendiente real antes de guardar/actualizar.
 * @param {string} personaId
 * @param {string} presupuestoId
 * @param {Array<Object>} lineas
 * @param {string=} excluirMovimientoId
 * @returns {string|null} Mensaje de error o null si es válido
 */
function validarTopesDistribucionCustom_(personaId, presupuestoId, lineas, excluirMovimientoId) {
  var nombreExc = APP_CONFIG.NOMBRE_SUBTIPOLOGIA_EXCEDENTE.toLowerCase();
  var subsMap = {};
  readSheetObjects(APP_CONFIG.SHEETS.SUBTIPOLOGIAS).forEach(function (s) {
    if (String(s.ID_Presupuesto || 'PRE_DEFAULT').trim() === presupuestoId) {
      subsMap[String(s.ID)] = {
        Nombre: String(s.Nombre || ''),
        TopePorPersona: round2_(s.TopePorPersona),
        esExcedente: String(s.Nombre || '').trim().toLowerCase() === nombreExc
      };
    }
  });

  var pagadoPorSub = {};
  readSheetObjects(APP_CONFIG.SHEETS.PAGOS).forEach(function (p) {
    if (String(p.ID_Persona) !== String(personaId)) {
      return;
    }
    if (excluirMovimientoId && String(p.ID_Movimiento) === String(excluirMovimientoId)) {
      return;
    }
    var sid = String(p.ID_Subtipologia);
    pagadoPorSub[sid] = (pagadoPorSub[sid] || 0) + Number(p.Importe || 0);
  });

  for (var i = 0; i < lineas.length; i++) {
    var l = lineas[i];
    var imp = round2_(l.importe || 0);
    if (imp <= 0 || String(l.idSubtipologia) === '__AUTO_EXCEDENTE__') {
      continue;
    }
    var sub = subsMap[String(l.idSubtipologia)];
    if (!sub || sub.esExcedente) {
      continue;
    }
    var pendiente = round2_(Math.max(0, sub.TopePorPersona - round2_(pagadoPorSub[String(l.idSubtipologia)] || 0)));
    if (imp > pendiente + 0.01) {
      return 'La partida "' + sub.Nombre + '" supera su tope pendiente (máximo permitido: ' + pendiente.toFixed(2) + ' €).';
    }
  }
  return null;
}

/**
 * Obtiene un movimiento completo con su distribución exacta guardada y el pendiente real de cada partida.
 * @param {string} token
 * @param {string} movimientoId
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function obtenerMovimientoPago(token, movimientoId) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var movId = String(movimientoId || '').trim();
  if (!movId) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'ID_Movimiento obligatorio.', null);
  }

  var pagos = readSheetObjects(APP_CONFIG.SHEETS.PAGOS);
  var filasMov = pagos.filter(function (p) { return String(p.ID_Movimiento) === movId; });
  if (filasMov.length === 0) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.NOT_FOUND, 'Movimiento no encontrado.', null);
  }

  var personaId = String(filasMov[0].ID_Persona);
  var presupuestoId = String(filasMov[0].ID_Presupuesto || 'PRE_DEFAULT').trim();
  var nombreExc = APP_CONFIG.NOMBRE_SUBTIPOLOGIA_EXCEDENTE.toLowerCase();

  var pagadoSinEsteMov = {};
  pagos.forEach(function (p) {
    if (String(p.ID_Persona) === personaId && String(p.ID_Movimiento) !== movId) {
      var sid = String(p.ID_Subtipologia);
      pagadoSinEsteMov[sid] = (pagadoSinEsteMov[sid] || 0) + Number(p.Importe || 0);
    }
  });

  var importePorSubEnMov = {};
  var importeTotal = 0;
  filasMov.forEach(function (f) {
    var sid = String(f.ID_Subtipologia);
    var imp = round2_(f.Importe);
    importePorSubEnMov[sid] = round2_((importePorSubEnMov[sid] || 0) + imp);
    importeTotal = round2_(importeTotal + imp);
  });

  var subs = readSheetObjects(APP_CONFIG.SHEETS.SUBTIPOLOGIAS)
    .filter(function (s) {
      return isTruthyFlag(s.Activa) && String(s.ID_Presupuesto || 'PRE_DEFAULT').trim() === presupuestoId;
    })
    .map(function (s) {
      var sid = String(s.ID);
      var esExc = String(s.Nombre || '').trim().toLowerCase() === nombreExc;
      var tope = round2_(s.TopePorPersona);
      var yaPagado = round2_(pagadoSinEsteMov[sid] || 0);
      return {
        idSubtipologia: sid,
        nombre: String(s.Nombre || ''),
        prioridad: Number(s.Prioridad || 999),
        tope: tope,
        yaPagado: yaPagado,
        pendienteAntes: esExc ? 0 : round2_(Math.max(0, tope - yaPagado)),
        esExcedente: esExc,
        importe: round2_(importePorSubEnMov[sid] || 0)
      };
    })
    .sort(function (a, b) {
      if (a.esExcedente !== b.esExcedente) {
        return a.esExcedente ? 1 : -1;
      }
      return a.prioridad - b.prioridad;
    });

  return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Movimiento cargado.', {
    idMovimiento: movId,
    idPersona: personaId,
    idPresupuesto: presupuestoId,
    importeTotal: importeTotal,
    fechaPago: serializeSheetDate(filasMov[0].FechaPago, 'yyyy-MM-dd'),
    metodoPago: String(filasMov[0].MetodoPago || 'Bizum'),
    concepto: String(filasMov[0].Concepto || ''),
    lineas: subs
  });
}

/**
 * Registra un ingreso de dinero repartido por subtipologías bajo un mismo ID_Movimiento.
 * @param {string} token
 * @param {{ personaId: string, importeTotal: number, fechaPago?: string, metodoPago?: string, concepto?: string, distribucionCustom?: Array<Object> }} pagoPayload
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function registrarPago(token, pagoPayload) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var payload = pagoPayload || {};
  var personaId = String(payload.personaId || '').trim();
  var importeTotal = round2_(payload.importeTotal);

  if (!personaId || isNaN(importeTotal) || importeTotal <= 0) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'Persona e importe mayor que 0 son obligatorios.', null);
  }

  return withScriptLock(function () {
    try {
      var personas = readSheetObjects(APP_CONFIG.SHEETS.PERSONAS);
      var personaObj = null;
      for (var i = 0; i < personas.length; i++) {
        if (String(personas[i].ID) === personaId) {
          personaObj = personas[i];
          break;
        }
      }
      if (!personaObj) {
        return buildResponse(false, APP_CONFIG.RESPONSE_CODES.NOT_FOUND, 'La persona seleccionada no existe.', null);
      }

      var presupuestoId = String(personaObj.ID_Presupuesto || 'PRE_DEFAULT').trim();
      var lineasARegistrar = [];
      if (Array.isArray(payload.distribucionCustom) && payload.distribucionCustom.length > 0) {
        var sumaCustom = round2_(payload.distribucionCustom.reduce(function (acc, item) {
          return acc + round2_(item.importe || 0);
        }, 0));
        if (Math.abs(sumaCustom - importeTotal) > 0.01) {
          return buildResponse(
            false,
            APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR,
            'La suma del desglose (' + sumaCustom.toFixed(2) + ') no coincide con el importe total (' + importeTotal.toFixed(2) + ').',
            null
          );
        }
        var errTope = validarTopesDistribucionCustom_(personaId, presupuestoId, payload.distribucionCustom, null);
        if (errTope) {
          return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, errTope, null);
        }
        lineasARegistrar = payload.distribucionCustom;
      } else {
        lineasARegistrar = calcularDistribucionAutomatica(personaId, importeTotal).lineas;
      }

      var idMovimiento = 'MOV_' + Utilities.getUuid().slice(0, 8);
      var ahora = new Date();
      var fechaHoraRegistro = formatDateMadrid(ahora, 'yyyy-MM-dd HH:mm:ss');
      var fechaPago = String(payload.fechaPago || formatDateMadrid(ahora, 'yyyy-MM-dd')).trim();
      var metodoPago = String(payload.metodoPago || 'Efectivo').trim();
      var concepto = String(payload.concepto || '').trim();

      var filasCreadas = [];
      lineasARegistrar.forEach(function (linea) {
        var impLinea = round2_(linea.importe || 0);
        if (impLinea <= 0) {
          return;
        }
        var subId = String(linea.idSubtipologia || '');
        if (subId === '__AUTO_EXCEDENTE__') {
          subId = asegurarSubtipologiaExcedente_(presupuestoId, auth.usuario);
        }
        var fila = {
          ID_Pago: 'PAG_' + Utilities.getUuid().slice(0, 8),
          ID_Movimiento: idMovimiento,
          FechaHoraRegistro: fechaHoraRegistro,
          FechaPago: fechaPago,
          ID_Persona: personaId,
          ID_Presupuesto: presupuestoId,
          ID_Subtipologia: subId,
          Importe: impLinea,
          MetodoPago: metodoPago,
          Concepto: concepto,
          RegistradoPor: auth.usuario
        };
        appendSheetObject(APP_CONFIG.SHEETS.PAGOS, fila);
        filasCreadas.push(fila);
      });

      if (filasCreadas.length === 0) {
        return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'No hay importes positivos para registrar en ninguna partida.', null);
      }

      registrarAuditoria('INSERT', 'Pago', idMovimiento, auth.usuario, {
        personaId: personaId,
        presupuestoId: presupuestoId,
        importeTotal: importeTotal,
        lineas: filasCreadas
      });

      return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Pago registrado correctamente.', {
        idMovimiento: idMovimiento,
        lineas: filasCreadas
      });
    } catch (e) {
      return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, e.message || 'Error al registrar el pago.', null);
    }
  });
}

/**
 * Actualiza un movimiento de pago existente reemplazando sus líneas bajo LockService.
 * @param {string} token
 * @param {string} movimientoId
 * @param {Object} pagoPayload
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function actualizarPago(token, movimientoId, pagoPayload) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var movId = String(movimientoId || '').trim();
  if (!movId) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'ID_Movimiento obligatorio.', null);
  }

  return withScriptLock(function () {
    var sheet = getRequiredSheet_(APP_CONFIG.SHEETS.PAGOS);
    var pagos = readSheetObjects(APP_CONFIG.SHEETS.PAGOS);
    var previas = pagos.filter(function (p) { return String(p.ID_Movimiento) === movId; });

    if (previas.length === 0) {
      return buildResponse(false, APP_CONFIG.RESPONSE_CODES.NOT_FOUND, 'Movimiento no encontrado.', null);
    }

    var payload = pagoPayload || {};
    var personaId = String(payload.personaId || previas[0].ID_Persona);
    var presupuestoId = String(previas[0].ID_Presupuesto || 'PRE_DEFAULT').trim();
    var importeTotal = round2_(payload.importeTotal);
    var lineas = Array.isArray(payload.distribucionCustom) && payload.distribucionCustom.length > 0
      ? payload.distribucionCustom
      : calcularDistribucionAutomatica(personaId, importeTotal).lineas;

    if (Array.isArray(payload.distribucionCustom) && payload.distribucionCustom.length > 0) {
      var errTopeUpd = validarTopesDistribucionCustom_(personaId, presupuestoId, payload.distribucionCustom, movId);
      if (errTopeUpd) {
        return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, errTopeUpd, null);
      }
    }

    previas.sort(function (a, b) { return b._rowNumber - a._rowNumber; });
    previas.forEach(function (p) { sheet.deleteRow(p._rowNumber); });

    var ahora = new Date();
    var fechaHoraRegistro = formatDateMadrid(ahora, 'yyyy-MM-dd HH:mm:ss');
    var nuevas = [];

    lineas.forEach(function (linea) {
      var imp = round2_(linea.importe || 0);
      if (imp <= 0) {
        return;
      }
      var subId = String(linea.idSubtipologia || '');
      if (subId === '__AUTO_EXCEDENTE__') {
        subId = asegurarSubtipologiaExcedente_(presupuestoId, auth.usuario);
      }
      var fila = {
        ID_Pago: 'PAG_' + Utilities.getUuid().slice(0, 8),
        ID_Movimiento: movId,
        FechaHoraRegistro: fechaHoraRegistro,
        FechaPago: String(payload.fechaPago || previas[0].FechaPago),
        ID_Persona: personaId,
        ID_Presupuesto: presupuestoId,
        ID_Subtipologia: subId,
        Importe: imp,
        MetodoPago: String(payload.metodoPago || previas[0].MetodoPago),
        Concepto: String(payload.concepto !== undefined ? payload.concepto : previas[0].Concepto),
        RegistradoPor: auth.usuario
      };
      appendSheetObject(APP_CONFIG.SHEETS.PAGOS, fila);
      nuevas.push(fila);
    });

    registrarAuditoria('UPDATE', 'Pago', movId, auth.usuario, {
      antes: previas,
      despues: nuevas
    });

    return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Movimiento actualizado.', {
      idMovimiento: movId,
      lineas: nuevas
    });
  });
}

/**
 * Elimina físicamente todas las filas de un movimiento de pago y deja snapshot en Auditoria.
 * @param {string} token
 * @param {string} movimientoId
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function eliminarMovimientoPago(token, movimientoId) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var movId = String(movimientoId || '').trim();
  if (!movId) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'ID_Movimiento obligatorio.', null);
  }

  return withScriptLock(function () {
    var sheet = getRequiredSheet_(APP_CONFIG.SHEETS.PAGOS);
    var pagos = readSheetObjects(APP_CONFIG.SHEETS.PAGOS);
    var aEliminar = pagos.filter(function (p) {
      return String(p.ID_Movimiento) === movId;
    });

    if (aEliminar.length === 0) {
      return buildResponse(false, APP_CONFIG.RESPONSE_CODES.NOT_FOUND, 'No se encontró el movimiento indicado.', null);
    }

    aEliminar.sort(function (a, b) {
      return b._rowNumber - a._rowNumber;
    });

    aEliminar.forEach(function (p) {
      sheet.deleteRow(p._rowNumber);
    });

    registrarAuditoria('DELETE', 'Pago', movId, auth.usuario, {
      movimientoId: movId,
      filasEliminadas: aEliminar
    });

    return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Movimiento eliminado permanentemente y auditado.', {
      idMovimiento: movId,
      filasEliminadasCount: aEliminar.length
    });
  });
}

/**
 * Consulta el historial de pagos filtrable por persona, subtipología y rango de fechas.
 * @param {string} token
 * @param {{ personaId?: string, subtipologiaId?: string, fechaDesde?: string, fechaHasta?: string }=} filtros
 * @returns {{ ok: boolean, code: string, message: string, data: Array<Object>|null }}
 */
function listarHistorialPagos(token, filtros) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var opts = filtros || {};
  var personaFiltro = opts.personaId && opts.personaId !== 'TODAS' ? String(opts.personaId).trim() : '';
  var presupuestoFiltro = opts.presupuestoId && opts.presupuestoId !== 'TODOS' ? String(opts.presupuestoId).trim() : '';
  var subFiltro = opts.subtipologiaId && opts.subtipologiaId !== 'TODAS' ? String(opts.subtipologiaId).trim() : '';
  var fechaDesde = opts.fechaDesde ? String(opts.fechaDesde).trim() : '';
  var fechaHasta = opts.fechaHasta ? String(opts.fechaHasta).trim() : '';

  var personasMap = {};
  readSheetObjects(APP_CONFIG.SHEETS.PERSONAS).forEach(function (p) {
    personasMap[String(p.ID)] = String(p.Nombre || '');
  });

  var preMap = {};
  readSheetObjects(APP_CONFIG.SHEETS.PRESUPUESTOS).forEach(function (pr) {
    preMap[String(pr.ID)] = String(pr.Nombre || '');
  });

  var subMap = {};
  readSheetObjects(APP_CONFIG.SHEETS.SUBTIPOLOGIAS).forEach(function (s) {
    subMap[String(s.ID)] = String(s.Nombre || '');
  });

  var pagos = readSheetObjects(APP_CONFIG.SHEETS.PAGOS);
  var filtrados = pagos.filter(function (p) {
    if (personaFiltro && String(p.ID_Persona) !== personaFiltro) {
      return false;
    }
    if (presupuestoFiltro && String(p.ID_Presupuesto || 'PRE_DEFAULT') !== presupuestoFiltro) {
      return false;
    }
    if (subFiltro && String(p.ID_Subtipologia) !== subFiltro) {
      return false;
    }
    var fp = String(p.FechaPago || '');
    if (fechaDesde && fp < fechaDesde) {
      return false;
    }
    if (fechaHasta && fp > fechaHasta) {
      return false;
    }
    return true;
  }).map(function (p) {
    var preId = String(p.ID_Presupuesto || 'PRE_DEFAULT');
    return {
      idPago: String(p.ID_Pago || ''),
      idMovimiento: String(p.ID_Movimiento || ''),
      fechaHoraRegistro: serializeSheetDate(p.FechaHoraRegistro, 'yyyy-MM-dd HH:mm:ss'),
      fechaPago: serializeSheetDate(p.FechaPago, 'yyyy-MM-dd'),
      idPersona: String(p.ID_Persona || ''),
      personaNombre: personasMap[String(p.ID_Persona)] || '(Persona eliminada)',
      idPresupuesto: preId,
      presupuestoNombre: preMap[preId] || '(Presupuesto)',
      idSubtipologia: String(p.ID_Subtipologia || ''),
      subtipologiaNombre: subMap[String(p.ID_Subtipologia)] || '(Subtipología)',
      importe: round2_(p.Importe),
      metodoPago: String(p.MetodoPago || ''),
      concepto: String(p.Concepto || ''),
      registradoPor: String(p.RegistradoPor || '')
    };
  });

  filtrados.sort(function (a, b) {
    return b.fechaHoraRegistro.localeCompare(a.fechaHoraRegistro);
  });

  return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Historial cargado.', filtrados);
}
