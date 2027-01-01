// Lo justo de Firebase para el robot: entrar con una cuenta común (valen las mismas reglas
// que en el programa) y leer o cambiar documentos. Solo deja tocar colecciones "qr_".
import { firebaseConfig } from '../js/firebase-config.js';

const LOCAL = process.env.CARGASQR_EMULADOR === '1'; // solo para las pruebas
const CUENTAS = (LOCAL ? 'http://127.0.0.1:9099/' : 'https://') + 'identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + firebaseConfig.apiKey;
const RENOVAR = (LOCAL ? 'http://127.0.0.1:9099/' : 'https://') + 'securetoken.googleapis.com/v1/token?key=' + firebaseConfig.apiKey;
const RAIZ = 'projects/' + firebaseConfig.projectId + '/databases/(default)/documents';
const DATOS = (LOCAL ? 'http://127.0.0.1:8089' : 'https://firestore.googleapis.com') + '/v1/';

async function pedir(url, cuerpo, cabeceras = {}) {
  const r = await fetch(url, {
    method: cuerpo ? 'POST' : 'GET', signal: AbortSignal.timeout(30000),
    headers: { ...(cuerpo ? { 'Content-Type': 'application/json' } : {}), ...cabeceras }, body: cuerpo && JSON.stringify(cuerpo)
  });
  const d = await r.json().catch(() => ({}));
  if (r.ok) return d;
  const er = (Array.isArray(d) ? d[0] : d).error || {};
  const motivo = er.status === 'PERMISSION_DENIED' ? 'esa cuenta no tiene permiso en las reglas'
    : /TOKEN|USER_/.test(er.message) ? 'la sesión se venció, abrí de nuevo "Instalar robot"' : er.message || r.status;
  throw Object.assign(new Error('Firebase: ' + motivo), { estado: r.status, codigo: er.status || er.message });
}

const aValor = (v) => (v == null ? { nullValue: null } : typeof v === 'boolean' ? { booleanValue: v }
  : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
    : typeof v === 'string' ? { stringValue: v }
      : Array.isArray(v) ? { arrayValue: { values: v.map(aValor) } } : { mapValue: { fields: aCampos(v) } });
const aCampos = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, aValor(v)]));
function deValor(v) {
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('mapValue' in v) return deCampos(v.mapValue.fields || {});
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(deValor);
  if ('nullValue' in v) return null;
  return Object.values(v)[0];
}
const deCampos = (f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, deValor(v)]));
const deDoc = (d) => ({ id: d.name.split('/').pop(), version: d.updateTime, ...deCampos(d.fields || {}) });

// { items: { c4: { fact: 3 } } } → ["items.c4.fact"]: se cambia solo eso, sin tocar lo de al lado
const rutas = (o, antes = '') => Object.entries(o).flatMap(([k, v]) => {
  const r = antes + (/^[A-Za-z_]\w*$/.test(k) ? k : '`' + k.replace(/([\\`])/g, '\\$1') + '`');
  return v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length ? rutas(v, r + '.') : [r];
});

const soloQr = (col) => { if (!/^qr_[a-z]+$/.test(col)) throw new Error('El robot solo usa colecciones qr_'); return col; };

export async function entrarFirebase(email, clave) {
  try {
    return (await pedir(CUENTAS, { email, password: clave, returnSecureToken: true })).refreshToken;
  } catch (e) {
    throw /INVALID|EMAIL|PASSWORD/.test(e.message) ? new Error('el email o la clave no son correctos') : e;
  }
}

export class Base {
  constructor(permiso) { this.permiso = permiso; this.token = null; this.vence = 0; }

  async cabeceras() {
    if (Date.now() > this.vence - 120000) {
      const r = await pedir(RENOVAR, { grant_type: 'refresh_token', refresh_token: this.permiso });
      this.token = r.id_token;
      this.vence = Date.now() + Number(r.expires_in) * 1000;
    }
    return { Authorization: 'Bearer ' + this.token };
  }

  async leer(col, id) {
    try { return deDoc(await pedir(DATOS + RAIZ + '/' + soloQr(col) + '/' + encodeURIComponent(id), null, await this.cabeceras())); }
    catch (e) { if (e.estado === 404) return null; throw e; }
  }

  // Documentos donde `campo` es alguno de `valores`
  async buscar(col, campo, valores, limite = 10) {
    const r = await pedir(DATOS + RAIZ + ':runQuery', { structuredQuery: {
      from: [{ collectionId: soloQr(col) }], limit: limite,
      where: { fieldFilter: { field: { fieldPath: campo }, op: 'IN', value: aValor(valores) } }
    } }, await this.cabeceras());
    return r.filter((x) => x.document).map((x) => deDoc(x.document));
  }

  // Cambia solo los campos que vienen. `version`: la del documento que se leyó; si mientras
  // tanto cambió (o lo borraron) no guarda nada y devuelve false.
  async cambiar(col, id, cambios, { version, quien = 'robot' } = {}) {
    const name = RAIZ + '/' + soloQr(col) + '/' + id;
    const todo = { ...cambios, actualizadoPor: quien };
    try {
      await pedir(DATOS + RAIZ + ':commit', { writes: [{
        update: { name, fields: aCampos(todo) }, updateMask: { fieldPaths: rutas(todo) },
        updateTransforms: [{ fieldPath: 'actualizado', setToServerValue: 'REQUEST_TIME' }],
        ...(version ? { currentDocument: { updateTime: version } } : {})
      }] }, await this.cabeceras());
      return true;
    } catch (e) {
      if (version && ['FAILED_PRECONDITION', 'NOT_FOUND', 'ABORTED'].includes(e.codigo)) return false;
      throw e;
    }
  }
}
