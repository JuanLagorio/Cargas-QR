// ── Guardado de los stickers ───────────────────────────────────────────────
// Misma interfaz en los dos modos (ver store.js):
//   getLotes · guardarLotes · crear · getImpresiones · getCodigos · anular · anotarReimpresion
import {
  COLECCION_CODIGOS, COLECCION_MOVIMIENTOS, COLECCION_IMPRESIONES, COLECCION_LOTES, COLECCION_CONTADORES
} from './firebase-config.js';
import {
  armarImpresion, movimiento, sePuedeAnular, formatoCodigo, ErrorSticker,
  PREFIJO_REAL, PREFIJO_PRUEBA, PRUEBA_YA_IMPRESOS
} from './codigos.js';

const porCodigo = (a, b) => (a.codigo.length - b.codigo.length) || (a.codigo < b.codigo ? -1 : 1);
const ahoraISO = () => new Date().toISOString();

// Crear y anular se hacen contra el servidor. Sin señal, avisa enseguida en vez de
// quedarse esperando.
function exigirInternet() {
  if (!navigator.onLine) throw new ErrorSticker('unavailable', 'Sin internet');
}

// ── Modo prueba (solo este navegador) ──────────────────────────────────────
export class StickersLocal {
  constructor(store) {
    this.store = store;
    this.prefijo = PREFIJO_PRUEBA;
  }

  get d() {
    const datos = this.store.datos;
    if (!datos.stickers) datos.stickers = { ultimoCodigo: PRUEBA_YA_IMPRESOS, lotes: {}, impresiones: {}, codigos: {}, movimientos: {} };
    return datos.stickers;
  }

  async getLotes() { return structuredClone(this.d.lotes); }

  async guardarLotes(cambios) {
    Object.entries(cambios).forEach(([id, c]) => { this.d.lotes[id] = { ...(this.d.lotes[id] || {}), ...c }; });
    this.store.persistir();
  }

  async crear(pedido) {
    const d = this.d;
    if (d.impresiones[pedido.id]) return structuredClone(d.impresiones[pedido.id]);
    const a = armarImpresion({
      pedido, ultimoCodigo: d.ultimoCodigo, lote: d.lotes[pedido.producto.id],
      prefijo: this.prefijo, usuario: this.store.usuario, ahora: ahoraISO()
    });
    d.ultimoCodigo = a.ultimoCodigo;
    d.lotes[pedido.producto.id] = { ...(d.lotes[pedido.producto.id] || {}), ...a.lote };
    d.impresiones[a.impresion.id] = a.impresion;
    a.codigos.forEach((c) => { d.codigos[c.codigo] = c; });
    a.movimientos.forEach((m) => { d.movimientos[m.id] = m; });
    this.store.persistir();
    return structuredClone(a.impresion);
  }

  async getImpresiones(limite = 50) {
    return Object.values(this.d.impresiones).sort((a, b) => (a.cuando < b.cuando ? 1 : -1)).slice(0, limite).map((x) => ({ ...x }));
  }

  async getCodigos({ impresionId, lote, codigo }) {
    return Object.values(this.d.codigos)
      .filter((c) => (codigo ? c.codigo === codigo : lote ? c.lote === lote : c.impresionId === impresionId))
      .sort(porCodigo).map((x) => ({ ...x }));
  }

  async anular(codigos) {
    const ahora = ahoraISO();
    const listo = codigos.map((k) => this.d.codigos[k]).filter((c) => c && sePuedeAnular(c));
    listo.forEach((c) => {
      c.estado = 'ANULADO'; c.cuando = ahora;
      const m = movimiento(c, 'anulacion', this.store.usuario, ahora);
      this.d.movimientos[m.id] = m;
    });
    this.store.persistir();
    return listo.map((c) => c.codigo);
  }

  async anotarReimpresion(codigos) {
    const ahora = ahoraISO();
    codigos.forEach((c) => {
      const m = movimiento(c, 'reimpresion', this.store.usuario, ahora);
      this.d.movimientos[m.id] = m;
    });
    this.store.persistir();
  }
}

// ── Firebase ───────────────────────────────────────────────────────────────
export class StickersFirebase {
  constructor(db, fb, usuario) {
    this.db = db;
    this.fb = fb;
    this.usuario = usuario;
    this.prefijo = PREFIJO_REAL;
  }

  marca() { return this.fb.firestore.FieldValue.serverTimestamp(); }

  async getLotes() {
    const snap = await this.db.collection(COLECCION_LOTES).get();
    return Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
  }

  async guardarLotes(cambios) {
    const lote = this.db.batch();
    Object.entries(cambios).forEach(([id, c]) => {
      lote.set(this.db.collection(COLECCION_LOTES).doc(id), { ...c, guardado: this.marca(), usuario: this.usuario }, { merge: true });
    });
    await lote.commit();
  }

  // Reserva los números y guarda todo junto. Firebase repite la operación si otro
  // equipo tocó el contador en el medio, así que dos impresiones nunca comparten
  // código. Necesita internet.
  async crear(pedido) {
    exigirInternet();
    const refImpresion = this.db.collection(COLECCION_IMPRESIONES).doc(pedido.id);
    const refContador = this.db.collection(COLECCION_CONTADORES).doc('codigos');
    const refLote = this.db.collection(COLECCION_LOTES).doc(pedido.producto.id);
    const codigosCol = this.db.collection(COLECCION_CODIGOS);
    const movimientosCol = this.db.collection(COLECCION_MOVIMIENTOS);
    return this.db.runTransaction(async (tx) => {
      // Si se cortó la señal justo después de guardar y se vuelve a tocar el botón,
      // devuelve la que ya se hizo en vez de crear otra.
      const previa = await tx.get(refImpresion);
      if (previa.exists) return { ...previa.data(), id: pedido.id };
      const contador = await tx.get(refContador);
      const lote = await tx.get(refLote);
      const ultimoCodigo = contador.exists ? contador.data().ultimo : 0;
      const a = armarImpresion({
        pedido, ultimoCodigo, lote: lote.exists ? lote.data() : null,
        prefijo: this.prefijo, usuario: this.usuario, ahora: ahoraISO()
      });
      // Red de seguridad por si alguien borró o cambió el contador a mano.
      const siguiente = await tx.get(codigosCol.doc(formatoCodigo(this.prefijo, ultimoCodigo + 1)));
      const final = await tx.get(codigosCol.doc(formatoCodigo(this.prefijo, a.ultimoCodigo)));
      if (siguiente.exists || final.exists) {
        throw new ErrorSticker('contador', 'El contador de códigos está mal: esos números ya se usaron. No se creó ningún sticker.');
      }
      const guardado = this.marca();
      tx.set(refContador, { ultimo: a.ultimoCodigo, guardado });
      tx.set(refLote, { ...a.lote, guardado, usuario: this.usuario }, { merge: true });
      tx.set(refImpresion, { ...a.impresion, guardado });
      a.codigos.forEach((c) => tx.set(codigosCol.doc(c.codigo), { ...c, guardado }));
      a.movimientos.forEach((m) => tx.set(movimientosCol.doc(m.id), { ...m, guardado }));
      return a.impresion;
    });
  }

  async getImpresiones(limite = 50) {
    const snap = await this.db.collection(COLECCION_IMPRESIONES).orderBy('cuando', 'desc').limit(limite).get();
    return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  }

  async getCodigos({ impresionId, lote, codigo }) {
    const col = this.db.collection(COLECCION_CODIGOS);
    if (codigo) {
      const snap = await col.doc(codigo).get();
      return snap.exists ? [snap.data()] : [];
    }
    const snap = await (lote ? col.where('lote', '==', lote) : col.where('impresionId', '==', impresionId)).get();
    return snap.docs.map((d) => d.data()).sort(porCodigo);
  }

  // Mira cómo está cada uno en el servidor antes de anularlo: capaz que recién salió
  // en un camión. Devuelve los que anuló. De a 200 por el límite de Firebase.
  async anular(codigos) {
    exigirInternet();
    const hechos = [];
    for (let i = 0; i < codigos.length; i += 200) {
      const refs = codigos.slice(i, i + 200).map((k) => this.db.collection(COLECCION_CODIGOS).doc(k));
      hechos.push(...await this.db.runTransaction(async (tx) => {
        const listo = (await Promise.all(refs.map((r) => tx.get(r)))).filter((s) => s.exists && sePuedeAnular(s.data()));
        const ahora = ahoraISO();
        const guardado = this.marca();
        listo.forEach((s) => {
          const m = movimiento(s.data(), 'anulacion', this.usuario, ahora);
          tx.update(s.ref, { estado: 'ANULADO', cuando: ahora, guardado });
          tx.set(this.db.collection(COLECCION_MOVIMIENTOS).doc(m.id), { ...m, guardado });
        });
        return listo.map((s) => s.id);
      }));
    }
    return hechos;
  }

  async anotarReimpresion(codigos) {
    const ahora = ahoraISO();
    for (let i = 0; i < codigos.length; i += 400) {
      const lote = this.db.batch();
      codigos.slice(i, i + 400).forEach((c) => {
        const m = movimiento(c, 'reimpresion', this.usuario, ahora);
        lote.set(this.db.collection(COLECCION_MOVIMIENTOS).doc(m.id), { ...m, guardado: this.marca() });
      });
      await lote.commit();
    }
  }
}
