import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vendedorDe, codigoDe, signoDe, sumarMobility, facturadoEnPlanilla, hayQuePedir, robotAnda, situacion } from '../js/mobility.js';
import { diferencia, hayFacturacion, tieneMovimiento } from '../js/calc.js';
import { unidadesDe } from '../js/bolsas.js';
import { configInicial } from '../js/catalogo.js';

const productos = [{ id: 'hipo', codigo: '4' }, { id: 'sham', codigo: '43' }, { id: 'ideal', codigo: '169' }, { id: 'bolsa', codigo: '183' }];
const fila = (tipo, numero, codigo, cantidad, vendedor = 'reparto1') => ({ tipo, numero, codigo, cantidad, vendedor, producto: 'P ' + codigo });
const sumar = (filas, vendedor = 'reparto1') => sumarMobility(filas, { vendedor, productos });

test('el reparto se reconoce por el vendedor de Mobility, y se puede corregir', () => {
  assert.equal(vendedorDe({ nombre: 'Reparto 1' }), 'reparto1');
  assert.equal(vendedorDe({ nombre: 'Reparto 4' }), 'puntadeleste/piriapolis');
  assert.equal(vendedorDe({ nombre: 'Punta del Este' }), 'puntadeleste/piriapolis');
  assert.equal(vendedorDe({ nombre: 'Reparto 5' }), 'costadeoro');
  assert.equal(vendedorDe({ nombre: 'Costa de Oro' }), 'costadeoro');
  assert.equal(vendedorDe({ nombre: 'Reparto 2', mobility: ' otro ' }), 'otro');
  assert.equal(vendedorDe(undefined), '');
});

test('código de producto: 4_4, 43_43, 169 y N/A', () => {
  assert.deepEqual(['4_4', '43_43', '169', 'N/A', '', '4_43'].map(codigoDe), ['4', '43', '169', null, null, '4_43']);
});

test('qué suma y qué resta, con los 14 tipos de documento del reporte', () => {
  const t = (base) => [base, base + ' Contingencia'];
  [...t('E-Factura'), ...t('E-Ticket')].forEach((x) => assert.equal(signoDe(x), 1, x));
  [...t('Nota de Crédito de E-Factura'), ...t('Nota de Crédito de E-Ticket')].forEach((x) => assert.equal(signoDe(x), -1, x));
  [...t('Nota de Débito de E-Factura'), ...t('Nota de Débito de E-Ticket'), ...t('E-Remito')].forEach((x) => assert.equal(signoDe(x), 0, x));
  assert.equal(signoDe('Otra cosa'), null);
});

test('una factura anulada y hecha de nuevo cuenta una sola vez', () => {
  const r = sumar([fila('E-Factura', '10', '4_4', '5.00'), fila('Nota de Crédito de E-Factura', '3', '4_4', '5.00'), fila('E-Factura', '11', '4_4', '5.00')]);
  assert.deepEqual(r.unidades, { hipo: 5 });
  assert.equal(r.documentos, 3);
});

test('redondeo, notas de débito y remitos no cuentan; otros repartos tampoco', () => {
  const r = sumar([
    fila('E-Factura', '1', '4_4', '2.00'), fila('E-Factura', '1', 'N/A', '1.00'), fila('E-Ticket', '2', '4_4', '1.00'),
    fila('Nota de Débito de E-Factura', '4', '4_4', '9.00'), fila('E-Remito', '5', '4_4', '9.00'), fila('E-Factura', '6', '4_4', '9.00', 'reparto10')
  ]);
  assert.deepEqual(r.unidades, { hipo: 3 });
  assert.deepEqual(r.otros, []);
});

test('lo que no está en la lista de productos y los documentos desconocidos se avisan', () => {
  const r = sumar([fila('E-Factura', '1', '999_999', '2.00'), fila('E-Factura', '2', '999_999', '1.00'), fila('Recibo raro', '3', '4_4', '1.00')]);
  assert.deepEqual(r.otros, [{ codigo: '999', nombre: 'P 999_999', n: 3 }]);
  assert.deepEqual(r.tiposRaros, ['Recibo raro']);
  assert.deepEqual(r.unidades, {});
});

test('la planilla queda con 0 en lo que salió y no se facturó', () => {
  const j = { items: { hipo: { salida: 5, vuelta: 1 }, sham: { pred: 3 }, ideal: { fact: 2 } } };
  assert.deepEqual(facturadoEnPlanilla(j, { hipo: 4, bolsa: 1 }), { hipo: { fact: 4 }, ideal: { fact: 0 }, bolsa: { fact: 1 } });
});

test('las bolsas se facturan por kilo y salen por paquete', () => {
  // todos los pesos de un paquete que hubo en diciembre de 2026
  [12, 11.5, 12.15, 11.3, 9.7, 11.85, 11.65, 11.9, 12.5].forEach((k) => assert.equal(unidadesDe('138', k), 1, 'grande ' + k));
  [4.6, 4.4, 5.05].forEach((k) => assert.equal(unidadesDe('183', k), 1, 'chica ' + k));
  assert.equal(unidadesDe('138', 23.4), 2); // dos paquetes en el mismo renglón
  assert.equal(unidadesDe('183', 14.1), 3);
  assert.equal(unidadesDe('138', 11500), 1); // en gramos
  assert.equal(unidadesDe('183', 9200), 2);
  assert.equal(unidadesDe('138', 3), 3); // ya eran paquetes
  assert.equal(unidadesDe('4', 12), 12); // el resto no se toca
});

test('bolsas: la anulada en gramos se va, y queda dicho cuántos kilos eran', () => {
  const r = sumar([fila('E-Factura', '1', '183', '4600.00'), fila('Nota de Crédito de E-Factura', '2', '183', '4600.00'), fila('E-Factura', '3', '183', '4.60'), fila('E-Ticket', '4', '183', '5.05')]);
  assert.deepEqual(r.unidades, { bolsa: 2 });
  assert.deepEqual(r.porKilo, [{ productoId: 'bolsa', kilos: 9.65, n: 2 }]);
  assert.equal(diferencia({ salida: 5, vuelta: 3, fact: r.unidades.bolsa }, true, true), 0);
  assert.deepEqual(sumar([fila('E-Factura', '1', '183', '4600')]).porKilo, [{ productoId: 'bolsa', kilos: 4.6, n: 1 }]);
  assert.deepEqual(sumar([fila('E-Factura', '1', '4_4', '2.00')]).porKilo, []);
});

test('la diferencia 0 no queda como −0', () => {
  assert.ok(Object.is(diferencia({ salida: 5, vuelta: 0, fact: 5 }, true, true), 0));
  assert.equal(diferencia({ salida: 5, vuelta: 0, fact: 4 }, true, true), 1);
});

test('una nota de crédito de un día anterior: el bidón vuelve y no da diferencia', () => {
  const it = { salida: 0, vuelta: 1, fact: -1 };
  assert.equal(diferencia(it, true, true), 0);
  assert.ok(tieneMovimiento({ fact: -1 })); // si no volvió, tiene que verse
});

test('cuándo se le pide al robot y qué se muestra', () => {
  const con = (mobility, mas = {}) => ({ items: {}, mobility, ...mas });
  assert.ok(hayQuePedir({ items: {} }) && hayQuePedir(con({ estado: 'error' })) && hayQuePedir(con({ estado: 'vacio' })));
  assert.ok(!hayQuePedir(con({ estado: 'pedido' })) && !hayQuePedir(con({ estado: 'listo' })) && !hayQuePedir(con({ estado: 'a-mano' })) && !hayQuePedir({ items: { a: { fact: 1 } } }));
  assert.ok(hayFacturacion(con({ estado: 'listo' })));
  const ahora = Date.parse('2027-01-01T18:00:00Z');
  const hace = (min) => new Date(ahora - min * 60000).toISOString();
  assert.ok(robotAnda(hace(3), ahora) && !robotAnda(hace(20), ahora) && !robotAnda(null, ahora));
  const s = (m, o) => situacion(con(m), { ahora, ...o });
  assert.ok(s({ estado: 'pedido' }, { visto: hace(1) }).buscando);
  assert.match(s({ estado: 'pedido' }, { visto: hace(30) }).titulo, /no contesta/);
  assert.match(s({ estado: 'pedido' }, { visto: null }).detalle, /pegalo desde Excel/);      // nunca se instaló
  assert.match(s({ estado: 'pedido' }, { visto: hace(1), conSenal: false }).detalle, /Sin señal/);
  assert.equal(s({ estado: 'error', error: 'X' }, {}).boton, 'Reintentar');
  assert.match(s({ estado: 'vacio', vendedor: 'reparto5' }, {}).detalle, /reparto5/);
  assert.equal(s(undefined, { visto: null }).boton, null);
});

test('los productos del Excel de ejemplo están en la lista del programa', () => {
  const codigos = new Set(configInicial().productos.map((p) => String(p.codigo)));
  ['104', '108', '123', '128', '14_14', '169', '179', '17_17', '183', '185', '1_1', '20_20', '21_21', '29_29', '34_34', '37_37', '3_3', '42_42', '43_43',
    '46_46', '4_4', '60_60', '63_63', '64_64', '72_72', '73_73', '839', '88_88', '89_89', '8_8', '93_93', '97_97', '99'].forEach((c) => assert.ok(codigos.has(codigoDe(c)), c));
});

test('servilletas: lo facturado con 1310 (o con el 1185 de antes) va al mismo producto, aunque la lista guardada diga 1185', () => {
  const fila = (codigo, cantidad) => ({ tipo: 'e-Ticket', numero: codigo, vendedor: 'reparto1', codigo, producto: 'Servilletas', cantidad });
  ['1185', '1310'].forEach((codigo) => {
    const r = sumarMobility([fila('1310_1310', 3), fila('1185', 2)], { vendedor: 'reparto1', productos: [{ id: 'c1185', codigo }] });
    assert.deepEqual([r.unidades, r.otros], [{ c1185: 5 }, []]);
  });
});
