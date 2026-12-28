import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codigoCarga, leerCodigoCarga, qrSVG } from '../js/qr.js';

const repartos = [{ id: 'r1' }, { id: 'rdlrj78' }];

test('el código de la hoja es solo letras mayúsculas y números', () => {
  assert.equal(codigoCarga('2026-12-29', 'r1'), 'CARGA20261229R1');
  assert.match(codigoCarga('2026-12-29', 'rdlrj78'), /^[A-Z0-9]+$/);
});

test('ida y vuelta, aunque llegue en minúsculas o con espacios', () => {
  assert.deepEqual(leerCodigoCarga(codigoCarga('2026-12-29', 'rdlrj78'), repartos), { fecha: '2026-12-29', repartoId: 'rdlrj78' });
  assert.deepEqual(leerCodigoCarga(' carga20261229r1\n', repartos), { fecha: '2026-12-29', repartoId: 'r1' });
});

test('rechaza bidones, repartos que no existen, fechas imposibles y texto suelto', () => {
  ['DS000001', 'PR000001', 'CARGA20261229R9', 'CARGA20261332R1', 'CARGA20260230R1', 'hola', '', null]
    .forEach((x) => assert.equal(leerCodigoCarga(x, repartos), null, String(x)));
});

test('el dibujo es un SVG cuadrado con borde blanco', () => {
  assert.match(qrSVG('CARGA20261229R1'), /^<svg class="qr" viewBox="0 0 (\d+) \1"/);
});
