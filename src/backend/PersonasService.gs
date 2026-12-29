/**
 * Servicio de gestión de participantes vinculados a un Presupuesto (tope del presupuesto o manual).
 */

/**
 * Redondea a 2 decimales evitando errores de coma flotante.
 * @param {number} n
 * @returns {number}
 */
function round2_(n) {
  return Math.round(Number(n || 0) * 100) / 100;
}

/**
 * Crea o actualiza una persona participante vinculada a un presupuesto.
 * @param {string} token
 * @param {{ ID?: string, ID_Presupuesto: string, Nombre: string, Contacto?: string, TipoTope?: string, ObjetivoManual?: number, Notas?: string }} personaData
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function guardarPersona(token, personaData) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var input = personaData || {};
  var presupuestoId = String(input.ID_Presupuesto || '').trim();
  var nombre = String(input.Nombre || '').trim();

  if (!presupuestoId) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'Debes asignar un presupuesto a la persona.', null);
  }
  if (!nombre) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'El nombre de la persona es obligatorio.', null);
  }

  var tipoTope = String(input.TipoTope || 'GENERAL').toUpperCase().trim();
  if (tipoTope !== 'GENERAL' && tipoTope !== 'MANUAL') {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'TipoTope debe ser GENERAL o MANUAL.', null);
  }

  var objetivoManual = tipoTope === 'GENERAL' ? 0 : round2_(input.ObjetivoManual);
  if (tipoTope === 'MANUAL' && (isNaN(objetivoManual) || objetivoManual <= 0)) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'Para tope MANUAL debes indicar un importe mayor que 0.', null);
  }

  return withScriptLock(function () {
    var presupuestos = readSheetObjects(APP_CONFIG.SHEETS.PRESUPUESTOS);
    if (!presupuestos.some(function (p) { return String(p.ID) === presupuestoId; })) {
      return buildResponse(false, APP_CONFIG.RESPONSE_CODES.NOT_FOUND, 'El presupuesto asignado no existe.', null);
    }

    var id = String(input.ID || '').trim();
    var ahora = formatDateMadrid(new Date(), 'yyyy-MM-dd HH:mm:ss');

    if (!id) {
      var nueva = {
        ID: 'PER_' + Utilities.getUuid().slice(0, 8),
        ID_Presupuesto: presupuestoId,
        Nombre: nombre,
        Contacto: String(input.Contacto || '').trim(),
        TipoTope: tipoTope,
        ObjetivoManual: objetivoManual,
        FechaAlta: ahora,
        Notas: String(input.Notas || '').trim()
      };
      appendSheetObject(APP_CONFIG.SHEETS.PERSONAS, nueva);
      registrarAuditoria('INSERT', 'Persona', nueva.ID, auth.usuario, nueva);
      return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Persona registrada correctamente.', nueva);
    }

    var existentes = readSheetObjects(APP_CONFIG.SHEETS.PERSONAS);
    var previa = null;
    for (var i = 0; i < existentes.length; i++) {
      if (String(existentes[i].ID) === id) {
        previa = existentes[i];
        break;
      }
    }
    if (!previa) {
      return buildResponse(false, APP_CONFIG.RESPONSE_CODES.NOT_FOUND, 'Persona no encontrada.', null);
    }

    var cambios = {
      ID_Presupuesto: presupuestoId,
      Nombre: nombre,
      Contacto: String(input.Contacto || '').trim(),
      TipoTope: tipoTope,
      ObjetivoManual: objetivoManual,
      Notas: String(input.Notas || '').trim()
    };

    var actualizada = updateSheetRowById(APP_CONFIG.SHEETS.PERSONAS, 'ID', id, cambios);
    registrarAuditoria('UPDATE', 'Persona', id, auth.usuario, {
      antes: previa,
      despues: actualizada
    });

    return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Persona actualizada correctamente.', actualizada);
  });
}

/**
 * Elimina físicamente una persona (opcionalmente en cascada con sus pagos) dejando traza en Auditoria.
 * @param {string} token
 * @param {string} personaId
 * @param {boolean=} forzarConPagos
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function eliminarPersona(token, personaId, forzarConPagos) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var id = String(personaId || '').trim();
  if (!id) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'ID de persona obligatorio.', null);
  }

  return withScriptLock(function () {
    var pagos = readSheetObjects(APP_CONFIG.SHEETS.PAGOS);
    var pagosPersona = pagos.filter(function (p) {
      return String(p.ID_Persona) === id;
    });

    if (pagosPersona.length > 0 && !forzarConPagos) {
      return buildResponse(
        false,
        APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR,
        'La persona tiene ' + pagosPersona.length + ' registro(s) de pago. Confirma el borrado en cascada para eliminarlos también.',
        { requiereConfirmacionCascada: true, cantidadPagos: pagosPersona.length }
      );
    }

    var pagosEliminados = [];
    if (pagosPersona.length > 0) {
      var sheetPagos = getRequiredSheet_(APP_CONFIG.SHEETS.PAGOS);
      pagosPersona.sort(function (a, b) {
        return b._rowNumber - a._rowNumber;
      });
      pagosPersona.forEach(function (p) {
        sheetPagos.deleteRow(p._rowNumber);
        pagosEliminados.push(p);
      });
    }

    var personaEliminada = deleteSheetRowById(APP_CONFIG.SHEETS.PERSONAS, 'ID', id);
    if (!personaEliminada) {
      return buildResponse(false, APP_CONFIG.RESPONSE_CODES.NOT_FOUND, 'Persona no encontrada.', null);
    }

    registrarAuditoria('DELETE', 'Persona', id, auth.usuario, {
      persona: personaEliminada,
      pagosEliminados: pagosEliminados
    });

    return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Persona eliminada correctamente.', {
      persona: personaEliminada,
      pagosEliminadosCount: pagosEliminados.length
    });
  });
}

/**
 * Lista todas las personas con su presupuesto, resumen económico, desglose y totales globales.
 * @param {string} token
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function listarPersonasResumen(token) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var presupuestosMap = {};
  var presupuestosLista = [];
  readSheetObjects(APP_CONFIG.SHEETS.PRESUPUESTOS).forEach(function (p) {
    var obj = {
      ID: String(p.ID),
      Nombre: String(p.Nombre || ''),
      TopeTotal: round2_(p.TopeTotal),
      Moneda: String(p.Moneda || 'EUR'),
      Activo: isTruthyFlag(p.Activo)
    };
    presupuestosMap[obj.ID] = obj;
    presupuestosLista.push(obj);
  });

  var subsPorPresupuesto = {};
  readSheetObjects(APP_CONFIG.SHEETS.SUBTIPOLOGIAS)
    .filter(function (s) { return isTruthyFlag(s.Activa); })
    .forEach(function (s) {
      var preId = String(s.ID_Presupuesto || 'PRE_DEFAULT');
      if (!subsPorPresupuesto[preId]) {
        subsPorPresupuesto[preId] = [];
      }
      subsPorPresupuesto[preId].push({
        ID: String(s.ID),
        ID_Presupuesto: preId,
        Nombre: String(s.Nombre),
        TopePorPersona: round2_(s.TopePorPersona),
        Prioridad: Number(s.Prioridad || 999)
      });
    });

  Object.keys(subsPorPresupuesto).forEach(function (preId) {
    subsPorPresupuesto[preId].sort(function (a, b) { return a.Prioridad - b.Prioridad; });
  });

  var personas = readSheetObjects(APP_CONFIG.SHEETS.PERSONAS);
  var pagos = readSheetObjects(APP_CONFIG.SHEETS.PAGOS);

  var pagadoPorPersona = {};
  var pagadoPorPersonaSub = {};
  var pagadoGrupoSub = {};

  pagos.forEach(function (p) {
    var pid = String(p.ID_Persona || '');
    var sid = String(p.ID_Subtipologia || '');
    var imp = Number(p.Importe || 0);

    pagadoPorPersona[pid] = (pagadoPorPersona[pid] || 0) + imp;
    pagadoGrupoSub[sid] = (pagadoGrupoSub[sid] || 0) + imp;

    if (!pagadoPorPersonaSub[pid]) {
      pagadoPorPersonaSub[pid] = {};
    }
    pagadoPorPersonaSub[pid][sid] = (pagadoPorPersonaSub[pid][sid] || 0) + imp;
  });

  var objetivoTotalGrupo = 0;
  var recaudadoTotalGrupo = 0;
  var faltanteTotalGrupo = 0;
  var excedenteTotalGrupo = 0;
  var personasPorPresupuesto = {};

  var listaPersonas = personas.map(function (p) {
    var pid = String(p.ID);
    var preId = String(p.ID_Presupuesto || 'PRE_DEFAULT');
    var pre = presupuestosMap[preId] || { ID: preId, Nombre: 'Sin presupuesto', TopeTotal: 0, Moneda: 'EUR' };
    personasPorPresupuesto[preId] = (personasPorPresupuesto[preId] || 0) + 1;

    var tipoTope = String(p.TipoTope || 'GENERAL').toUpperCase();
    var objetivoAplicado = tipoTope === 'MANUAL' ? round2_(p.ObjetivoManual) : round2_(pre.TopeTotal);
    var totalPagado = round2_(pagadoPorPersona[pid] || 0);
    var faltante = round2_(Math.max(0, objetivoAplicado - totalPagado));
    var excedente = round2_(Math.max(0, totalPagado - objetivoAplicado));
    var porcentaje = objetivoAplicado > 0 ? Math.round((totalPagado / objetivoAplicado) * 1000) / 10 : 0;

    objetivoTotalGrupo += objetivoAplicado;
    recaudadoTotalGrupo += totalPagado;
    faltanteTotalGrupo += faltante;
    excedenteTotalGrupo += excedente;

    var subsDePersona = subsPorPresupuesto[preId] || [];
    var desgloseSubtipologias = subsDePersona.map(function (s) {
      var pagadoSub = round2_((pagadoPorPersonaSub[pid] && pagadoPorPersonaSub[pid][s.ID]) || 0);
      return {
        idSubtipologia: s.ID,
        nombre: s.Nombre,
        prioridad: s.Prioridad,
        tope: s.TopePorPersona,
        esExcedente: String(s.Nombre || '').trim().toLowerCase() === APP_CONFIG.NOMBRE_SUBTIPOLOGIA_EXCEDENTE.toLowerCase(),
        pagado: pagadoSub,
        faltante: round2_(Math.max(0, s.TopePorPersona - pagadoSub))
      };
    });

    return {
      ID: pid,
      ID_Presupuesto: preId,
      PresupuestoNombre: pre.Nombre,
      PresupuestoTope: pre.TopeTotal,
      Moneda: pre.Moneda,
      Nombre: String(p.Nombre || ''),
      Contacto: String(p.Contacto || ''),
      TipoTope: tipoTope,
      ObjetivoManual: round2_(p.ObjetivoManual || 0),
      ObjetivoAplicado: objetivoAplicado,
      TotalPagado: totalPagado,
      Faltante: faltante,
      Excedente: excedente,
      Porcentaje: porcentaje,
      FechaAlta: serializeSheetDate(p.FechaAlta, 'yyyy-MM-dd HH:mm:ss'),
      Notas: String(p.Notas || ''),
      DesgloseSubtipologias: desgloseSubtipologias
    };
  });

  var progresoSubtipologias = [];
  presupuestosLista.forEach(function (pre) {
    var numPer = personasPorPresupuesto[pre.ID] || 0;
    (subsPorPresupuesto[pre.ID] || []).forEach(function (s) {
      var recaudadoSub = round2_(pagadoGrupoSub[s.ID] || 0);
      var objetivoSubGrupo = round2_(s.TopePorPersona * numPer);
      progresoSubtipologias.push({
        idPresupuesto: pre.ID,
        presupuestoNombre: pre.Nombre,
        idSubtipologia: s.ID,
        nombre: s.Nombre,
        prioridad: s.Prioridad,
        recaudado: recaudadoSub,
        objetivoGrupo: objetivoSubGrupo,
        faltanteGrupo: round2_(Math.max(0, objetivoSubGrupo - recaudadoSub))
      });
    });
  });

  return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Resumen de personas cargado.', {
    moneda: 'EUR',
    presupuestos: presupuestosLista,
    totalesGrupo: {
      totalPersonas: listaPersonas.length,
      objetivoTotal: round2_(objetivoTotalGrupo),
      recaudadoTotal: round2_(recaudadoTotalGrupo),
      faltanteTotal: round2_(faltanteTotalGrupo),
      excedenteTotal: round2_(excedenteTotalGrupo),
      porcentajeGlobal: objetivoTotalGrupo > 0 ? Math.round((recaudadoTotalGrupo / objetivoTotalGrupo) * 1000) / 10 : 0
    },
    progresoSubtipologias: progresoSubtipologias,
    personas: listaPersonas
  });
}
