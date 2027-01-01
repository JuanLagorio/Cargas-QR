import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conPaquetes, paquetes, unidadesDe, esBolsa } from '../js/bolsas.js';
import { totales } from '../js/calc.js';

test('planillas del programa actual: los gramos se ven como paquetes', () => {
  const j = { id: 'x', traida: true, pasos: { salida: 'a', vuelta: 'b', cierre: 'c' }, items: {
    c138: { pred: 12650, salida: 23300, recarga: null, vuelta: 11650 }, c183: { salida: 4600, recarga: 5050, vuelta: 0 }, c4: { salida: 12000, vuelta: 2 } } };
  const copia = structuredClone(j);
  const r = conPaquetes(j);
  assert.deepEqual(r.items.c138, { pred: 1, salida: 2, recarga: null, vuelta: 1 });
  assert.deepEqual(r.items.c183, { salida: 1, recarga: 1, vuelta: 0 });
  assert.deepEqual(r.items.c4, { salida: 12000, vuelta: 2 }); // el resto no se toca
  assert.deepEqual(j, copia); // y lo guardado tampoco
  assert.equal(totales(conPaquetes({ ...j, items: { c138: j.items.c138, c183: j.items.c183 } })).vendido, 3);
});

test('del programa actual también viene el peso redondeado: 5 (kilos) es un paquete chico', () => {
  const de = (items, mas) => conPaquetes({ items, ...mas }).items;
  assert.equal(de({ c183: { salida: 5 } }, { traida: true }).c183.salida, 1);
  assert.equal(de({ c138: { salida: 12 } }, { origen: 'importado' }).c138.salida, 1);
  assert.equal(de({ c183: { salida: 5 } }, {}).c183.salida, 5); // acá son paquetes
});

test('leer dos veces la misma planilla da lo mismo', () => {
  const j = { items: { c138: { salida: 11500, vuelta: 0 } } };
  assert.deepEqual(conPaquetes(conPaquetes(j)), conPaquetes(j));
  assert.equal(conPaquetes(null), null);
  const sin = { items: { c4: { salida: 1 } } };
  assert.equal(conPaquetes(sin), sin);
});

test('en la planilla se puede escribir paquetes o el peso', () => {
  assert.deepEqual([1, 2, 12, 0, null].map((n) => paquetes('c138', n)), [1, 2, 12, 0, null]);
  assert.deepEqual([11500, 11.65, 23.3, 23300, 5000].map((n) => paquetes('c138', n)), [1, 1, 2, 2, 1]);
  assert.deepEqual([4600, 5.05, 9200].map((n) => paquetes('c183', n)), [1, 1, 2]);
  assert.equal(paquetes('c4', 11500), 11500);
  assert.equal(unidadesDe('138', 5000), 1); // cinco kilos en gramos, no cinco paquetes
  assert.ok(esBolsa('c183') && !esBolsa('c18') && !esBolsa('c1380'));
});
