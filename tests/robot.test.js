import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { leerXlsx } from '../robot/xlsx.mjs';
import { camposDe, campoVendedor, filasDe, ErrorMobility } from '../robot/mobility.mjs';
import { Base } from '../robot/firestore.mjs';
import { Robot } from '../robot/trabajo.mjs';
import { fusionar } from '../js/store.js';

// Un .xlsx mínimo, sin comprimir
function excel(archivos) {
  const partes = []; const indice = []; let pos = 0;
  Object.entries(archivos).forEach(([nombre, texto]) => {
    const n = Buffer.from(nombre), d = Buffer.from(texto), local = Buffer.alloc(30), cen = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(n.length, 26);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt32LE(d.length, 20); cen.writeUInt16LE(n.length, 28); cen.writeUInt32LE(pos, 42);
    partes.push(local, n, d); indice.push(cen, n); pos += 30 + n.length + d.length;
  });
  const fin = Buffer.alloc(22); fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(Object.keys(archivos).length, 10); fin.writeUInt32LE(pos, 16);
  return Buffer.concat([...partes, ...indice, fin]);
}

test('lee el Excel: textos comunes, números, celdas vacías y acentos', () => {
  const filas = leerXlsx(excel({
    'xl/sharedStrings.xml': '<sst><si><t>Número</t></si><si><r><t>A &amp; </t></r><r><t>B</t></r></si></sst>',
    'xl/worksheets/sheet1.xml': '<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2"><v>5.05</v></c><c r="B2"/><c r="C2" t="inlineStr"><is><t>x</t></is></c></row></sheetData>'
  }));
  assert.deepEqual(filas, [['Número', '', 'A & B'], ['5.05', '', 'x']]);
  assert.throws(() => leerXlsx(Buffer.from('<html>no es un excel, es una página</html>')), /no es un Excel/);
});

test('las columnas se buscan por su título, en cualquier orden', () => {
  const t = [['Fecha', 'Tipo Documento', 'Cantidad', 'Número', 'Vendedor', 'Código Prod.', 'Producto', 'Otra'], ['30/12/2026', 'E-Factura', '2.00', '7', 'reparto1', '4_4', 'HIPO', 'z']];
  assert.deepEqual(filasDe(t), [{ tipo: 'E-Factura', numero: '7', fecha: '30/12/2026', vendedor: 'reparto1', codigo: '4_4', producto: 'HIPO', cantidad: '2.00' }]);
  assert.throws(() => filasDe([['Fecha']]), /falta la columna Tipo Documento/);
});

test('lee el formulario de la página y encuentra el filtro de vendedor', () => {
  const html = '<form id="otro"><input name="no" value="1"/></form><form id="f" method="post"><input type="checkbox" name="f:a_input" checked="checked" /><input type="checkbox" name="f:b_input" /><input name="f:t" type="text" value="x &amp; y" /><select name="f:s"><option value="1">a</option><option value="2" selected="selected">b</option></select><input type="hidden" name="javax.faces.ViewState" value="9:8" /></form>';
  assert.deepEqual(Object.fromEntries(camposDe(html, 'f')), { 'f:a_input': 'on', 'f:t': 'x & y', 'f:s': '2', 'javax.faces.ViewState': '9:8' });
  const th = (t, id) => '<th id="f:itemstable:' + id + 'x"><span>' + t + '</span><input id="f:itemstable:' + id + '" name="f:itemstable:' + id + '" type="text" /></th>';
  assert.equal(campoVendedor(th('Código', 'j_1') + th('Vendedor', 'j_2')), 'j_2');
  assert.throws(() => campoVendedor(th('Código', 'j_1')), /filtro de vendedor/);
});

// Base de mentira: como Firebase, no guarda si el documento cambió desde que se leyó.
function baseDe(docs) {
  return {
    docs, antesDeGuardar: null,
    async leer(col, id) { const d = docs[col + '/' + id]; return d ? { ...structuredClone(d), id } : null; },
    async buscar(col, campo, valores) { return Object.keys(docs).filter((k) => k.startsWith(col + '/') && docs[k].mobility && valores.includes(docs[k].mobility.estado)).map((k) => ({ ...structuredClone(docs[k]), id: k.split('/')[1] })); },
    async cambiar(col, id, cambios, { version } = {}) {
      if (this.antesDeGuardar) { const f = this.antesDeGuardar; this.antesDeGuardar = null; f(cambios); }
      const k = col + '/' + id, d = docs[k];
      if (version && (!d || d.version !== version)) return false;
      docs[k] = { ...fusionar(d || {}, cambios), version: (d && d.version || 0) + 1 };
      return true;
    }
  };
}
const ID = 'qr_cargas/2026-12-30_r1';
const filas = [{ tipo: 'E-Factura', numero: '1', fecha: '30/12/2026', vendedor: 'reparto1', codigo: '4_4', producto: 'HIPO', cantidad: '3.00' }];
const armar = () => baseDe({
  'qr_config/general': { version: 1, repartos: [{ id: 'r1', nombre: 'Reparto 1' }], productos: [{ id: 'c4', codigo: '4' }, { id: 'c3', codigo: '3' }] },
  [ID]: { version: 1, fecha: '2026-12-30', repartoId: 'r1', items: { c4: { salida: 5, vuelta: 2 }, c3: { salida: 1, vuelta: 1 } }, mobility: { estado: 'pedido', pedido: 'P1' } }
});

test('trae las ventas y las anota en la planilla', async () => {
  const b = armar(); const pedidos = [];
  await new Robot({ base: b, pausa: 0, bajar: async (o) => { pedidos.push(o); return filas; } }).pasada();
  const j = b.docs[ID];
  assert.deepEqual(pedidos, [{ fecha: '2026-12-30', vendedor: 'reparto1' }]);
  assert.deepEqual(j.items, { c4: { salida: 5, vuelta: 2, fact: 3 }, c3: { salida: 1, vuelta: 1, fact: 0 } });
  assert.equal(j.mobility.estado, 'listo'); assert.equal(j.mobility.documentos, 1);
  assert.ok(b.docs['qr_robot/estado'].visto);
});

test('si falla prueba tres veces y después lo avisa; con la clave mal no insiste', async () => {
  for (const [final, veces] of [[false, 3], [true, 1]]) {
    const b = armar(); let n = 0;
    await new Robot({ base: b, pausa: 0, bajar: async () => { n++; throw new ErrorMobility('Mobility no contestó a tiempo', { final }); } }).pasada();
    assert.equal(n, veces);
    assert.equal(b.docs[ID].mobility.estado, 'error'); assert.match(b.docs[ID].mobility.error, /a tiempo/);
    assert.equal(b.docs[ID].items.c4.fact, undefined);
  }
  const b = armar(); let n = 0;
  await new Robot({ base: b, pausa: 0, bajar: async () => { if (++n < 3) throw new Error('corte'); return filas; } }).pasada();
  assert.equal(b.docs[ID].mobility.estado, 'listo');
});

test('sin nada facturado no pone todo en cero: lo deja para confirmar', async () => {
  const b = armar();
  await new Robot({ base: b, pausa: 0, bajar: async () => [] }).pasada();
  assert.equal(b.docs[ID].mobility.estado, 'vacio'); assert.equal(b.docs[ID].items.c4.fact, undefined);
});

test('no pisa lo cargado a mano, ni revive una planilla borrada, ni mezcla pedidos', async () => {
  const con = async (mientras) => { const b = armar(); await new Robot({ base: b, pausa: 0, bajar: async () => { mientras(b.docs); return filas; } }).pasada(); return b.docs[ID]; };
  const mano = await con((d) => { d[ID].items.c4.fact = 9; d[ID].mobility.estado = 'a-mano'; d[ID].version++; });
  assert.equal(mano.items.c4.fact, 9); assert.equal(mano.mobility.estado, 'a-mano');
  assert.equal(await con((d) => { delete d[ID]; }), undefined);
  const otro = await con((d) => { d[ID].mobility = { estado: 'pedido', pedido: 'P2' }; d[ID].version++; });
  assert.equal(otro.mobility.estado, 'pedido'); assert.equal(otro.items.c4.fact, undefined);
});

test('si justo cambia otra cosa de la planilla, no se pierde ninguna de las dos', async () => {
  const b = armar();
  await new Robot({ base: b, pausa: 0, bajar: async () => { b.antesDeGuardar = () => { b.docs[ID].notas = 'regalo'; b.docs[ID].version++; }; return filas; } }).pasada();
  assert.equal(b.docs[ID].notas, 'regalo'); assert.equal(b.docs[ID].items.c4.fact, 3);
});

test('dos robots no hacen lo mismo dos veces, y lo que quedó colgado se retoma', async () => {
  const b = armar(); let n = 0; const bajar = async () => { n++; return filas; };
  const j = await b.leer('qr_cargas', '2026-12-30_r1');
  await Promise.all([new Robot({ base: b, pausa: 0, bajar }).atender(j), new Robot({ base: b, pausa: 0, bajar }).atender(j)]);
  assert.equal(n, 1);
  b.docs[ID].mobility = { estado: 'buscando', pedido: 'P1', empezo: new Date().toISOString() };
  await new Robot({ base: b, pausa: 0, bajar }).pasada(); assert.equal(n, 1);
  b.docs[ID].mobility.empezo = new Date(Date.now() - 20 * 60000).toISOString();
  await new Robot({ base: b, pausa: 0, bajar }).pasada(); assert.equal(n, 2);
});

test('el robot solo toca colecciones qr_ y no lleva ninguna clave escrita', async () => {
  const b = new Base('x');
  await assert.rejects(() => b.leer('cargas_jornadas', 'a'), /solo usa colecciones qr_/);
  await assert.rejects(() => b.cambiar('cargas_jornadas', 'a', {}), /solo usa colecciones qr_/);
  const dir = path.resolve(import.meta.dirname, '../robot');
  fs.readdirSync(dir).forEach((f) => {
    const t = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(t, /cargas_(config|jornadas)/, f);
    assert.doesNotMatch(t, /[\w.]+@[\w-]+\.\w+/, f); // ningún usuario
  });
});
