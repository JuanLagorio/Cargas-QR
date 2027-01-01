// ── Cuentas de la planilla ─────────────────────────────────────────────────
// Para cada producto de una jornada:
//   cargado    = salida + recarga
//   vendido    = cargado − vuelta   (lo que "se fue": es lo que usa la predicción)
//   diferencia = lo que se fue − las ventas   (si da 0, coincide)
//   ventas     = lo facturado en Mobility (fact) + lo vendido sin factura (sinFact)
//
// Una jornada guarda en `items` un objeto por producto:
//   { pred, salida, recarga, vuelta, fact, sinFact }   (cualquiera puede faltar = null)
// y en `pasos` cuándo pasó cada cosa: { lista, carga, salida, conteo, vuelta, cierre }.
//   lista = se confirmó la carga programada · carga = se leyó el primer bidón
//   salida = el camión salió (cargado con QR o a mano) · conteo = se leyó el primero al volver
// Con QR, además: plan (lo que decía la lista), aMano (contado sin leer), recQR y aManoRec
// (partes de la recarga; ver js/carga.js), volQR y aManoV (partes de la vuelta; js/vuelta.js).

const n0 = (v) => (v == null ? 0 : Number(v) || 0);

export function vueltaContada(j) {
  return !!(j && j.pasos && (j.pasos.vuelta || j.pasos.cierre));
}

// ¿Ya está lo de Mobility? Lo trae el robot (mobility, ver js/mobility.js) o se carga a mano.
// sinMobility: ese día no hubo nada facturado.
export function hayFacturacion(j) {
  if (!j) return false;
  if (j.sinMobility === true || (j.mobility && j.mobility.estado === 'listo')) return true;
  return Object.values(j.items || {}).some((it) => it && it.fact != null);
}

// Las planillas que vienen del programa actual, o importadas, no se comparan con las
// ventas si no traen lo facturado.
export function seControla(j) {
  return !(j && (j.traida || j.origen === 'importado')) || hayFacturacion(j);
}

// Lo vendido según las ventas: con factura (Mobility) y sin factura (Registro de Ventas)
export function ventas(it) {
  return it ? n0(it.fact) + n0(it.sinFact) : 0;
}

// Siempre con palabras, nunca con signo.
export function textoDiferencia(d) {
  return d > 0 ? 'Falta ' + d : d < 0 ? 'Sobra ' + -d : '0';
}

export function cargado(it) {
  if (!it) return 0;
  return n0(it.salida) + n0(it.recarga);
}

// null = todavía no se sabe (falta contar la vuelta)
export function vendido(it, contada) {
  if (!it) return contada ? 0 : null;
  if (it.vuelta == null && !contada) return null;
  return cargado(it) - n0(it.vuelta);
}

// null = todavía no están las ventas para comparar
export function diferencia(it, contada, conFact) {
  const v = vendido(it, contada);
  if (v == null) return null;
  if (!conFact) return null;
  return Math.round(v - ventas(it)) || 0; // las bolsas se facturan por kilo: 5,05 son 5
}

export function filaProducto(j, productoId) {
  const it = (j && j.items && j.items[productoId]) || {};
  const contada = vueltaContada(j);
  const conFact = hayFacturacion(j);
  return {
    pred: it.pred ?? null,
    salida: it.salida ?? null,
    recarga: it.recarga ?? null,
    vuelta: it.vuelta ?? null,
    fact: it.fact ?? null,
    sinFact: it.sinFact ?? null,
    ventas: ventas(it),
    cargado: cargado(it),
    vendido: vendido(it, contada),
    diferencia: diferencia(it, contada, conFact)
  };
}

// ¿El producto participa de la jornada? (se cargó, volvió o se vendió algo)
export function tieneMovimiento(it) {
  if (!it) return false;
  return n0(it.salida) > 0 || n0(it.recarga) > 0 || n0(it.vuelta) > 0 || ventas(it) !== 0;
}

export function totales(j) {
  const t = {
    salida: 0, recarga: 0, cargado: 0, vuelta: 0, vendido: 0, fact: 0, sinFact: 0,
    productos: 0, diferencias: [], errores: [], prediccion: 0
  };
  if (!j || !j.items) return t;
  const contada = vueltaContada(j);
  const conFact = hayFacturacion(j);
  Object.entries(j.items).forEach(([id, it]) => {
    if (!it) return;
    t.prediccion += n0(it.pred);
    if (!tieneMovimiento(it)) return;
    t.productos++;
    t.salida += n0(it.salida);
    t.recarga += n0(it.recarga);
    t.cargado += cargado(it);
    t.vuelta += n0(it.vuelta);
    t.fact += n0(it.fact);
    t.sinFact += n0(it.sinFact);
    const v = vendido(it, contada);
    if (v != null) {
      t.vendido += v;
      if (v < 0) t.errores.push({ id, vendido: v });
    }
    const d = diferencia(it, contada, conFact);
    if (d != null && d !== 0) t.diferencias.push({ id, diferencia: d, vendido: v, ventas: ventas(it) });
  });
  t.contada = contada;
  t.conFact = conFact;
  return t;
}

export const ESTADOS = {
  pendiente: { label: 'Sin empezar',        tono: 'neutro', paso: 0 },
  borrador:  { label: 'Preparando salida',  tono: 'info',   paso: 0 },
  lista:     { label: 'Lista para cargar',  tono: 'info',   paso: 0 },
  cargando:  { label: 'Cargando',           tono: 'aviso',  paso: 0 },
  ruta:      { label: 'En la calle',        tono: 'info',   paso: 1 },
  contando:  { label: 'Contando la vuelta', tono: 'aviso',  paso: 2 },
  vuelta:    { label: 'Falta el control',   tono: 'aviso',  paso: 3 },
  cerrada:   { label: 'Cerrada',            tono: 'bien',   paso: 3 }
};

export function estado(j) {
  if (!j) return 'pendiente';
  const p = j.pasos || {};
  if (p.cierre) return 'cerrada';
  if (p.vuelta) return 'vuelta';
  if (p.salida) return p.conteo ? 'contando' : 'ruta';
  if (p.carga) return 'cargando';
  if (p.lista) return 'lista';
  return 'borrador';
}

// Resultado del control contra las ventas de una jornada
export function controlFacturacion(j) {
  const t = totales(j);
  if (!t.contada) return { tipo: 'pendiente', texto: 'Falta contar la vuelta', t };
  if (!t.conFact) return { tipo: 'sin-fact', texto: 'Ventas pendientes', t };
  if (t.diferencias.length === 0) return { tipo: 'ok', texto: 'Coincide con las ventas', t };
  const n = t.diferencias.length;
  return { tipo: 'dif', texto: n + (n === 1 ? ' producto no coincide' : ' productos no coinciden'), t };
}
