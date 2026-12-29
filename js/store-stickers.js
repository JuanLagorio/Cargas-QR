// ── Guardado de los stickers ───────────────────────────────────────────────
// Misma interfaz en los dos modos (ver store.js):
//   getLotes · guardarLotes · crear · getImpresiones · getCodigos · anular · anotarReimpresion
// Al cargar los camiones (todo esto anda sin señal: queda en el equipo y se envía después):
//   abrirCodigos · escucharCarga · getMovimientos · cargar · sacar · resolverPorConfirmar
import {
  COLECCION_CODIGOS, COLECCION_MOVIMIENTOS, COLECCION_IMPRESIONES, COLECCION_LOTES, COLECCION_CONTADORES, COLECCION_JORNADAS
} from './firebase-config.js';
import {
  armarImpresion, movimiento, movimientoCarga, sePuedeAnular, formatoCodigo, ErrorSticker,
  LETRAS_PRUEBA, PRUEBA_YA_IMPRESOS
} from './codigos.js';
import { ocupa, enOtraCarga, cargaAbierta } from './carga.js';

const porCodigo = (a, b) => (a.codigo.length - b.codigo.length) || (a.codigo < b.codigo ? -1 : 1);
const ahoraISO = () => new Date().toISOString();

// Crear y anular se hacen contra el servidor. Sin señal, avisa enseguida en vez de
// quedarse esperando.
function exigirInternet() {
  if (!navigator.onLine) throw new ErrorSticker('unavailable', 'Sin internet');
}

// Los stickers PR000001 a PR000035 que ya están en papel, con productos de ejemplo.
const EJEMPLO = [['c4', '4', 'Hipoclorito 10L'], ['c3', '3', 'Lavandina 10L'], ['c46', '46', 'Limpiador Multiuso 5L'],
  ['c20', '20', 'Ideal 5L'], ['c21', '21', 'Desodorante 10L']];
function sembrarPrueba(d, usuario) {
  const porProducto = PRUEBA_YA_IMPRESOS / EJEMPLO.length;
  EJEMPLO.forEach(([id, codigo, nombre], i) => {
    const a = armarImpresion({
      pedido: { id: 'ejemplo' + i, producto: { id, codigo }, nombre, letra: 'EJ', numero: i + 1, elaboracion: '2026-12-01', cantidad: porProducto },
      ultimoCodigo: i * porProducto, lote: null, prueba: true, letras: LETRAS_PRUEBA, usuario, ahora: '2026-12-01T12:00:0' + i + '.000Z'
    });
    d.impresiones[a.impresion.id] = a.impresion;
    a.codigos.forEach((c) => { d.codigos[c.codigo] = c; });
    a.movimientos.forEach((m) => { d.movimientos[m.id] = m; });
  });
}

// ── Modo prueba (solo este navegador) ──────────────────────────────────────
export class StickersLocal {
  constructor(store) {
    this.store = store;
    this.prueba = true;
    this.oyentes = new Set();
  }

  get d() {
    const datos = this.store.datos;
    if (!datos.stickers) datos.stickers = { contadores: {}, lotes: {}, impresiones: {}, codigos: {}, movimientos: {} };
    if (!datos.stickers.contadores) datos.stickers.contadores = {}; // guardado con una versión anterior
    if (!datos.stickers.codigos.PR000001) sembrarPrueba(datos.stickers, this.store.usuario);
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
      pedido, ultimoCodigo: d.contadores[pedido.letra], lote: d.lotes[pedido.producto.id],
      prueba: true, usuario: this.store.usuario, ahora: ahoraISO()
    });
    d.contadores[pedido.letra] = a.ultimoCodigo;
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

  async abrirCodigos() {
    const mirar = (codigo) => (this.d.codigos[codigo] ? { ...this.d.codigos[codigo] } : null);
    return {
      enMemoria: mirar,
      buscar: async (codigo) => ({ c: mirar(codigo), seguro: true }),
      conNumero: (n) => Object.values(this.d.codigos).filter((c) => c.estado !== 'ANULADO' && Number(c.codigo.slice(2)) === n).map((c) => c.codigo),
      conSticker: () => new Set(Object.values(this.d.codigos).filter((c) => c.estado === 'EN_PLANTA' || c.estado === 'EN_CAMION').map((c) => c.productoId)),
      cerrar() {}
    };
  }

  async getMovimientos(cargaId) {
    return Object.values(this.d.movimientos).filter((m) => m.cargaId === cargaId).map((m) => ({ ...m }));
  }

  escucharCarga(cargaId, cb) {
    const avisar = async () => cb({ movs: await this.getMovimientos(cargaId), pendientes: 0 });
    this.oyentes.add(avisar);
    avisar();
    return () => this.oyentes.delete(avisar);
  }

  guardado() {
    this.store.persistir();
    this.oyentes.forEach((f) => f());
  }

  async cargar({ codigo, c, cargaId, paso, anomalia }) {
    const ahora = ahoraISO();
    const m = movimientoCarga({ codigo, c, cargaId, paso, anomalia, usuario: this.store.usuario, ahora });
    const otro = anomalia === 'otro-camion' && this.d.movimientos[codigo + '_carga_' + c.cargaId];
    if (otro) Object.assign(otro, { sacado: ahora, porConfirmar: true }); // para corregir los números de aquel
    this.d.movimientos[m.id] = m;
    if (c) this.d.codigos[codigo] = { ...this.d.codigos[codigo], estado: 'EN_CAMION', cargaId, cuando: ahora };
    this.guardado();
    return m;
  }

  async sacar(movs) {
    const ahora = ahoraISO();
    movs.filter(ocupa).forEach((m) => {
      this.d.movimientos[m.id] = { ...this.d.movimientos[m.id], sacado: ahora };
      const s = movimiento(m, 'sacado', this.store.usuario, ahora);
      this.d.movimientos[s.id] = s;
      const c = this.d.codigos[m.codigo];
      if (c && c.cargaId === m.cargaId) Object.assign(c, volverAtras(m, ahora));
    });
    this.guardado();
  }

  async resolverPorConfirmar() {
    const hechos = Object.values(this.d.movimientos).filter((m) => m.porConfirmar);
    hechos.forEach((m) => { m.porConfirmar = false; });
    if (hechos.length) this.guardado();
    return hechos.map((m) => ({ ...m }));
  }
}

// Cómo queda un código al sacarlo de un camión: como estaba antes. Si venía de otro
// camión queda en planta, porque de aquel ya se había sacado.
function volverAtras(m, ahora) {
  const vendido = m.antes && m.antes.estado === 'VENDIDO';
  return { estado: vendido ? 'VENDIDO' : 'EN_PLANTA', cargaId: vendido ? m.antes.cargaId || null : null, cuando: ahora };
}

// ── Firebase ───────────────────────────────────────────────────────────────
export class StickersFirebase {
  constructor(db, fb, usuario) {
    this.db = db;
    this.fb = fb;
    this.usuario = usuario;
    this.prueba = false;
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
    const refContador = this.db.collection(COLECCION_CONTADORES).doc(pedido.letra) /* cada par de letras lleva su cuenta */;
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
        prueba: false, usuario: this.usuario, ahora: ahoraISO()
      });
      // Red de seguridad por si alguien borró o cambió el contador a mano.
      const siguiente = await tx.get(codigosCol.doc(formatoCodigo(pedido.letra, ultimoCodigo + 1)));
      const final = await tx.get(codigosCol.doc(formatoCodigo(pedido.letra, a.ultimoCodigo)));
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
  // ── Carga de camiones ──────────────────────────────────────────────────
  // Todos los códigos "vivos" (en planta o en un camión), siempre a mano: la respuesta
  // a cada lectura es inmediata y no depende de la señal.
  async abrirCodigos() {
    const vivos = this.vivos = new Map();
    const col = this.db.collection(COLECCION_CODIGOS);
    const abiertos = { alCambiar: null }; // la pantalla de carga lo usa para enterarse
    let listo;
    const primera = new Promise((ok) => { listo = ok; });
    const cerrar = col.where('estado', 'in', ['EN_PLANTA', 'EN_CAMION']).onSnapshot((snap) => {
      snap.docChanges().forEach((x) => { x.type === 'removed' ? vivos.delete(x.doc.id) : vivos.set(x.doc.id, x.doc.data()); });
      listo();
      if (abiertos.alCambiar) abiertos.alCambiar();
    }, (e) => { console.error(e); listo(); });
    await Promise.race([primera, new Promise((ok) => setTimeout(ok, 5000))]);
    return Object.assign(abiertos, {
      cerrar,
      enMemoria: (codigo) => vivos.get(codigo) || null,
      conNumero: (n) => [...vivos.keys()].filter((k) => Number(k.slice(2)) === n),
      conSticker: () => new Set([...vivos.values()].map((c) => c.productoId)),
      // Los que no están vivos: vendidos, anulados o que no existen. Hay que preguntar.
      buscar: async (codigo) => {
        if (vivos.has(codigo)) return { c: vivos.get(codigo), seguro: true };
        const pedir = col.doc(codigo).get().then((s) => ({ c: s.exists ? s.data() : null, seguro: s.exists || !s.metadata.fromCache }));
        const tarde = new Promise((ok) => setTimeout(() => ok({ c: null, seguro: false }), navigator.onLine ? 3000 : 600));
        return Promise.race([pedir.catch(() => ({ c: null, seguro: false })), tarde]);
      }
    });
  }

  deCarga(cargaId) { return this.db.collection(COLECCION_MOVIMIENTOS).where('cargaId', '==', cargaId); }

  async getMovimientos(cargaId) {
    return (await this.deCarga(cargaId).get()).docs.map((d) => ({ ...d.data(), id: d.id }));
  }

  // cb({ movs, pendientes }): pendientes = guardados en el equipo que todavía no llegaron a
  // Firebase. Sale de la base del equipo, así que sigue bien aunque se cierre el programa.
  escucharCarga(cargaId, cb) {
    return this.deCarga(cargaId).onSnapshot({ includeMetadataChanges: true }, (snap) => cb({
      movs: snap.docs.map((d) => ({ ...d.data(), id: d.id })),
      pendientes: snap.docs.filter((d) => d.metadata.hasPendingWrites).length
    }), (e) => console.error(e));
  }

  // No espera la respuesta del servidor (sin señal no llega nunca): queda en el equipo al
  // instante. alFallar se llama solo si Firebase lo rechaza.
  enviar(lote, alFallar) { lote.commit().catch((e) => { console.error(e); if (alFallar) alFallar(e); }); }

  async cargar({ codigo, c, cargaId, paso, anomalia }, alFallar) {
    const ahora = ahoraISO();
    const guardado = this.marca();
    const m = movimientoCarga({ codigo, c, cargaId, paso, anomalia, usuario: this.usuario, ahora });
    const movs = this.db.collection(COLECCION_MOVIMIENTOS);
    const lote = this.db.batch();
    lote.set(movs.doc(m.id), { ...m, guardado });
    // Un código desconocido no se toca: si no existe, no hay que inventarlo.
    if (c) lote.update(this.db.collection(COLECCION_CODIGOS).doc(codigo), { estado: 'EN_CAMION', cargaId, cuando: ahora, guardado });
    // Del otro camión se saca, y queda marcado para corregir sus números si ya había cerrado.
    if (anomalia === 'otro-camion') {
      lote.set(movs.doc(codigo + '_carga_' + c.cargaId), { codigo, tipo: 'carga', cargaId: c.cargaId, sacado: ahora, porConfirmar: true, guardado }, { merge: true });
    }
    this.enviar(lote, alFallar);
    return m;
  }

  async sacar(movs, alFallar) {
    const ahora = ahoraISO();
    const lista = movs.filter(ocupa);
    for (let i = 0; i < lista.length; i += 150) {
      const lote = this.db.batch();
      const guardado = this.marca();
      lista.slice(i, i + 150).forEach((m) => {
        lote.update(this.db.collection(COLECCION_MOVIMIENTOS).doc(m.id), { sacado: ahora, guardado });
        const s = movimiento(m, 'sacado', this.usuario, ahora);
        lote.set(this.db.collection(COLECCION_MOVIMIENTOS).doc(s.id), { ...s, guardado });
        const yaEnOtro = this.vivos && enOtraCarga(this.vivos.get(m.codigo), m.cargaId);
        if (!m.porConfirmar && !m.rechazado && !yaEnOtro) lote.update(this.db.collection(COLECCION_CODIGOS).doc(m.codigo), { ...volverAtras(m, ahora), guardado });
      });
      this.enviar(lote, alFallar);
    }
  }

  // Lo que se leyó sin señal y no se conocía: ahora que hay internet se fija en el
  // servidor. También pasa por acá lo que se cambió de camión. Devuelve los movimientos
  // que revisó, para corregir los números de esas cargas.
  async resolverPorConfirmar() {
    const hechos = [];
    const movs = this.db.collection(COLECCION_MOVIMIENTOS);
    // primero tiene que llegar a Firebase lo que se leyó
    await Promise.race([this.db.waitForPendingWrites(), new Promise((ok, mal) => setTimeout(() => mal(new Error('todavía se está enviando')), 15000))]);
    const snap = await movs.where('porConfirmar', '==', true).get({ source: 'server' });
    for (const d of snap.docs) {
      const r = await this.db.runTransaction(async (tx) => {
        const mov = await tx.get(d.ref);
        if (!mov.exists || !mov.data().porConfirmar) return null;
        const m = mov.data();
        if (m.sacado) { tx.update(d.ref, { porConfirmar: false, guardado: this.marca() }); return { ...m, id: d.id }; }
        const cod = await tx.get(this.db.collection(COLECCION_CODIGOS).doc(m.codigo));
        const c = cod.exists ? cod.data() : null;
        const otra = enOtraCarga(c, m.cargaId) ? await tx.get(this.db.collection(COLECCION_JORNADAS).doc(c.cargaId)) : null;
        const guardado = this.marca();
        const cambio = { porConfirmar: false, guardado };
        if (!c || c.estado === 'ANULADO') {
          cambio.rechazado = c ? 'anulado' : 'no-existe';
        } else {
          Object.assign(cambio, { productoId: c.productoId, nombre: c.nombre, lote: c.lote, antes: { estado: c.estado, cargaId: c.cargaId || null } });
          if (c.estado === 'VENDIDO') cambio.anomalia = 'vendido';
          if (otra && otra.exists && cargaAbierta(otra.data())) cambio.anomalia = 'otro-camion';
          // Leído en dos camiones: vale la última lectura y en el otro se descuenta.
          if (cambio.anomalia === 'otro-camion' && c.cuando > m.cuando) {
            cambio.sacado = c.cuando;
          } else {
            tx.update(cod.ref, { estado: 'EN_CAMION', cargaId: m.cargaId, cuando: m.cuando, guardado });
            if (cambio.anomalia === 'otro-camion') {
              tx.set(movs.doc(m.codigo + '_carga_' + c.cargaId), { codigo: m.codigo, tipo: 'carga', cargaId: c.cargaId, sacado: m.cuando, guardado }, { merge: true });
              cambio.otraCarga = c.cargaId;
            }
          }
        }
        tx.update(d.ref, cambio);
        return { ...m, ...cambio, id: d.id };
      });
      if (r) hechos.push(r);
    }
    return hechos;
  }
}
