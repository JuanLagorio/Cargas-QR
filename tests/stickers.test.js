import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatoCodigo, leerCodigo, completarCodigo, esDePrueba, limpiarLetra, opcionesLote, armarImpresion, MAX_POR_VEZ
} from '../js/codigos.js';
import { StickersLocal } from '../js/store-stickers.js';
import { productosIniciales, llevaSticker } from '../js/catalogo.js';
import { disponerSticker, pdfStickers, pdfPrueba, pdfHojaComun } from '../js/sticker.js';
import { anchoTexto } from '../js/pdf.js';
import { completarConfig } from '../js/store.js';
import { juntarConfig } from '../js/viejo.js';
import { tramosQR } from '../js/qr.js';

const hipo = { id: 'c4', codigo: '4' };
const pedido = (x = {}) => ({ id: 'i1', producto: hipo, nombre: 'Hipoclorito 10L', letra: 'HI', numero: 125, continua: false, elaboracion: '2026-12-28', cantidad: 3, ...x });
const nuevo = () => {
  const store = { datos: {}, usuario: 'prueba', persistir() {} };
  return new StickersLocal(store);
};

test('códigos: las letras del producto y 6 números; no se confunden con un lote ni con la hoja', () => {
  assert.equal(formatoCodigo('HI', 1), 'HI000001');
  assert.equal(leerCodigo(' hi000123\n'), 'HI000123');
  assert.equal(leerCodigo('DS000001'), 'DS000001'); // si quedó alguno de la primera versión, se lee
  ['HI125', 'HI99999', 'HI000000', 'HI0000001', 'CARGA20261229R1', 'HI', 'PRUEBA', '', null].forEach((x) => assert.equal(leerCodigo(x), null, String(x)));
  assert.equal(completarCodigo('hi 123'), 'HI000123');
  assert.equal(completarCodigo('pr7'), 'PR000007');
  ['123', 'HI', 'HI0', 'HOLA'].forEach((x) => assert.equal(completarCodigo(x), null, x));
  assert.deepEqual(['PR000035', 'HI900001', 'HI899999', 'HI000001'].map(esDePrueba), [true, true, false, false]);
});

test('todos los productos pueden llevar sticker, menos los envases', () => {
  const sin = productosIniciales().filter((p) => !llevaSticker(p));
  assert.deepEqual(sin.map((p) => p.codigo), ['18']);
  assert.equal(llevaSticker({ nombre: 'Paños', sticker: false }), false);
  assert.equal(llevaSticker({ nombre: 'Envases', sticker: true }), true);
});

test('traer los datos del programa actual no pierde lo elegido acá', () => {
  const propia = completarConfig(null);
  propia.productos.find((p) => p.id === 'c37').sticker = false;
  propia.etiqueta = { diametro: 40, dx: 1, dy: 0 };
  const junta = completarConfig(juntarConfig(propia, completarConfig(null)));
  assert.equal(junta.productos.find((p) => p.id === 'c37').sticker, false);
  assert.deepEqual(junta.etiqueta, { diametro: 40, dx: 1, dy: 0 });
});

test('lote: sugiere el siguiente y seguir con el último', () => {
  assert.equal(opcionesLote(null), null);
  assert.equal(opcionesLote({ corto: 'x' }), null);
  assert.equal(opcionesLote({ letra: 'H', ultimo: 3 }), null); // son dos letras
  const o = opcionesLote({ letra: 'HI', ultimo: 125, elaboracion: '2026-12-20' });
  assert.equal(o.nuevo.nombre, 'HI126');
  assert.equal(o.seguir.nombre, 'HI125');
  assert.equal(o.seguir.elaboracion, '2026-12-20');
  assert.equal(opcionesLote({ letra: 'HI', ultimo: 0 }).seguir, null);
  assert.equal(limpiarLetra(' h1i '), 'HI');
  assert.equal(limpiarLetra('ñu'), 'U'); // la Ñ no entra en este QR
});

test('imprimir asigna: códigos seguidos, EN_PLANTA, con su lote y su historial', () => {
  const a = armarImpresion({ pedido: pedido(), ultimoCodigo: 41, lote: null, usuario: 'u', ahora: '2026-12-28T10:00:00.000Z' });
  assert.deepEqual(a.codigos.map((c) => c.codigo), ['HI000042', 'HI000043', 'HI000044']);
  assert.ok(a.codigos.every((c) => c.estado === 'EN_PLANTA' && c.lote === 'HI125' && c.productoCodigo === '4'));
  assert.deepEqual(a.movimientos.map((m) => m.id), ['HI000042_impresion', 'HI000043_impresion', 'HI000044_impresion']);
  assert.equal(a.ultimoCodigo, 44);
  assert.equal(a.lote.ultimo, 125);
  assert.ok(MAX_POR_VEZ * 2 + 3 <= 500);
});

test('no deja cantidades raras ni un lote que ya cambió en otro equipo', () => {
  const armar = (p, lote) => () => armarImpresion({ pedido: pedido(p), ultimoCodigo: 0, lote, usuario: 'u', ahora: '2026-12-28T10:00:00.000Z' });
  [0, -1, 1.5, MAX_POR_VEZ + 1, NaN].forEach((cantidad) => assert.throws(armar({ cantidad }), { code: 'cantidad' }));
  ['', 'H', 'DS', 'PR'].forEach((letra) => assert.throws(armar({ letra }), { code: 'lote' }));
  assert.throws(armar({ numero: 100000 }), { code: 'lote' }); // con seis números parecería un código
  const conUltimo = (ultimoCodigo, prueba) => () => armarImpresion({ pedido: pedido(), ultimoCodigo, lote: null, prueba, usuario: 'u', ahora: '2026-12-28T10:00:00.000Z' });
  assert.throws(conUltimo(899998, false), { code: 'contador' }); // los de verdad nunca llegan a los de prueba
  assert.throws(armar({ numero: 126 }, { letra: 'HI', ultimo: 126 }), { code: 'lote-cambio' });
  assert.throws(armar({ numero: 125, continua: true }, { letra: 'HI', ultimo: 126 }), { code: 'lote-cambio' });
  assert.doesNotThrow(armar({ numero: 126, continua: true }, { letra: 'HI', ultimo: 126 }));
  assert.doesNotThrow(armar({ numero: 127 }, { letra: 'HI', ultimo: 126 }));
});

test('modo prueba: letras del producto desde 900001, y no repite aunque se toque dos veces', async () => {
  const s = nuevo();
  const i1 = await s.crear(pedido());
  assert.deepEqual([i1.desde, i1.hasta], ['HI900001', 'HI900003']);
  const otraVez = await s.crear(pedido());
  assert.equal(otraVez.desde, 'HI900001');
  assert.equal((await s.getImpresiones()).filter((i) => i.lote === 'HI125').length, 1);
  const i2 = await s.crear(pedido({ id: 'i2', continua: true, cantidad: 2 }));
  assert.equal(i2.desde, 'HI900004');
  // cada par de letras lleva su cuenta, y dos productos con las mismas letras comparten la cuenta
  const otro = (x) => s.crear(pedido({ producto: { id: x.id, codigo: '1' }, numero: 1, cantidad: 1, ...x, id: 'i-' + x.id }));
  assert.equal((await otro({ id: 'c1', letra: 'SH' })).desde, 'SH900001');
  assert.equal((await otro({ id: 'c8', letra: 'SH' })).desde, 'SH900002');
  assert.equal((await s.getCodigos({ lote: 'HI125' })).length, 5);
});

test('modo prueba: los 35 PR que ya están en papel existen, en planta', async () => {
  const s = nuevo();
  const cs = (await Promise.all((await s.getImpresiones()).map((i) => s.getCodigos({ impresionId: i.id })))).flat();
  assert.equal(cs.length, 35);
  assert.equal(new Set(cs.map((c) => c.codigo)).size, 35);
  assert.ok(cs.every((c) => c.estado === 'EN_PLANTA' && c.codigo <= 'PR000035'));
  assert.deepEqual(await s.getLotes(), {}); // sin inventar letras de lote
});

test('anular: solo lo que está en planta, y queda en el historial', async () => {
  const s = nuevo();
  await s.crear(pedido());
  s.d.codigos.HI900002.estado = 'EN_CAMION';
  assert.deepEqual(await s.anular(['HI900001', 'HI900002', 'HI999999']), ['HI900001']);
  assert.equal((await s.getCodigos({ codigo: 'HI900001' }))[0].estado, 'ANULADO');
  assert.equal((await s.getCodigos({ codigo: 'HI900002' }))[0].estado, 'EN_CAMION');
  assert.ok(s.d.movimientos.HI900001_anulacion);
  assert.deepEqual(await s.anular(['HI900001']), []);
});

test('guardar la letra no borra el resto del lote', async () => {
  const s = nuevo();
  await s.crear(pedido());
  await s.guardarLotes({ c4: { corto: 'Hipo 10' } });
  assert.deepEqual((await s.getLotes()).c4, { letra: 'HI', ultimo: 125, elaboracion: '2026-12-28', corto: 'Hipo 10' });
});

test('sticker: todo entra en el círculo y nada pisa el QR, con cualquier producto y medida', () => {
  const nombres = productosIniciales().map((p) => p.nombre + (p.medida ? ' ' + p.medida : ''));
  [25, 30, 35, 40, 50].forEach((diametro) => nombres.forEach((nombre) => {
    const s = disponerSticker({ codigo: 'HI000123', nombre, lote: 'WM12500', elaboracion: '2026-12-28' }, { diametro, dx: 0, dy: 0 });
    const c = diametro / 2;
    const qr = { x1: Math.min(...s.rects.map((r) => r.x)), x2: Math.max(...s.rects.map((r) => r.x + r.w)), y1: Math.min(...s.rects.map((r) => r.y)), y2: Math.max(...s.rects.map((r) => r.y + r.h)) };
    s.textos.forEach((t) => {
      const w = anchoTexto(t.t) * t.tam / 2;
      const x1 = t.x - w, x2 = t.x + w, y1 = t.y - 0.72 * t.tam, y2 = t.y;
      [[x1, y1], [x2, y1], [x1, y2], [x2, y2]].forEach(([x, y]) =>
        assert.ok(Math.hypot(x - c, y - c) <= c - 0.5, diametro + ' mm, se sale: ' + t.t + ' (' + nombre + ')'));
      assert.ok(x2 < qr.x1 || x1 > qr.x2 || y2 < qr.y1 || y1 > qr.y2, 'pisa el QR: ' + t.t);
    });
  }));
});

test('sticker de 35 mm: cada cuadradito del QR son 5 puntos justos de la impresora', () => {
  const s = disponerSticker({ codigo: 'HI000123', nombre: 'Hipoclorito 10L', lote: 'HI125', elaboracion: '2026-12-28' }, { diametro: 35, dx: 0, dy: 0 });
  assert.equal(tramosQR('HI000123', 'H').n, 21);
  s.rects.forEach((r) => [r.x, r.y, r.w, r.h].forEach((v) => assert.ok(Math.abs(v * 8 - Math.round(v * 8)) < 1e-6, String(v))));
  assert.equal(Math.min(...s.rects.map((r) => r.h)), 0.625);
});

test('sticker: el lote va grande y el código chico, enteros', () => {
  const s = disponerSticker({ codigo: 'HI000123', nombre: 'Hipoclorito 10L', lote: 'HI25', elaboracion: '2026-12-28' }, { diametro: 35, dx: 0, dy: 0 });
  const tam = (t) => s.textos.find((x) => x.t === t).tam;
  assert.ok(tam('Lote HI25') >= 3.5 && tam('Lote HI25') > 1.5 * tam('000123'));
  assert.ok(tam('HI') >= 1.9 && tam('000123') >= 1.9); // se tiene que poder leer para escribirlo a mano
});

test('PDF: una página por sticker, del tamaño justo, con el índice bien armado', () => {
  const codigos = ['HI000001', 'HI000002'].map((codigo) => ({ codigo, nombre: 'Multiuso Cítrico (½L)', lote: 'M1', elaboracion: '2026-12-28' }));
  const t = Buffer.from(pdfStickers(codigos, { diametro: 35, dx: 0, dy: 0 }, 'Prueba')).toString('latin1');
  assert.equal(t.match(/\/Type \/Page /g).length, 2);
  assert.match(t, /MediaBox \[0 0 99\.2126 99\.2126\]/);
  assert.match(t, /\\\(½L\\\)/);
  const desde = Number(t.match(/startxref\n(\d+)/)[1]);
  assert.equal(t.slice(desde, desde + 4), 'xref');
  [...t.slice(desde).matchAll(/(\d{10}) 00000 n/g)].forEach((m, i) =>
    assert.ok(t.startsWith((i + 1) + ' 0 obj', Number(m[1])), 'objeto ' + (i + 1)));
  const hoja = Buffer.from(pdfHojaComun(Array.from({ length: 36 }, (_, i) => ({ ...codigos[0], codigo: formatoCodigo('HI', i + 1) })), { diametro: 35, dx: 0, dy: 0 }, 'x')).toString('latin1');
  assert.equal(hoja.match(/\/Type \/Page /g).length, 2); // 35 por hoja A4
  assert.match(Buffer.from(pdfPrueba({ diametro: 35, dx: 0, dy: 0 })).toString('latin1'), /PRUEBA/);
});
