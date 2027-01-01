import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loQueVolvio, contarPlanta, resumenPlanta, textoPrimero, cuandoVolvio } from '../js/planta.js';

const j = (fecha, rep, items, pasos) => ({ id: fecha + '_' + rep, fecha, repartoId: rep, items, pasos });
const VUELTA = { salida: 1, vuelta: 1 };

test('lo que volvió: el último día con camiones, sumando todos los repartos', () => {
  const v = loQueVolvio([
    j('2026-12-30', 'r1', { a: { salida: 9, vuelta: 9 } }, VUELTA),           // un día más viejo: no cuenta
    j('2026-12-31', 'r1', { a: { salida: 10, vuelta: 4, volQR: 3 }, b: { salida: 5, vuelta: 0 } }, VUELTA),
    j('2026-12-31', 'r2', { a: { salida: 10, vuelta: 1, volQR: 1 }, c: { salida: 2, vuelta: 2 } }, { ...VUELTA, cierre: 1 }),
    j('2026-12-31', 'r3', { a: { salida: 7 } }, { salida: 1 }),                // todavía en la calle
    j('2027-01-02', 'r1', { a: { salida: 3, vuelta: 3 } }, VUELTA)             // el día que se programa
  ], '2027-01-02', '2027-01-01');
  assert.deepEqual(v, { dia: '2026-12-31', camiones: 3, contados: 2, porProducto: { a: 5, c: 2 }, aMano: { a: 1, c: 2 }, total: 7 });
});

test('lo que volvió: si salió alguno hoy, manda hoy aunque falte contarlo; muy viejo no sirve', () => {
  const viejas = [j('2026-12-31', 'r1', { a: { vuelta: 4 } }, VUELTA)];
  const conHoy = [...viejas, j('2027-01-01', 'r1', { a: { salida: 6 } }, { salida: 1 })];
  assert.deepEqual(loQueVolvio(conHoy, '2027-01-02', '2027-01-01'), { dia: '2027-01-01', camiones: 1, contados: 0, porProducto: {}, aMano: {}, total: 0 });
  // una lista confirmada que no salió no es un camión que salió
  assert.equal(loQueVolvio([...viejas, j('2027-01-01', 'r1', { a: { salida: 6 } }, { lista: 1 })], '2027-01-02', '2027-01-01').dia, '2026-12-31');
  assert.equal(loQueVolvio(viejas, '2027-01-09', '2027-01-08'), null);
  assert.equal(loQueVolvio([], '2027-01-02', '2027-01-01'), null);
});

test('en planta: los que volvieron de un camión se cuentan aparte', () => {
  const c = (productoId, estado, cargaId = null) => ({ productoId, estado, cargaId });
  assert.deepEqual(contarPlanta([c('a', 'EN_PLANTA'), c('a', 'EN_PLANTA', 'x'), c('a', 'EN_CAMION', 'x'), c('b', 'EN_PLANTA', 'x')]),
    { a: { total: 2, vueltos: 1 }, b: { total: 1, vueltos: 1 } });
});

test('usar primero: con sticker, los que siguen en planta; sin sticker, lo que se contó', () => {
  const v = { dia: '2026-12-31', camiones: 1, contados: 1, porProducto: { a: 5, papel: 3 }, aMano: { a: 1, papel: 3 }, total: 8 };
  const p = resumenPlanta(v, { a: { total: 20, vueltos: 2 } }); // de los 4 leídos al volver, 2 ya salieron en otro
  assert.deepEqual(p.de('a'), { volvio: 5, enPlanta: 20, primero: 3 });
  assert.deepEqual(p.de('papel'), { volvio: 3, enPlanta: null, primero: 3 });
  assert.deepEqual(p.de('otro'), { volvio: 0, enPlanta: null, primero: 0 });
  // sin stickers todavía (recién traídos los datos del programa actual)
  const sin = resumenPlanta(v, {});
  assert.equal(sin.conQR, false);
  assert.deepEqual(sin.de('a'), { volvio: 5, enPlanta: null, primero: 5 });
  // sin saber nada
  const nada = resumenPlanta(null, null);
  assert.equal(nada.hay, false);
  assert.deepEqual(nada.de('a'), { volvio: null, enPlanta: null, primero: 0 });
});

test('el cartelito de cada producto', () => {
  assert.equal(textoPrimero(5, 12), 'Volvieron 5 sin vender: cargalos primero');
  assert.equal(textoPrimero(1, 12), 'Volvió 1 sin vender: cargalo primero');
  assert.equal(textoPrimero(8, 6), 'Volvieron 8 sin vender: alcanza con esos');
  assert.equal(textoPrimero(1, 1), 'Volvió 1 sin vender: usá ese');
  assert.equal(textoPrimero(0, 6), '');
  assert.equal(textoPrimero(5, 0), ''); // si no se carga, no hay nada que hacer
  assert.equal(cuandoVolvio('2027-01-01', '2027-01-01'), 'hoy');
  assert.equal(cuandoVolvio('2026-12-31', '2027-01-01'), 'ayer');
  assert.equal(cuandoVolvio('2026-12-30', '2027-01-01'), 'el mié 30/12');
});
