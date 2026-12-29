// ── Vuelta con QR: qué pasa con cada lectura y cómo queda cada bidón ────────
// (cuentas, sin guardar nada). Igual que en la carga, cada bidón leído es un
// movimiento con id fijo (código + carga): leerlo dos veces da siempre uno solo.
//   'vuelta' = se leyó al volver → queda en planta
//   'venta'  = salió y no volvió → queda vendido (se anota al cerrar la vuelta)
import { leerCodigo, esDePrueba } from './codigos.js';
import { cuenta, recalcular } from './carga.js';

const n0 = (v) => Number(v) || 0;

export function volvio(m) { return m.tipo === 'vuelta' && !m.sacado; }
export function cuentaVuelta(m) { return volvio(m) && !m.rechazado && !m.porConfirmar; }
export function vendida(m) { return m.tipo === 'venta' && !m.sacado; }

// { productoId: cantidad leída al volver }
export function contarVuelta(movs) {
  const n = {};
  movs.forEach((m) => { if (cuentaVuelta(m)) n[m.productoId] = (n[m.productoId] || 0) + 1; });
  return n;
}

// Qué hacer con un código leído al volver.
//  leidos: códigos ya leídos en esta vuelta · salidaLeida: ¿la salida se hizo con QR?
//  (si se hizo a mano no hay con qué comparar y no se avisa por cada bidón)
//  otraAbierta: ¿figura en otro camión que todavía no volvió?
// tipo:
//  'ok' · 'repetido' · 'a-confirmar' (sin señal y desconocido)
//  'no-salio'   no salió en este camión: alerta; se puede agregar igual y queda anotado
//  'no-existe' · 'anulado' · 'otro-modo' · 'ajeno'   alerta; no se cuenta
export function evaluarVuelta({ texto, prueba = false, c, seguro, cargaId, movs, leidos, salidaLeida = true, otraAbierta = false }) {
  const codigo = leerCodigo(texto);
  if (!codigo) return { tipo: 'ajeno', codigo: null };
  if (esDePrueba(codigo) !== prueba) return { tipo: 'otro-modo', codigo };
  if (leidos.has(codigo)) return { tipo: 'repetido', codigo };
  if (c && c.estado === 'ANULADO') return { tipo: 'anulado', codigo };
  if (movs.some((m) => cuenta(m) && m.codigo === codigo)) return { tipo: 'ok', codigo };
  if (c && c.cargaId === cargaId && ['EN_CAMION', 'VENDIDO'].includes(c.estado)) return { tipo: 'ok', codigo };
  if (!c) return { tipo: seguro ? 'no-existe' : 'a-confirmar', codigo };
  if (!salidaLeida && c.estado !== 'VENDIDO' && !otraAbierta) return { tipo: 'ok', codigo };
  return { tipo: 'no-salio', codigo };
}

// Volvieron a mano (papel, paños, un sticker roto)
export function aManoVuelta(it) { return n0(it && it.aManoV); }

// Números de la vuelta: leído + a mano, para todo lo que salió o volvió.
//  volQR y aManoV son las dos partes de `vuelta`
export function itemsVuelta({ items, leidos }) {
  const out = {};
  new Set([...Object.keys(items || {}), ...Object.keys(leidos)]).forEach((pid) => {
    const it = (items && items[pid]) || {};
    const volQR = n0(leidos[pid]);
    const aManoV = aManoVuelta(it);
    if (!volQR && !aManoV && !n0(it.salida) && !n0(it.recarga) && it.vuelta == null) return;
    out[pid] = { vuelta: volQR + aManoV, volQR, aManoV };
  });
  return out;
}

// Cómo tiene que quedar cada bidón de una vuelta cerrada, según lo leído:
//  porVender: salieron, no volvieron y falta anotar la venta
//  porDevolver: figuran vendidos pero se leyeron al volver (los leyó otra tablet que
//  estaba sin señal cuando se cerró)
// En una carga no se puede dar por vendido nada que no se haya leído al salir.
export function emparejar(movs) {
  const deVuelta = new Set(movs.filter(cuentaVuelta).map((m) => m.codigo));
  const ventas = movs.filter(vendida);
  const conVenta = new Set(ventas.map((m) => m.codigo));
  return {
    porVender: movs.filter((m) => cuenta(m) && !deVuelta.has(m.codigo) && !conVenta.has(m.codigo)),
    porDevolver: ventas.filter((m) => deVuelta.has(m.codigo))
  };
}

// Lo raro de una vuelta, para la hoja de control: [{ codigo, productoId, tipo }]
//  'no-salio' = volvió y no figuraba en la salida
export function anomaliasVuelta(movs) {
  return movs.filter((m) => cuentaVuelta(m) && m.anomalia).map((m) => ({ codigo: m.codigo, productoId: m.productoId, tipo: m.anomalia }));
}

export const vueltaCerrada = (j) => !!(j && j.vueltaQR && j.pasos && j.pasos.vuelta);

// Todo lo que hay que corregir en una planilla si después de cerrar llegó algo leído en
// otra tablet, o se confirmó un código leído sin señal. {} = está al día.
export function planillaAlDia(j, movs) {
  const items = recalcular(j, movs);
  const cambios = {};
  if (vueltaCerrada(j)) {
    const nuevos = itemsVuelta({ items: j.items, leidos: contarVuelta(movs) });
    Object.entries(nuevos).forEach(([pid, c]) => {
      const it = (j.items && j.items[pid]) || {};
      if (n0(it.vuelta) !== c.vuelta || n0(it.volQR) !== c.volQR) items[pid] = { ...(items[pid] || {}), ...c };
    });
    const raras = anomaliasVuelta(movs);
    const clave = (l) => (l || []).map((x) => x.codigo + x.tipo).sort().join();
    if (clave(raras) !== clave(j.anomalias)) cambios.anomalias = raras;
  }
  if (Object.keys(items).length) cambios.items = items;
  return cambios;
}
