// ── Salida con QR: qué pasa con cada lectura y cómo se cuenta (sin guardar) ─
//
// Cada bidón leído es un movimiento con id fijo (código + carga), así que leerlo
// dos veces, o desde dos tablets, da siempre UN solo movimiento.
import { leerCodigo, esDePrueba } from './codigos.js';

// Movimientos que cuentan como arriba del camión.
export function cuenta(m) {
  return m.tipo === 'carga' && !m.sacado && !m.rechazado && !m.porConfirmar;
}
// Ocupan el código aunque todavía no se sepa qué producto son.
export function ocupa(m) {
  return m.tipo === 'carga' && !m.sacado;
}

// { productoId: cantidad leída } de una parte: 'salida' o 'recarga'.
export function contarLeidos(movs, paso) {
  const n = {};
  movs.forEach((m) => { if (cuenta(m) && m.paso === paso) n[m.productoId] = (n[m.productoId] || 0) + 1; });
  return n;
}

// Una carga está abierta hasta que se cuenta la vuelta.
export function cargaAbierta(j) {
  return !!j && !(j.pasos && (j.pasos.vuelta || j.pasos.cierre));
}

export function enOtraCarga(c, cargaId) {
  return !!c && c.estado === 'EN_CAMION' && !!c.cargaId && c.cargaId !== cargaId;
}

// Qué hacer con un código leído.
//  c: lo que se sabe del código (o null) · seguro: ¿lo dijo el servidor? (sin señal no se sabe)
//  jornadaDe(id): la planilla, null si no existe, undefined si no se pudo saber (se avisa igual)
// tipo:
//  'ok'            se cuenta
//  'repetido'      ya estaba en esta carga: no se cuenta otra vez
//  'a-confirmar'   sin señal y desconocido: se anota y se revisa cuando vuelva internet
//  'vendido' · 'otro-camion'   alerta; se puede cargar igual y queda anotado
//  'no-existe' · 'anulado' · 'otro-modo' · 'ajeno'   alerta; no se cuenta
export function evaluarLectura({ texto, prueba = false, c, seguro, cargaId, ocupados, jornadaDe }) {
  const codigo = leerCodigo(texto);
  if (!codigo) return { tipo: 'ajeno', codigo: null };
  if (esDePrueba(codigo) !== prueba) return { tipo: 'otro-modo', codigo };
  if (ocupados.has(codigo)) return { tipo: 'repetido', codigo };
  if (!c) return { tipo: seguro ? 'no-existe' : 'a-confirmar', codigo };
  if (c.estado === 'ANULADO') return { tipo: 'anulado', codigo };
  if (c.estado === 'VENDIDO') return { tipo: 'vendido', codigo, cuando: c.cuando };
  if (enOtraCarga(c, cargaId)) {
    const otra = jornadaDe(c.cargaId);
    if (otra === undefined || cargaAbierta(otra)) return { tipo: 'otro-camion', codigo, cargaId: c.cargaId };
  }
  return { tipo: 'ok', codigo };
}
export const SE_CARGA = ['ok', 'a-confirmar'];
export const SE_PUEDE_FORZAR = ['vendido', 'otro-camion'];

// ── Cantidades ─────────────────────────────────────────────────────────────
const n0 = (v) => Number(v) || 0;

// Lo contado a mano (papel, paños, un sticker roto).
export function aManoSalida(it) { return n0(it && it.aMano); }
// La recarga a mano puede venir también del paso Recarga de la planilla.
export function aManoRecarga(it) {
  if (!it) return 0;
  return it.aManoRec != null ? n0(it.aManoRec) : Math.max(0, n0(it.recarga) - n0(it.recQR));
}

// Al cerrar la salida: lo que había en la lista pasa a `plan` y `salida` es lo que
// salió de verdad (leído + a mano). objetivo(pid) = lo que decía la lista.
export function cerrarSalida({ idsProductos, objetivo, leidos, items }) {
  const out = {};
  idsProductos.forEach((pid) => {
    const plan = n0(objetivo(pid));
    const salida = n0(leidos[pid]) + aManoSalida(items[pid]);
    if (plan || salida || (items[pid] && items[pid].salida)) out[pid] = { plan, salida };
  });
  return out;
}

// Para corregir: la lista vuelve a ser la de antes de cerrar.
export function reabrirSalida(items) {
  const out = {};
  Object.entries(items || {}).forEach(([pid, it]) => { if (it && it.plan != null) out[pid] = { salida: it.plan }; });
  return out;
}

// Recarga = leída + a mano. Solo lo que cambió respecto de lo guardado.
export function recargaAlDia({ leidos, items }) {
  const out = {};
  new Set([...Object.keys(leidos), ...Object.keys(items || {})]).forEach((pid) => {
    const it = (items && items[pid]) || {};
    const recQR = n0(leidos[pid]);
    if (!recQR && !it.recQR && it.aManoRec == null) return;
    const mano = aManoRecarga(it);
    if (n0(it.recarga) !== recQR + mano || n0(it.recQR) !== recQR || it.aManoRec == null) {
      out[pid] = { recarga: recQR + mano, recQR, aManoRec: mano };
    }
  });
  return out;
}

// Números corregidos si después de cerrar cambió lo leído: se confirmó un código que se
// había leído sin señal, o un bidón se pasó a otro camión.
export function recalcular(j, movs) {
  const items = (j && j.items) || {};
  const cambios = {};
  if (j && j.salidaQR && j.pasos && j.pasos.salida) {
    const leidos = contarLeidos(movs, 'salida');
    const cerrados = Object.keys(items).filter((pid) => items[pid] && items[pid].plan != null);
    new Set([...Object.keys(leidos), ...cerrados]).forEach((pid) => {
      const salida = n0(leidos[pid]) + aManoSalida(items[pid]);
      if (n0((items[pid] || {}).salida) !== salida) cambios[pid] = { salida };
    });
  }
  Object.entries(recargaAlDia({ leidos: contarLeidos(movs, 'recarga'), items })).forEach(([pid, c]) => {
    cambios[pid] = { ...(cambios[pid] || {}), ...c };
  });
  return cambios;
}
