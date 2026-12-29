import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluarVuelta, contarVuelta, itemsVuelta, emparejar, anomaliasVuelta, planillaAlDia } from '../js/vuelta.js';
import { contarLeidos } from '../js/carga.js';
import { estado, controlFacturacion, seControla, textoDiferencia, filaProducto } from '../js/calc.js';
import { StickersLocal } from '../js/store-stickers.js';
import { ventasDeEjemplo, mobilityDeEjemplo } from '../js/demo.js';

const ID = '2026-12-29_r1';
const carga = (n, mas = {}) => ({ id: 'HI00000' + n + '_carga_' + ID, codigo: 'HI00000' + n, tipo: 'carga', paso: 'salida', cargaId: ID, productoId: 'c4', nombre: 'Hipoclorito 10L', ...mas });
const vuelta = (n, mas = {}) => ({ codigo: 'HI00000' + n, tipo: 'vuelta', cargaId: ID, productoId: 'c4', ...mas });
const venta = (n, mas = {}) => ({ codigo: 'HI00000' + n, tipo: 'venta', cargaId: ID, productoId: 'c4', ...mas });
const c = (n, estado, cargaId = null) => ({ codigo: 'HI00000' + n, productoId: 'c4', estado, cargaId });
const leer = (texto, mas = {}) => evaluarVuelta({ texto, c: null, seguro: true, cargaId: ID, movs: [carga(1), carga(2)], leidos: new Set(), ...mas }).tipo;

test('vuelta: lo que salió en este camión se cuenta, aunque el equipo no conozca el código', () => {
  assert.equal(leer('HI000001', { c: c(1, 'EN_CAMION', ID) }), 'ok');
  assert.equal(leer('HI000001', { seguro: false }), 'ok');
  assert.equal(leer('HI000003', { c: c(3, 'EN_CAMION', ID), movs: [] }), 'ok'); // tablet que todavía no bajó la lista
  assert.equal(leer('HI000001', { c: c(1, 'VENDIDO', ID) }), 'ok');              // corrigiendo una vuelta ya cerrada
});

test('vuelta: lo que no salió acá avisa; lo que no existe o se anuló no se cuenta', () => {
  assert.equal(leer('HI000003', { c: c(3, 'EN_PLANTA') }), 'no-salio');
  assert.equal(leer('HI000003', { c: c(3, 'EN_CAMION', '2026-12-29_r2') }), 'no-salio');
  assert.equal(leer('HI000003', { c: c(3, 'VENDIDO', '2026-12-20_r1') }), 'no-salio');
  assert.equal(leer('HI000001', { movs: [carga(1, { sacado: 'x' })], c: c(1, 'EN_PLANTA') }), 'no-salio');
  assert.equal(leer('HI000003'), 'no-existe');
  assert.equal(leer('HI000003', { seguro: false }), 'a-confirmar');
  assert.equal(leer('HI000003', { c: c(3, 'ANULADO') }), 'anulado');
  assert.equal(leer('PR000001', { c: c(3, 'EN_PLANTA') }), 'otro-modo');
  assert.equal(leer('hola'), 'ajeno');
  assert.equal(leer('HI000001', { leidos: new Set(['HI000001']) }), 'repetido');
});

test('vuelta: si la salida se anotó a mano no avisa por cada bidón', () => {
  const m = { movs: [], salidaLeida: false };
  assert.equal(leer('HI000003', { ...m, c: c(3, 'EN_PLANTA') }), 'ok');
  assert.equal(leer('HI000003', { ...m, c: c(3, 'EN_CAMION', '2026-12-20_r2') }), 'ok');
  assert.equal(leer('HI000003', { ...m, c: c(3, 'EN_CAMION', '2026-12-29_r2'), otraAbierta: true }), 'no-salio');
  assert.equal(leer('HI000003', { ...m, c: c(3, 'VENDIDO', '2026-12-20_r2') }), 'no-salio');
});

test('números de la vuelta: leído más a mano, y 0 para lo que no volvió', () => {
  const movs = [vuelta(1), vuelta(2, { sacado: 'x' }), vuelta(3, { porConfirmar: true }), vuelta(4, { rechazado: 'no-existe' }), venta(5)];
  assert.deepEqual(contarVuelta(movs), { c4: 1 });
  assert.deepEqual(contarLeidos(movs, 'salida'), {}); // no se mezcla con lo que salió
  assert.deepEqual(itemsVuelta({ items: { c4: { salida: 20 }, c104: { salida: 5, aManoV: 2 }, c3: { recarga: 1 }, c1: { salida: 0, pred: 0 } }, leidos: { c4: 6, c9: 1 } }), {
    c4: { vuelta: 6, volQR: 6, aManoV: 0 }, c104: { vuelta: 2, volQR: 0, aManoV: 2 }, c3: { vuelta: 0, volQR: 0, aManoV: 0 }, c9: { vuelta: 1, volQR: 1, aManoV: 0 }
  });
});

test('qué queda vendido: lo que salió y no volvió, una sola vez', () => {
  const movs = [carga(1), carga(2), carga(3, { sacado: 'x' }), carga(4, { porConfirmar: true }), carga(5), vuelta(1), venta(5), vuelta(9, { anomalia: 'no-salio' })];
  const r = emparejar(movs);
  assert.deepEqual([r.porVender.map((m) => m.codigo), r.porDevolver], [['HI000002'], []]);
  // otra tablet lo había leído sin señal: llega después de cerrar
  assert.deepEqual(emparejar([...movs, vuelta(5)]).porDevolver.map((m) => m.codigo), ['HI000005']);
  assert.deepEqual(emparejar([...movs, vuelta(5), venta(2)]).porVender, []);
  assert.deepEqual(anomaliasVuelta(movs), [{ codigo: 'HI000009', productoId: 'c4', tipo: 'no-salio' }]);
});

test('si llega algo después de cerrar se corrigen la salida, la vuelta y lo raro', () => {
  const j = { salidaQR: true, vueltaQR: true, pasos: { salida: 'x', vuelta: 'x' }, anomalias: [], items: { c4: { plan: 2, salida: 2, vuelta: 1, volQR: 1, aManoV: 0 } } };
  assert.deepEqual(planillaAlDia(j, [carga(1), carga(2), vuelta(1)]), {});
  assert.deepEqual(planillaAlDia(j, [carga(1), carga(2), carga(3), vuelta(1), vuelta(9, { anomalia: 'no-salio' })]), {
    items: { c4: { salida: 3, vuelta: 2, volQR: 2, aManoV: 0 } }, anomalias: [{ codigo: 'HI000009', productoId: 'c4', tipo: 'no-salio' }]
  });
  // corregido a mano en la planilla: no se pisa
  assert.deepEqual(planillaAlDia({ ...j, items: { c4: { plan: 2, salida: 1, aMano: -1, vuelta: 0, volQR: 1, aManoV: -1 } } }, [carga(1), carga(2), vuelta(1)]), {});
  // abierta, o contada a mano: no se toca la vuelta
  assert.deepEqual(planillaAlDia({ ...j, pasos: { salida: 'x' } }, [carga(1), carga(2), vuelta(1), vuelta(2)]), {});
  assert.deepEqual(planillaAlDia({ ...j, vueltaQR: false }, [carga(1), carga(2)]), {});
});

test('control: Mobility más sin factura, contra lo que se fue', () => {
  const j = (items, mas = {}) => ({ items, pasos: { salida: 'x', vuelta: 'x' }, ...mas });
  assert.equal(filaProducto(j({ a: { salida: 20, vuelta: 6, fact: 11, sinFact: 3 } }), 'a').diferencia, 0);
  assert.equal(controlFacturacion(j({ a: { salida: 20, vuelta: 6, fact: 11, sinFact: 3 } })).tipo, 'ok');
  assert.equal(controlFacturacion(j({ a: { salida: 20, vuelta: 6, sinFact: 3 } })).texto, 'Ventas pendientes');
  assert.equal(controlFacturacion(j({ a: { salida: 3, sinFact: 3 } }, { sinMobility: true })).tipo, 'ok');
  assert.equal(controlFacturacion(j({ a: { salida: 1, fact: 1 }, z: { sinFact: 2 } })).tipo, 'dif'); // vendido que no salió
  assert.deepEqual([0, 3, -2].map(textoDiferencia), ['0', 'Falta 3', 'Sobra 2']);
  assert.deepEqual([seControla(null), seControla(j({})), seControla(j({}, { traida: true })), seControla(j({ a: { fact: 1 } }, { traida: true }))], [true, true, false, true]);
  assert.equal(estado({ pasos: { salida: 'x', conteo: 'x' } }), 'contando');
});

test('modo prueba: el recorrido entero de los bidones', async () => {
  const s = new StickersLocal({ datos: {}, usuario: 'prueba', persistir() {} });
  const cod = async (k) => (await s.getCodigos({ codigo: k }))[0];
  const est = async (...ks) => Promise.all(ks.map(async (k) => { const x = await cod(k); return x.estado + (x.cargaId ? ' ' + x.cargaId : ''); }));
  const movs = () => s.getMovimientos('A');
  for (const k of ['PR000001', 'PR000002', 'PR000003']) await s.cargar({ codigo: k, c: await cod(k), cargaId: 'A', paso: 'salida' });
  const enCamion = await cod('PR000001'); // dos tablets lo leen a la vez: es uno solo
  await s.devolver({ codigo: 'PR000001', c: enCamion, cargaId: 'A' });
  await s.devolver({ codigo: 'PR000001', c: enCamion, cargaId: 'A' });
  assert.deepEqual(contarVuelta(await movs()), { c4: 1 });
  await s.vender(emparejar(await movs()).porVender);
  assert.deepEqual(await est('PR000001', 'PR000002', 'PR000003'), ['EN_PLANTA A', 'VENDIDO A', 'VENDIDO A']);
  // corregir: uno más volvió, y el primero en realidad no
  await s.devolver({ codigo: 'PR000002', c: await cod('PR000002'), cargaId: 'A', conVenta: true });
  await s.sacar((await movs()).filter((m) => m.tipo === 'vuelta' && m.codigo === 'PR000001'));
  await s.vender(emparejar(await movs()).porVender);
  assert.deepEqual(await est('PR000001', 'PR000002', 'PR000003'), ['VENDIDO A', 'EN_PLANTA A', 'VENDIDO A']);
  // el que volvió sale al otro día en otro camión: borrar la planilla vieja no lo toca
  await s.cargar({ codigo: 'PR000002', c: await cod('PR000002'), cargaId: 'B', paso: 'salida' });
  await s.soltarCarga('A');
  assert.deepEqual(await est('PR000001', 'PR000002', 'PR000003'), ['EN_PLANTA', 'EN_CAMION B', 'EN_PLANTA']);
  assert.deepEqual([contarVuelta(await movs()), contarLeidos(await movs(), 'salida')], [{}, {}]);
  await s.sacar(await s.getMovimientos('B'));
  assert.deepEqual(await est('PR000002'), ['EN_PLANTA']);
});

test('el ejemplo del modo prueba deja dos diferencias', () => {
  const items = Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((k) => [k, { salida: 9, vuelta: 2 }]));
  const j = { items, pasos: { salida: 'x', vuelta: 'x' } };
  Object.entries(ventasDeEjemplo(j).porProducto).forEach(([k, n]) => { items[k].sinFact = n; });
  Object.entries(mobilityDeEjemplo(j)).forEach(([k, n]) => { items[k].fact = n; });
  assert.deepEqual(controlFacturacion(j).t.diferencias.map((d) => textoDiferencia(d.diferencia)), ['Falta 1', 'Sobra 1']);
});
