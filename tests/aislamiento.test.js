// Regla número 1: este programa no toca nada del programa actual.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as configuracion from '../js/firebase-config.js';

const { NOMBRE_APP } = configuracion;

const raiz = path.resolve(import.meta.dirname, '..');
const archivos = [
  'index.html', 'sw.js',
  ...fs.readdirSync(path.join(raiz, 'js'), { recursive: true }).map((f) => 'js/' + String(f).replace(/\\/g, '/'))
].filter((f) => /\.(m?js|html)$/.test(f));
const leer = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');

// js/viejo.js lee el programa actual y js/ventas.js, Registro de Ventas (otro proyecto).
const SOLO_LEEN = ['js/viejo.js', 'js/ventas.js'];

test('solo se guarda en colecciones qr_', () => {
  const colecciones = Object.entries(configuracion).filter(([k]) => k.startsWith('COLECCION_'));
  assert.ok(colecciones.length >= 7);
  colecciones.forEach(([k, v]) => assert.match(v, /^qr_[a-z]+$/, k));
  // y nadie escribe el nombre a mano, salvo los dos archivos que solo leen
  archivos.filter((f) => !SOLO_LEEN.includes(f)).forEach((f) => assert.doesNotMatch(leer(f), /collection\(\s*['"`]/, f));
});

test('las colecciones del programa actual solo se nombran en js/viejo.js', () => {
  const nombran = archivos.filter((f) => /cargas_(config|jornadas)/.test(leer(f)));
  assert.deepEqual(nombran, ['js/viejo.js']);
});

test('los archivos que leen otros programas no tienen ninguna forma de escribir', () => {
  SOLO_LEEN.forEach((f) => assert.doesNotMatch(leer(f), /\.(set|update|add|delete|commit|batch|runTransaction)\s*\(/, f));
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
