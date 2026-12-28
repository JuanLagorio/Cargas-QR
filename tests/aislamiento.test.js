// Regla número 1: este programa no toca nada del programa actual.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { COLECCION_CONFIG, COLECCION_JORNADAS, NOMBRE_APP } from '../js/firebase-config.js';

const raiz = path.resolve(import.meta.dirname, '..');
const archivos = [
  'index.html', 'sw.js',
  ...fs.readdirSync(path.join(raiz, 'js'), { recursive: true }).map((f) => 'js/' + String(f).replace(/\\/g, '/'))
].filter((f) => /\.(m?js|html)$/.test(f));
const leer = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');

test('solo se guarda en colecciones qr_', () => {
  assert.match(COLECCION_CONFIG, /^qr_/);
  assert.match(COLECCION_JORNADAS, /^qr_/);
});

test('las colecciones del programa actual solo se nombran en js/viejo.js', () => {
  const nombran = archivos.filter((f) => /cargas_(config|jornadas)/.test(leer(f)));
  assert.deepEqual(nombran, ['js/viejo.js']);
});

test('js/viejo.js no tiene ninguna forma de escribir', () => {
  assert.doesNotMatch(leer('js/viejo.js'), /\.(set|update|add|delete|commit|batch|runTransaction)\s*\(/);
});

test('sesión, datos y ajustes del navegador separados de los del programa actual', () => {
  assert.equal(NOMBRE_APP, 'qr');
  archivos.forEach((f) => {
    const t = leer(f);
    assert.doesNotMatch(t, /donasol_cargas_/, f);                       // claves de localStorage de Cargas
    assert.doesNotMatch(t, /firebase\.(auth|firestore)\(\)/, f);        // la app [DEFAULT] es la de Cargas
    assert.doesNotMatch(t, /initializeApp\([^,()]*\)/, f);
  });
  assert.doesNotMatch(leer('sw.js'), /caches\.\w+\(/);                  // "caches" es compartido
});

test('la copia sin internet incluye todos los archivos del programa', () => {
  const sw = leer('sw.js');
  archivos.filter((f) => f.startsWith('js/')).forEach((f) => assert.ok(sw.includes("'" + f + "'"), f + ' falta en sw.js'));
});
