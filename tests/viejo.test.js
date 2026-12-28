import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepararTraida, juntarConfig, leerProgramaActual } from '../js/viejo.js';
import { configInicial } from '../js/catalogo.js';

const cerrada = { salida: 'x', vuelta: 'x', cierre: 'x' };
const j = (id, pasos, mas = {}) => ({ id, fecha: id.slice(0, 10), repartoId: id.slice(11), pasos, items: { c1: { salida: 5 } }, ...mas });

test('trae solo las cerradas y separa las que ya están', () => {
  const viejo = { config: {}, jornadas: [j('2026-12-01_r1', cerrada), j('2026-12-02_r1', cerrada), j('2026-12-03_r1', { salida: 'x' }), j('2026-12-04_r1', {})] };
  const p = prepararTraida(viejo, ['2026-12-02_r1']);
  assert.deepEqual(p.nuevas.map((x) => x.id), ['2026-12-01_r1']);
  assert.deepEqual(p.repetidas.map((x) => x.id), ['2026-12-02_r1']);
  assert.equal(p.sinCerrar, 2);
});

test('la copia queda marcada, sin la firma de guardado de allá, y no toca el original', () => {
  const original = j('2026-12-01_r1', cerrada, { actualizado: { seconds: 1 }, actualizadoPor: 'a@b.c', notas: 'hola' });
  const [c] = prepararTraida({ jornadas: [original] }, []).nuevas;
  assert.equal(c.traida, true);
  assert.equal(c.notas, 'hola');
  assert.ok(!('actualizado' in c) && !('actualizadoPor' in c));
  assert.ok('actualizado' in original && !('traida' in original));
});

test('productos y repartos: manda el programa actual y se conserva lo que solo está acá', () => {
  const propia = configInicial();
  propia.productos[0] = { ...propia.productos[0], nombre: 'Nombre viejo', letra: 'S' };
  propia.productos.push({ id: 'soloaca', nombre: 'Solo acá', activo: true });
  const vieja = configInicial();
  vieja.productos[0] = { ...vieja.productos[0], nombre: 'Nombre nuevo' };
  vieja.productos.push({ id: 'deallá', nombre: 'De allá', activo: true });
  vieja.repartos.push({ id: 'rdlrj78', nombre: 'Reparto 4', activo: true });
  const c = juntarConfig(propia, vieja);
  assert.equal(c.productos[0].nombre, 'Nombre nuevo');
  assert.equal(c.productos[0].letra, 'S');
  assert.deepEqual(c.productos.slice(-2).map((p) => p.id), ['deallá', 'soloaca']);
  assert.ok(c.repartos.some((r) => r.id === 'rdlrj78'));
});

test('los ajustes de la predicción se copian la primera vez y después se respetan los de acá', () => {
  const vieja = { ...configInicial(), prediccion: { semanas: 6, margen: 10, minMuestras: 2 } };
  assert.equal(juntarConfig(configInicial(), vieja).prediccion.semanas, 6);
  const despues = { ...configInicial(), traido: '2026-12-28T10:00:00Z' };
  assert.equal(juntarConfig(despues, vieja).prediccion.semanas, 8);
});

test('lee del servidor, no de la copia del equipo', async () => {
  const pedidos = [];
  const db = { collection: (c) => ({
    doc: (d) => ({ get: async (o) => { pedidos.push([c + '/' + d, o]); return { exists: true, data: () => ({ a: 1 }) }; } }),
    get: async (o) => { pedidos.push([c, o]); return { docs: [{ id: 'x', data: () => ({ fecha: 'f' }) }] }; }
  }) };
  assert.deepEqual(await leerProgramaActual(db), { config: { a: 1 }, jornadas: [{ fecha: 'f', id: 'x' }] });
  assert.ok(pedidos.length === 2 && pedidos.every(([, o]) => o.source === 'server'));
});
