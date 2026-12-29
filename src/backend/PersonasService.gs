/**
 * Servicio de gestión de participantes (tope General/Manual) y cálculo de saldos.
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
 * Crea o actualiza una persona participante.
 * @param {string} token
 * @param {{ ID?: string, Nombre: string, Contacto?: string, TipoTope?: string, ObjetivoManual?: number, Notas?: string }} personaData
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function guardarPersona(token, personaData) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var input = personaData || {};
  var nombre = String(input.Nombre || '').trim();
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
    var id = String(input.ID || '').trim();
    var ahora = formatDateMadrid(new Date(), 'yyyy-MM-dd HH:mm:ss');

    if (!id) {
      var nueva = {
        ID: 'PER_' + Utilities.getUuid().slice(0, 8),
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
      // Borrar de abajo hacia arriba para no desplazar índices de fila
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
 * Lista todas las personas con su resumen económico, desglose por subtipología y totales globales.
 * @param {string} token
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function listarPersonasResumen(token) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  var configRows = readSheetObjects(APP_CONFIG.SHEETS.CONFIG);
  var configMap = {};
  configRows.forEach(function (r) {
    configMap[String(r.Clave || '').trim()] = r.Valor;
  });
  var objetivoGlobal = Number(configMap.OBJETIVO_MINIMO_GLOBAL || 0);
  var moneda = String(configMap.MONEDA || 'EUR');

  var subtipologias = readSheetObjects(APP_CONFIG.SHEETS.SUBTIPOLOGIAS)
    .filter(function (s) {
      return s.Activa === true || String(s.Activa).toUpperCase() === 'TRUE';
    })
    .map(function (s) {
      return {
        ID: String(s.ID),
        Nombre: String(s.Nombre),
        TopePorPersona: round2_(s.TopePorPersona),
        Prioridad: Number(s.Prioridad || 999)
      };
    })
    .sort(function (a, b) {
      return a.Prioridad - b.Prioridad;
    });

  var personas = readSheetObjects(APP_CONFIG.SHEETS.PERSONAS);
  var pagos = readSheetObjects(APP_CONFIG.SHEETS.PAGOS);

  // Agrupar pagos por persona y por subtipología en un solo pase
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

  var listaPersonas = personas.map(function (p) {
    var pid = String(p.ID);
    var tipoTope = String(p.TipoTope || 'GENERAL').toUpperCase();
    var objetivoAplicado = tipoTope === 'MANUAL' ? round2_(p.ObjetivoManual) : round2_(objetivoGlobal);
    var totalPagado = round2_(pagadoPorPersona[pid] || 0);
    var faltante = round2_(Math.max(0, objetivoAplicado - totalPagado));
    var excedente = round2_(Math.max(0, totalPagado - objetivoAplicado));
    var porcentaje = objetivoAplicado > 0 ? Math.round((totalPagado / objetivoAplicado) * 1000) / 10 : 0;

    objetivoTotalGrupo += objetivoAplicado;
    recaudadoTotalGrupo += totalPagado;

    var desgloseSubtipologias = subtipologias.map(function (s) {
      var pagadoSub = round2_((pagadoPorPersonaSub[pid] && pagadoPorPersonaSub[pid][s.ID]) || 0);
      return {
        idSubtipologia: s.ID,
        nombre: s.Nombre,
        prioridad: s.Prioridad,
        tope: s.TopePorPersona,
        pagado: pagadoSub,
        faltante: round2_(Math.max(0, s.TopePorPersona - pagadoSub))
      };
    });

    return {
      ID: pid,
      Nombre: String(p.Nombre || ''),
      Contacto: String(p.Contacto || ''),
      TipoTope: tipoTope,
      ObjetivoManual: round2_(p.ObjetivoManual || 0),
      ObjetivoAplicado: objetivoAplicado,
      TotalPagado: totalPagado,
      Faltante: faltante,
      Excedente: excedente,
      Porcentaje: porcentaje,
      FechaAlta: String(p.FechaAlta || ''),
      Notas: String(p.Notas || ''),
      DesgloseSubtipologias: desgloseSubtipologias
    };
  });

  var numPersonas = listaPersonas.length;
  var progresoSubtipologias = subtipologias.map(function (s) {
    var recaudadoSub = round2_(pagadoGrupoSub[s.ID] || 0);
    var objetivoSubGrupo = round2_(s.TopePorPersona * numPersonas);
    return {
      idSubtipologia: s.ID,
      nombre: s.Nombre,
      prioridad: s.Prioridad,
      recaudado: recaudadoSub,
      objetivoGrupo: objetivoSubGrupo,
      faltanteGrupo: round2_(Math.max(0, objetivoSubGrupo - recaudadoSub))
    };
  });

  return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Resumen de personas cargado.', {
    moneda: moneda,
    objetivoMinimoGlobal: round2_(objetivoGlobal),
    totalesGrupo: {
      totalPersonas: numPersonas,
      objetivoTotal: round2_(objetivoTotalGrupo),
      recaudadoTotal: round2_(recaudadoTotalGrupo),
      faltanteTotal: round2_(Math.max(0, objetivoTotalGrupo - recaudadoTotalGrupo)),
      porcentajeGlobal: objetivoTotalGrupo > 0 ? Math.round((recaudadoTotalGrupo / objetivoTotalGrupo) * 1000) / 10 : 0
    },
    progresoSubtipologias: progresoSubtipologias,
    personas: listaPersonas
  });
}
