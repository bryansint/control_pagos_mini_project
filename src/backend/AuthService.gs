/**
 * Servicio de autenticación y control de sesión temporal (máximo 1 hora en CacheService).
 */

var SESSION_CACHE_PREFIX = 'SESION_';

/**
 * Calcula el hash SHA-256 hexadecimal de salt + password.
 * @param {string} password
 * @param {string} salt
 * @returns {string}
 */
function hashPassword(password, salt) {
  var raw = String(salt || '') + String(password || '');
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw, Utilities.Charset.UTF_8);
  return digest.map(function (byteVal) {
    var v = (byteVal < 0 ? byteVal + 256 : byteVal).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

/**
 * Inicia sesión validando usuario y contraseña contra la hoja Usuarios.
 * @param {string} username
 * @param {string} password
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function loginUsuario(username, password) {
  ensureSchemaReady();
  var userClean = String(username || '').trim();
  var passClean = String(password || '');
  if (!userClean || !passClean) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'Debes indicar usuario y contraseña.', null);
  }

  var usuarios = readSheetObjects(APP_CONFIG.SHEETS.USUARIOS);
  var encontrado = null;
  for (var i = 0; i < usuarios.length; i++) {
    if (String(usuarios[i].Usuario || '').toLowerCase() === userClean.toLowerCase()) {
      encontrado = usuarios[i];
      break;
    }
  }

  if (!encontrado || !isTruthyFlag(encontrado.Activo)) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Usuario o contraseña incorrectos.', null);
  }

  var hashCalculado = hashPassword(passClean, encontrado.Salt);
  if (hashCalculado !== encontrado.PasswordHash) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Usuario o contraseña incorrectos.', null);
  }

  var token = Utilities.getUuid();
  var ttl = APP_CONFIG.SESSION_TTL_SECONDS;
  var payload = {
    usuario: encontrado.Usuario,
    rol: encontrado.Rol,
    expiraEn: new Date(Date.now() + ttl * 1000).toISOString()
  };

  CacheService.getScriptCache().put(SESSION_CACHE_PREFIX + token, JSON.stringify(payload), ttl);

  withScriptLock(function () {
    registrarAuditoria('LOGIN', 'Usuario', encontrado.Usuario, encontrado.Usuario, {
      rol: encontrado.Rol
    });
  });

  return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Sesión iniciada correctamente.', {
    token: token,
    usuario: encontrado.Usuario,
    rol: encontrado.Rol,
    ttlSeconds: ttl
  });
}

/**
 * Verifica que un token de sesión sea válido y pertenezca a un usuario con rol admin.
 * @param {string} token
 * @param {boolean=} renovar Si es true (por defecto), renueva el TTL a 1 hora.
 * @returns {{ ok: boolean, usuario: string|null, rol: string|null }}
 */
function validarSesionAdmin(token, renovar) {
  if (!token) {
    return { ok: false, usuario: null, rol: null };
  }

  var cache = CacheService.getScriptCache();
  var key = SESSION_CACHE_PREFIX + String(token);
  var raw = cache.get(key);
  if (!raw) {
    return { ok: false, usuario: null, rol: null };
  }

  try {
    var sesion = JSON.parse(raw);
    if (!sesion || sesion.rol !== APP_CONFIG.ROLES.ADMIN) {
      return { ok: false, usuario: null, rol: null };
    }

    if (renovar !== false) {
      sesion.expiraEn = new Date(Date.now() + APP_CONFIG.SESSION_TTL_SECONDS * 1000).toISOString();
      cache.put(key, JSON.stringify(sesion), APP_CONFIG.SESSION_TTL_SECONDS);
    }

    return { ok: true, usuario: sesion.usuario, rol: sesion.rol };
  } catch (e) {
    return { ok: false, usuario: null, rol: null };
  }
}

/**
 * Refresca el TTL de la sesión activa.
 * @param {string} token
 * @returns {{ ok: boolean, code: string, message: string, data: Object|null }}
 */
function refrescarSesion(token) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada.', null);
  }
  return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Sesión renovada.', {
    usuario: auth.usuario,
    rol: auth.rol,
    ttlSeconds: APP_CONFIG.SESSION_TTL_SECONDS
  });
}

/**
 * Cierra la sesión eliminando el token de CacheService.
 * @param {string} token
 * @returns {{ ok: boolean, code: string, message: string, data: null }}
 */
function cerrarSesion(token) {
  if (token) {
    CacheService.getScriptCache().remove(SESSION_CACHE_PREFIX + String(token));
  }
  return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Sesión cerrada.', null);
}

/**
 * Cambia la contraseña del usuario autenticado.
 * @param {string} token
 * @param {string} passwordActual
 * @param {string} passwordNueva
 * @returns {{ ok: boolean, code: string, message: string, data: null }}
 */
function cambiarPassword(token, passwordActual, passwordNueva) {
  var auth = validarSesionAdmin(token, true);
  if (!auth.ok) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'Sesión caducada o no autorizada.', null);
  }

  if (!passwordActual || !passwordNueva || String(passwordNueva).length < 4) {
    return buildResponse(false, APP_CONFIG.RESPONSE_CODES.VALIDATION_ERROR, 'La nueva contraseña debe tener al menos 4 caracteres.', null);
  }

  return withScriptLock(function () {
    var usuarios = readSheetObjects(APP_CONFIG.SHEETS.USUARIOS);
    var actual = null;
    for (var i = 0; i < usuarios.length; i++) {
      if (usuarios[i].Usuario === auth.usuario) {
        actual = usuarios[i];
        break;
      }
    }

    if (!actual || hashPassword(passwordActual, actual.Salt) !== actual.PasswordHash) {
      return buildResponse(false, APP_CONFIG.RESPONSE_CODES.UNAUTHORIZED, 'La contraseña actual no es correcta.', null);
    }

    var nuevoSalt = Utilities.getUuid().replace(/-/g, '').substring(0, 16);
    var nuevoHash = hashPassword(passwordNueva, nuevoSalt);
    updateSheetRowById(APP_CONFIG.SHEETS.USUARIOS, 'Usuario', auth.usuario, {
      Salt: nuevoSalt,
      PasswordHash: nuevoHash
    });

    registrarAuditoria('UPDATE', 'Usuario', auth.usuario, auth.usuario, {
      evento: 'Cambio de contraseña'
    });

    return buildResponse(true, APP_CONFIG.RESPONSE_CODES.OK, 'Contraseña actualizada correctamente.', null);
  });
}
