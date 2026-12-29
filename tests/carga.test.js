import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluarLectura, contarLeidos, cerrarSalida, reabrirSalida, recargaAlDia, recalcular, aManoRecarga, cargaAbierta
} from '../js/carga.js';
import { estado } from '../js/calc.js';
import { StickersLocal } from '../js/store-stickers.js';

const HOY = '2026-12-28_r1';
const jornadas = { '2026-12-28_r2': { pasos: { salida: 'x' } }, '2026-12-27_r1': { pasos: { salida: 'x', vuelta: 'x' } } };
const leer = (texto, c, mas = {}) => evaluarLectura({ texto, c, seguro: true, cargaId: HOY, ocupados: new Set(), jornadaDe: (id) => jornadas[id], ...mas }).tipo;
const c = (estado, cargaId = null) => ({ codigo: 'HI000001', productoId: 'c4', estado, cargaId });

test('lectura: en planta se carga; lo demás avisa', () => {
  assert.equal(leer('hi000001', c('EN_PLANTA')), 'ok');
  assert.equal(leer('HI000001', c('ANULADO')), 'anulado');
  assert.equal(leer('HI000001', c('VENDIDO')), 'vendido');
  assert.equal(leer('HI000001', null), 'no-existe');
  assert.equal(leer('HI000001', null, { seguro: false }), 'a-confirmar');
  assert.equal(leer('PR000001', c('EN_PLANTA')), 'otro-modo');
  assert.equal(leer('HI900001', c('EN_PLANTA')), 'otro-modo');
  assert.equal(leer('HI900001', c('EN_PLANTA'), { prueba: true }), 'ok');
  assert.equal(leer('PR000001', c('EN_PLANTA'), { prueba: true }), 'ok');
  assert.equal(leer('HI000001', c('EN_PLANTA'), { prueba: true }), 'otro-modo');
  assert.equal(leer('CARGA20261228R1', null), 'ajeno');
  assert.equal(leer('https://algo', null), 'ajeno');
});

test('lectura: nunca dos veces en la misma carga, ni aunque figure otra cosa', () => {
  const ocupados = new Set(['HI000001']);
  ['EN_PLANTA', 'EN_CAMION', 'VENDIDO'].forEach((e) => assert.equal(leer('HI000001', c(e, HOY), { ocupados }), 'repetido'));
});

test('lectura: en otro camión solo si esa carga sigue abierta', () => {
  assert.equal(leer('HI000001', c('EN_CAMION', '2026-12-28_r2')), 'otro-camion');
  assert.equal(leer('HI000001', c('EN_CAMION', '2026-12-27_r1')), 'ok');  // ya se contó la vuelta
  assert.equal(leer('HI000001', c('EN_CAMION', '2026-12-26_r3'), { jornadaDe: () => null }), 'ok');  // la planilla se borró
  assert.equal(leer('HI000001', c('EN_CAMION', '2026-12-26_r3'), { jornadaDe: () => undefined }), 'otro-camion');  // la abrió otra tablet y no se pudo preguntar
  assert.equal(cargaAbierta(null), false);
});

test('contar: salida y recarga por separado, sin los sacados ni los que faltan confirmar', () => {
  const m = (paso, mas = {}) => ({ tipo: 'carga', paso, productoId: 'c4', ...mas });
  const movs = [m('salida'), m('salida'), m('salida', { sacado: 'x' }), m('recarga'), m('salida', { porConfirmar: true }), m('salida', { rechazado: 'no-existe' }), { tipo: 'sacado', productoId: 'c4' }];
  assert.deepEqual(contarLeidos(movs, 'salida'), { c4: 2 });
  assert.deepEqual(contarLeidos(movs, 'recarga'), { c4: 1 });
});

test('cerrar la carga guarda lo que salió y lo que decía la lista; corregir vuelve a la lista', () => {
  const items = { c4: { salida: 20 }, c104: { salida: 5, aMano: 5 }, c3: { pred: 4 }, c1: { salida: 0 } };
  const objetivo = (pid) => (items[pid] ? items[pid].salida ?? items[pid].pred ?? 0 : 0);
  const cambios = cerrarSalida({ idsProductos: ['c4', 'c104', 'c3', 'c1', 'c9'], objetivo, leidos: { c4: 18, c9: 1 }, items });
  assert.deepEqual(cambios, { c4: { plan: 20, salida: 18 }, c104: { plan: 5, salida: 5 }, c3: { plan: 4, salida: 0 }, c9: { plan: 0, salida: 1 } });
  assert.deepEqual(reabrirSalida(cambios), { c4: { salida: 20 }, c104: { salida: 5 }, c3: { salida: 4 }, c9: { salida: 0 } });
});

test('recarga: lo leído más lo anotado a mano, sin pisar lo de la planilla', () => {
  assert.equal(aManoRecarga({ recarga: 3 }), 3);
  assert.deepEqual(recargaAlDia({ leidos: { c4: 2 }, items: { c4: { recarga: 3 } } }), { c4: { recarga: 5, recQR: 2, aManoRec: 3 } });
  assert.deepEqual(recargaAlDia({ leidos: { c4: 2 }, items: { c4: { recarga: 5, recQR: 2, aManoRec: 3 } } }), {});
  assert.deepEqual(recargaAlDia({ leidos: {}, items: { c4: { recarga: 5, recQR: 2, aManoRec: 3 } } }), { c4: { recarga: 3, recQR: 0, aManoRec: 3 } });
  assert.deepEqual(recargaAlDia({ leidos: {}, items: { c4: { recarga: 3 } } }), {});
});

test('si un código se confirma después de cerrar, se corrige la salida', () => {
  const movs = [1, 2, 3].map(() => ({ tipo: 'carga', paso: 'salida', productoId: 'c4' }));
  const j = { salidaQR: true, pasos: { salida: 'x' }, items: { c4: { plan: 5, salida: 3, aMano: 1 } } };
  assert.deepEqual(recalcular(j, movs), { c4: { salida: 4 } });
  assert.deepEqual(recalcular({ ...j, items: { c4: { salida: 4, aMano: 1 } } }, movs), {});
  assert.deepEqual(recalcular({ ...j, salidaQR: false }, movs), {});
  assert.deepEqual(recalcular({ ...j, items: { c4: { plan: 5, salida: 3 }, c3: { plan: 1, salida: 1 }, c1: { salida: 2 } } }, movs), { c3: { salida: 0 } }); // el único pasó a otro camión
});

test('estados: lista confirmada y cargando no son todavía "en la calle"', () => {
  assert.equal(estado({ pasos: { lista: 'x' } }), 'lista');
  assert.equal(estado({ pasos: { lista: 'x', carga: 'x' } }), 'cargando');
  assert.equal(estado({ pasos: { lista: 'x', carga: 'x', salida: 'x' } }), 'ruta');
  assert.equal(estado({ pasos: {} }), 'borrador');
});

test('modo prueba: cargar, repetir, sacar y pasar de un camión a otro', async () => {
  const s = new StickersLocal({ datos: {}, usuario: 'prueba', persistir() {} });
  const cod = async (k) => (await s.getCodigos({ codigo: k }))[0];
  const en = async (id) => contarLeidos(await s.getMovimientos(id), 'salida');
  await s.cargar({ codigo: 'PR000001', c: await cod('PR000001'), cargaId: 'A', paso: 'salida' });
  await s.cargar({ codigo: 'PR000001', c: await cod('PR000001'), cargaId: 'A', paso: 'salida' });
  assert.deepEqual(await en('A'), { c4: 1 });
  await s.cargar({ codigo: 'PR000001', c: await cod('PR000001'), cargaId: 'B', paso: 'salida', anomalia: 'otro-camion' });
  assert.deepEqual([await en('A'), await en('B')], [{}, { c4: 1 }]);
  assert.equal((await cod('PR000001')).cargaId, 'B');
  await s.sacar(await s.getMovimientos('B'));
  assert.deepEqual(await en('B'), {});
  assert.equal((await cod('PR000001')).estado, 'EN_PLANTA');
  s.d.codigos.PR000002.estado = 'VENDIDO';
  await s.cargar({ codigo: 'PR000002', c: await cod('PR000002'), cargaId: 'B', paso: 'salida', anomalia: 'vendido' });
  assert.equal((await cod('PR000002')).estado, 'EN_CAMION');
  await s.sacar(await s.getMovimientos('B'));
  assert.equal((await cod('PR000002')).estado, 'VENDIDO');
});
