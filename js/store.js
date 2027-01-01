// ── Datos ──────────────────────────────────────────────────────────────────
// Dos formas de guardar, con la misma interfaz:
//  • FirebaseStore: datos compartidos entre la tablet, el celular y la PC.
//    Funciona sin internet (guarda en el equipo y sube cuando vuelve la señal).
//  • LocalStore: "modo prueba", datos solo en este navegador.

import { configInicial, codigoActual } from './catalogo.js';
import { firebaseConfig, NOMBRE_APP, COLECCION_CONFIG, COLECCION_JORNADAS, COLECCION_ROBOT } from './firebase-config.js';
import { StickersLocal, StickersFirebase } from './store-stickers.js';
import { conPaquetes } from './bolsas.js';

function esObjeto(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

export function fusionar(destino, cambios) {
  const out = esObjeto(destino) ? { ...destino } : {};
  Object.entries(cambios || {}).forEach(([k, v]) => {
    out[k] = esObjeto(v) ? fusionar(out[k], v) : v;
  });
  return out;
}

const esPlano = (v) => esObjeto(v) && Object.getPrototypeOf(v) === Object.prototype;

// Saca los objetos vacíos de unos cambios. IMPORTANTE para Firebase: en un
// set con merge, un objeto vacío NO se ignora, REEMPLAZA el campo entero.
// Ej.: { items: {} } borra todos los productos de la planilla.
export function sinVacios(cambios) {
  const out = {};
  Object.entries(cambios || {}).forEach(([k, v]) => {
    if (esPlano(v)) {
      const dentro = sinVacios(v);
      if (Object.keys(dentro).length) out[k] = dentro;
    } else if (v !== undefined) {
      out[k] = v;
    }
  });
  return out;
}

// Completa la configuración guardada con lo que pueda faltar.
export function completarConfig(cfg) {
  const base = configInicial();
  if (!cfg) return base;
  // El primer catálogo (sacado de la web, sin códigos) se reemplaza por el de la grilla.
  const conCodigos = Array.isArray(cfg.productos) && cfg.productos.some((p) => p.codigo);
  // Si un producto no tiene foto y el catálogo ahora sí la tiene, se usa esa
  // (salvo que en Ajustes se la hayan quitado a propósito).
  const fotoBase = Object.fromEntries(base.productos.map((p) => [p.id, p.foto]));
  const productos = conCodigos
    ? cfg.productos.map((p) => (!p.foto && !p.sinFoto && fotoBase[p.id] ? { ...p, foto: fotoBase[p.id] } : p))
      .map((p) => (codigoActual(p.codigo) !== p.codigo ? { ...p, codigo: codigoActual(p.codigo) } : p))
    : base.productos;
  return {
    productos,
    repartos: Array.isArray(cfg.repartos) && cfg.repartos.length ? cfg.repartos : base.repartos,
    prediccion: { ...base.prediccion, ...(cfg.prediccion || {}) },
    etiqueta: { ...base.etiqueta, ...(cfg.etiqueta || {}) },
    // cuándo se trajeron los datos del programa actual (ver js/viejo.js)
    ...(cfg.traido ? { traido: cfg.traido } : {})
  };
}

// ── Modo prueba (solo este navegador) ──────────────────────────────────────
const CLAVE = 'donasol_qr_prueba_v1'; // distinta a la del programa actual (mismo dominio)

export class LocalStore {
  constructor() {
    this.modo = 'prueba';
    this.usuario = 'prueba';
    this.oyentes = new Map();
    this.datos = { config: null, jornadas: {} };
    this.stickers = new StickersLocal(this);
  }

  async init() {
    try {
      const raw = localStorage.getItem(CLAVE);
      if (raw) this.datos = JSON.parse(raw);
    } catch (e) { /* sin almacenamiento: queda en memoria */ }
    if (!this.datos.jornadas) this.datos.jornadas = {};
    window.addEventListener('storage', (e) => {
      if (e.key !== CLAVE) return;
      try { this.datos = JSON.parse(e.newValue) || this.datos; } catch (err) { return; }
      this.oyentes.forEach((cbs, id) => cbs.forEach((cb) => cb(conPaquetes(this.datos.jornadas[id] || null))));
    });
  }

  persistir() {
    try { localStorage.setItem(CLAVE, JSON.stringify(this.datos)); } catch (e) { /* lleno o bloqueado */ }
  }

  vacio() {
    return Object.keys(this.datos.jornadas).length === 0;
  }

  async getConfig() {
    this.datos.config = completarConfig(this.datos.config);
    return this.datos.config;
  }

  async saveConfig(cfg) {
    this.datos.config = cfg;
    this.persistir();
  }

  async getJornadas(desde, hasta) {
    return Object.values(this.datos.jornadas)
      .filter((j) => j.fecha >= desde && j.fecha <= hasta)
      .map((j) => conPaquetes(structuredClone(j)));
  }

  async getJornada(id) {
    const j = this.datos.jornadas[id];
    return j ? conPaquetes(structuredClone(j)) : null;
  }

  async patchJornada(id, cambios) {
    const prev = this.datos.jornadas[id] || { id };
    const j = fusionar(prev, cambios);
    j.id = id;
    j.actualizado = Date.now();
    j.actualizadoPor = this.usuario;
    this.datos.jornadas[id] = j;
    this.persistir();
    (this.oyentes.get(id) || []).forEach((cb) => cb(conPaquetes(structuredClone(j))));
  }

  async reemplazarJornada(id, j) {
    this.datos.jornadas[id] = { ...j, id, actualizado: Date.now(), actualizadoPor: this.usuario };
    this.persistir();
  }

  async borrarJornada(id) {
    delete this.datos.jornadas[id];
    this.persistir();
  }

  // Guarda muchas jornadas juntas (importar historial). Reemplaza las que ya existan.
  async importarJornadas(lista) {
    lista.forEach((j) => {
      this.datos.jornadas[j.id] = { ...j, actualizado: Date.now(), actualizadoPor: this.usuario };
    });
    this.persistir();
  }

  escucharJornada(id, cb) {
    if (!this.oyentes.has(id)) this.oyentes.set(id, new Set());
    this.oyentes.get(id).add(cb);
    return () => this.oyentes.get(id).delete(cb);
  }

  escucharRobot() { return () => {}; } // en modo prueba no hay robot

  async borrarTodo() {
    this.datos = { config: null, jornadas: {} };
    this.persistir();
  }
}

// ── Firebase ───────────────────────────────────────────────────────────────
export class FirebaseStore {
  constructor() {
    this.modo = 'firebase';
    this.usuario = '';
    this.sinAsentar = new Map(); // planilla → cambios de este equipo que todavía no están en su copia
    this.oyentes = new Map();
  }

  static iniciarApp() {
    const fb = window.firebase;
    if (!fb) throw new Error('No se pudo cargar Firebase (¿sin internet la primera vez?)');
    let app = fb.apps.find((a) => a.name === NOMBRE_APP);
    if (!app) {
      app = fb.initializeApp(firebaseConfig, NOMBRE_APP);
      // Guarda en el equipo: si se corta internet se sigue trabajando.
      app.firestore().enablePersistence({ synchronizeTabs: true }).catch((e) => { console.warn(e); FirebaseStore.sinCopia = true; });
    }
    return app;
  }

  async init(user) {
    this.db = FirebaseStore.iniciarApp().firestore();
    this.sinCopia = FirebaseStore.sinCopia === true; // este navegador no puede guardar sin señal
    this.fb = window.firebase; // para las marcas de tiempo (FieldValue)
    this.usuario = (user && (user.email || user.uid)) || '';
    this.stickers = new StickersFirebase(this.db, this.fb, this.usuario);
  }

  col() {
    return this.db.collection(COLECCION_JORNADAS);
  }

  async getConfig() {
    const ref = this.db.collection(COLECCION_CONFIG).doc('general');
    const snap = await ref.get();
    if (!snap.exists) {
      const cfg = configInicial();
      await ref.set(cfg);
      return cfg;
    }
    return completarConfig(snap.data());
  }

  async saveConfig(cfg) {
    await this.db.collection(COLECCION_CONFIG).doc('general').set(cfg);
  }

  async getJornadas(desde, hasta) {
    const snap = await this.col().where('fecha', '>=', desde).where('fecha', '<=', hasta).get();
    return snap.docs.map((d) => conPaquetes({ ...d.data(), id: d.id }));
  }

  async getJornada(id) {
    const snap = await this.col().doc(id).get();
    return snap.exists ? conPaquetes({ ...snap.data(), id }) : null;
  }

  async patchJornada(id, cambios) {
    const ts = this.fb.firestore.FieldValue.serverTimestamp();
    // set + merge solo pisa los campos que vienen en "cambios"… salvo los objetos
    // vacíos, que pisan todo el campo: por eso se sacan antes (ver sinVacios).
    const limpio = sinVacios(cambios);
    if (!Object.keys(limpio).length) return;
    const guardado = this.col().doc(id).set({ ...limpio, actualizado: ts, actualizadoPor: this.usuario }, { merge: true });
    this.asentar(id);
    await guardado;
  }

  // Tocando rápido, el aviso de un cambio puede llegar cuando ya se hicieron otros dos: con
  // números viejos que pisarían los de la pantalla. Mientras quede algo sin asentar en la copia
  // del equipo esos avisos se saltean, y al final se avisa con lo que quedó. (La copia se lee en
  // el mismo orden en que se guardó: esta lectura termina recién después del cambio.)
  asentar(id) {
    this.sinAsentar.set(id, (this.sinAsentar.get(id) || 0) + 1);
    const listo = (snap) => {
      const faltan = this.sinAsentar.get(id) - 1;
      if (faltan) { this.sinAsentar.set(id, faltan); return; }
      this.sinAsentar.delete(id);
      (this.oyentes.get(id) || []).forEach((o) => {
        if (!o.salteado) return;
        const ver = snap || o.salteado;
        o.salteado = null;
        o.avisar(ver);
      });
    };
    this.col().doc(id).get({ source: 'cache' }).then(listo, () => listo(null));
  }

  async reemplazarJornada(id, j) {
    const ts = this.fb.firestore.FieldValue.serverTimestamp();
    const datos = { ...j, actualizado: ts, actualizadoPor: this.usuario };
    delete datos.id;
    await this.col().doc(id).set(datos);
  }

  async borrarJornada(id) {
    await this.col().doc(id).delete();
  }

  // Guarda muchas jornadas juntas (importar historial), de a 400 por tanda.
  async importarJornadas(lista) {
    const ts = this.fb.firestore.FieldValue.serverTimestamp();
    for (let i = 0; i < lista.length; i += 400) {
      const lote = this.db.batch();
      lista.slice(i, i + 400).forEach((j) => {
        const datos = { ...j, actualizado: ts, actualizadoPor: this.usuario };
        delete datos.id;
        lote.set(this.col().doc(j.id), datos);
      });
      await lote.commit();
    }
  }

  // cb(fecha y hora en que se vio andando al robot de Mobility · null = nunca)
  escucharRobot(cb) {
    return this.db.collection(COLECCION_ROBOT).doc('estado').onSnapshot(
      (snap) => { if (snap.exists || !snap.metadata.fromCache) cb(snap.exists ? snap.data().visto || null : null); },
      () => {}
    );
  }

  escucharJornada(id, cb) {
    const o = { salteado: null, avisar: (snap) => cb(snap.exists ? conPaquetes({ ...snap.data(), id }) : null) };
    if (!this.oyentes.has(id)) this.oyentes.set(id, new Set());
    this.oyentes.get(id).add(o);
    const dejar = this.col().doc(id).onSnapshot((snap) => { if (this.sinAsentar.has(id)) o.salteado = snap; else o.avisar(snap); }, () => {});
    return () => { dejar(); this.oyentes.get(id).delete(o); };
  }
}
