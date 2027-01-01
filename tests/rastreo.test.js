import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leerBusqueda, historia, repartirLote, partesCarga, alertas, seLeyo } from '../js/rastreo.js';
import { movimiento, movimientoCarga, movimientoVuelta, movimientoVenta } from '../js/codigos.js';

const A = '2026-12-29_r1', B = '2026-12-30_r2';
const c = { codigo: 'HI000012', productoId: 'c4', nombre: 'Hipoclorito 10L', lote: 'HI1', estado: 'EN_PLANTA', cargaId: null };
const t = (d, h) => `2026-12-${d}T${h}:00.000Z`;
const carga = (cargaId, ahora, mas = {}) => movimientoCarga({ codigo: c.codigo, c, cargaId, paso: 'salida', usuario: 'u', ahora, ...mas });

test('en el buscador: bidón, lote y el código sin los ceros', () => {
  assert.deepEqual(leerBusqueda('hi000012'), { codigo: 'HI000012' });
  assert.deepEqual(leerBusqueda(' HI 12 '), { lote: 'HI12', codigo: 'HI000012' });
  ['', '12', 'H12', 'HIPO', 'HI1234567', 'CARGA20261230R1'].forEach((x) => assert.equal(leerBusqueda(x), null, x));
  assert.deepEqual(partesCarga('2026-12-30_ropm00t'), { fecha: '2026-12-30', repartoId: 'ropm00t' });
});

test('la historia de un bidón: salió, volvió, salió en otro y no volvió', () => {
  const s2 = carga(B, t(30, '11:00'));
  const movs = [movimientoVenta(s2, 'u', t(30, '20:00')), s2, movimientoVuelta({ codigo: c.codigo, c, cargaId: A, usuario: 'u', ahora: t(29, '19:00') }), carga(A, t(29, '10:00')), movimiento(c, 'impresion', 'u', t(28, '12:00'))];
  assert.deepEqual(historia(movs).map((e) => [e.tipo, e.cargaId]), [['impresion', null], ['carga', A], ['vuelta', A], ['carga', B], ['venta', B]]);
  assert.ok(historia(movs).every((e) => !e.nota && !e.tono));
});

test('lo raro y lo corregido quedan dichos en la historia', () => {
  const pasado = { ...carga(A, t(29, '10:00')), sacado: t(29, '11:00'), porConfirmar: false };
  const igual = { ...carga(B, t(29, '11:00'), { anomalia: 'otro-camion' }) };
  const venta = { ...movimientoVenta(igual, 'u', t(29, '20:00')), sacado: t(29, '21:00') };
  const h = historia([pasado, igual, venta]);
  assert.match(h[0].nota, /otro camión/);
  assert.deepEqual([h[1].tono, h[1].nota], ['mal', 'figuraba en otro camión y se cargó igual']);
  assert.match(h[2].nota, /sí había vuelto/);
  // sacado a mano: un renglón propio, sin repetirlo en la carga
  const m = { ...carga(A, t(29, '10:00')), sacado: t(29, '10:05') };
  const h2 = historia([m, movimiento(m, 'sacado', 'u', t(29, '10:05'))]);
  assert.deepEqual(h2.map((e) => [e.tipo, e.nota]), [['carga', ''], ['sacado', '']]);
  const v = { ...movimientoVuelta({ codigo: c.codigo, c, cargaId: A, usuario: 'u', ahora: t(29, '19:00') }), sacado: t(29, '19:05') };
  assert.deepEqual(historia([v, movimiento(v, 'sacado', 'u', t(29, '19:05'))]).map((e) => e.tipo), ['vuelta', 'sacado-vuelta']);
  // un documento que se armó solo al pasarlo de camión, sin fecha propia
  assert.equal(historia([{ codigo: c.codigo, tipo: 'carga', cargaId: A, sacado: t(29, '12:00') }])[0].cuando, t(29, '12:00'));
});

test('un lote: cuántos hay en cada lugar, del más nuevo al más viejo', () => {
  const x = (estado, cargaId = null) => ({ estado, cargaId });
  const r = repartirLote([x('EN_PLANTA'), x('EN_PLANTA'), x('EN_PLANTA', A), x('EN_CAMION', B), x('VENDIDO', A), x('VENDIDO', B), x('VENDIDO', A), x('ANULADO')]);
  assert.equal(r.total, 8);
  assert.deepEqual([r.enPlanta.total, r.enPlanta.sinSalir.length, r.enPlanta.volvieron.length], [3, 2, 1]);
  assert.deepEqual(r.vendidos.map((g) => [g.cargaId, g.codigos.length]), [[B, 1], [A, 2]]);
  assert.deepEqual([r.enCamion.length, r.anulados.length], [1, 1]);
});

test('las alertas de un camión', () => {
  const pasos = { salida: 'a' };
  const textos = (j, movs, hoy = '2026-12-29') => alertas(j, movs, hoy).map((a) => a.texto);
  assert.deepEqual(textos(null, []), []);
  assert.deepEqual(textos({ fecha: '2026-12-29', pasos }, []), []);
  assert.match(textos({ fecha: '2026-12-29', pasos }, [], '2026-12-30')[0], /nunca se contó la vuelta/);
  const movs = [carga(A, t(29, '10:00'), { anomalia: 'vendido' }), { ...carga(A, t(29, '10:00'), { anomalia: 'vendido' }), sacado: 'x' },
    { ...movimientoVuelta({ codigo: 'HI000099', c: null, cargaId: A, usuario: 'u', ahora: t(29, '19:00') }) },
    movimientoVuelta({ codigo: 'HI000020', c, cargaId: A, anomalia: 'no-salio', usuario: 'u', ahora: t(29, '19:00') })];
  const j = { fecha: '2026-12-29', pasos: { salida: 'a', vuelta: 'b' }, items: { c4: { salida: 1, vuelta: 2 }, c3: { salida: 1, vuelta: 3 } } };
  // c4 volvió de más por el bidón que no había salido: se avisa una sola vez
  assert.deepEqual(textos(j, movs), ['figuraba vendido y se cargó igual', 'leído sin señal, a confirmar', 'volvió y no figuraba en la salida', 'volvieron 2 más de los que salieron']);
  const conM = (mobility) => textos({ ...j, items: {}, mobility }, []);
  assert.deepEqual(conM({ estado: 'listo', otros: [{ codigo: '777', nombre: 'KIT', n: 2 }] }), ['Facturado y no está en la lista de productos: KIT (2)']);
  assert.match(conM({ estado: 'error' })[0], /Mobility/);
});

test('solo se piden los movimientos de las cargas donde se leyó algo', () => {
  assert.ok(!seLeyo(null) && !seLeyo({ pasos: { salida: 'a', vuelta: 'b' }, items: { c4: { salida: 2 } } }));
  assert.ok(seLeyo({ salidaQR: true }) && seLeyo({ pasos: { conteo: 'x' } }) && seLeyo({ items: { c4: { recQR: 1 } } }));
});
