// ── Dónde está cada bidón y qué le pasó (cuentas, sin guardar nada) ────────
// Lo usan la búsqueda por código y por lote, y las alertas del panel.
import { leerCodigo, completarCodigo } from './codigos.js';
import { cuenta, ocupa } from './carga.js';
import { cuentaVuelta, volvio } from './vuelta.js';
import { totales } from './calc.js';

// Lo que se escribió en el buscador → { codigo } · { lote, codigo? } · null si no es ninguno.
// "HI12" es un lote, pero también puede ser el bidón HI000012 sin los ceros.
export function leerBusqueda(texto) {
  const codigo = leerCodigo(texto);
  if (codigo) return { codigo };
  const t = String(texto || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z]{2}\d{1,5}$/.test(t) ? { lote: t, codigo: completarCodigo(t) } : null;
}

// Una carga se llama fecha_reparto.
export const partesCarga = (cargaId) => ({ fecha: String(cargaId).slice(0, 10), repartoId: String(cargaId).slice(11) });

// La historia de un bidón, de lo más viejo a lo más nuevo: [{ cuando, tipo, cargaId, tono, nota, usuario }]
//  tipo: impresion · reimpresion · carga · recarga · vuelta · venta · sacado · sacado-vuelta · anulacion
//  nota: lo raro de ese paso, o si después se corrigió
export function historia(movs) {
  const sacados = movs.filter((m) => m.tipo === 'sacado');
  return movs.flatMap((m) => {
    const e = { cuando: m.cuando || m.sacado, tipo: m.tipo, cargaId: m.cargaId || null, usuario: m.usuario || '', tono: '', nota: '' };
    if (m.tipo === 'carga' && m.paso === 'recarga') e.tipo = 'recarga';
    if (m.tipo === 'sacado' && movs.some((v) => v.tipo === 'vuelta' && v.sacado === m.cuando) && !movs.some((v) => v.tipo === 'carga' && v.sacado === m.cuando)) e.tipo = 'sacado-vuelta';
    if (m.tipo === 'anulacion') e.tono = 'mal';
    if (m.anomalia) Object.assign(e, { tono: 'mal', nota: ANOMALIAS[m.anomalia] || m.anomalia });
    if (m.rechazado) Object.assign(e, { tono: 'mal', nota: RECHAZOS[m.rechazado] || m.rechazado });
    if (m.porConfirmar && !m.sacado) Object.assign(e, { tono: 'aviso', nota: 'leído sin señal, a confirmar' });
    // Si se corrigió a mano ya hay un renglón que lo dice; si lo corrigió el programa, no.
    if (m.sacado && !sacados.some((s) => s.cuando === m.sacado)) e.nota = { carga: 'después se leyó en otro camión', vuelta: 'después se corrigió', venta: 'después se corrigió: sí había vuelto' }[m.tipo] || '';
    return e.cuando ? [e] : [];
  }).sort((a, b) => (a.cuando < b.cuando ? -1 : a.cuando > b.cuando ? 1 : ORDEN.indexOf(a.tipo) - ORDEN.indexOf(b.tipo)));
}
const ORDEN = ['impresion', 'reimpresion', 'sacado', 'sacado-vuelta', 'carga', 'recarga', 'vuelta', 'venta', 'anulacion'];
const ANOMALIAS = { vendido: 'figuraba vendido y se cargó igual', 'otro-camion': 'figuraba en otro camión y se cargó igual', 'no-salio': 'no figuraba en la salida' };
const RECHAZOS = { anulado: 'estaba anulado: no se contó', 'no-existe': 'ese código no existe: no se contó' };

// Un lote, agrupado por dónde está cada bidón:
//  { total, enPlanta: { sinSalir: [], volvieron: [grupo] }, enCamion: [grupo], vendidos: [grupo], anulados: [] }
//  grupo = { cargaId, codigos: [] }, del más nuevo al más viejo
export function repartirLote(codigos) {
  const con = (estado) => codigos.filter((c) => c.estado === estado);
  const porCarga = (cs) => {
    const g = new Map();
    cs.forEach((c) => { if (!g.has(c.cargaId)) g.set(c.cargaId, []); g.get(c.cargaId).push(c); });
    return [...g].map(([cargaId, lista]) => ({ cargaId, codigos: lista })).sort((a, b) => (a.cargaId < b.cargaId ? 1 : -1));
  };
  const planta = con('EN_PLANTA');
  return {
    total: codigos.length,
    enPlanta: { total: planta.length, sinSalir: planta.filter((c) => !c.cargaId), volvieron: porCarga(planta.filter((c) => c.cargaId)) },
    enCamion: porCarga(con('EN_CAMION')),
    vendidos: porCarga(con('VENDIDO')),
    anulados: con('ANULADO')
  };
}

// ¿En esta planilla se leyó algún QR? Si no, no hay movimientos que pedir.
export const seLeyo = (j) => !!(j && (j.salidaQR || j.vueltaQR || (j.pasos && (j.pasos.carga || j.pasos.conteo)) ||
  Object.values(j.items || {}).some((it) => it && it.recQR)));

// Lo raro de un camión: [{ texto, codigo?, productoId?, grave }]
//  movs: lo leído (null = todavía no se sabe) · hoy: para avisar de los que nunca volvieron
export function alertas(j, movs, hoy) {
  const out = [];
  const p = (j && j.pasos) || {};
  if (!j) return out;
  if (p.salida && !p.vuelta && !p.cierre && j.fecha < hoy) out.push({ texto: 'Salió y nunca se contó la vuelta', grave: true });
  (movs || []).forEach((m) => {
    const de = { codigo: m.codigo, productoId: m.productoId };
    const vale = m.tipo === 'carga' ? ocupa(m) : volvio(m);
    if (!vale) return;
    if (m.rechazado) out.push({ ...de, texto: RECHAZOS[m.rechazado] || m.rechazado, grave: true });
    else if (m.porConfirmar) out.push({ ...de, texto: 'leído sin señal, a confirmar' });
    else if (m.anomalia && (cuenta(m) || cuentaVuelta(m))) out.push({ ...de, texto: m.tipo === 'vuelta' ? 'volvió y ' + ANOMALIAS[m.anomalia] : ANOMALIAS[m.anomalia], grave: true });
  });
  // Volvió más de lo que salió, si no lo explica un bidón de otro camión.
  const explicados = new Set(out.map((a) => a.productoId).filter(Boolean));
  totales(j).errores.filter((e) => !explicados.has(e.id)).forEach((e) => out.push({ productoId: e.id, texto: 'volvieron ' + -e.vendido + ' más de los que salieron', grave: true }));
  const m = j.mobility || {};
  if (m.estado === 'error') out.push({ texto: 'No se pudieron traer las ventas de Mobility', grave: true });
  if (m.estado === 'listo') (m.otros || []).forEach((o) => out.push({ texto: 'Facturado y no está en la lista de productos: ' + (o.nombre || o.codigo) + ' (' + o.n + ')' }));
  return out;
}
