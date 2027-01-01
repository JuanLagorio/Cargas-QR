// El robot: queda andando en la PC de administración y, cada vez que se cierra una vuelta,
// trae las ventas de Mobility. Lo prende solo Windows (ver instalar.mjs).
//   node robot.mjs                              queda andando
//   node robot.mjs --ver 2026-12-30 reparto1    muestra lo facturado, sin guardar nada
import fs from 'node:fs';
import path from 'node:path';
import { CARPETA, leerClaves } from './claves.mjs';
import { Base } from './firestore.mjs';
import { bajarVentas } from './mobility.mjs';
import { Robot } from './trabajo.mjs';
import { sumarMobility } from '../js/mobility.js';
import { configInicial } from '../js/catalogo.js';

const REGISTRO = path.join(CARPETA, 'robot.log');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

function log(texto) {
  const linea = new Date().toLocaleString('es-UY') + '  ' + texto;
  console.log(linea);
  try {
    if (fs.existsSync(REGISTRO) && fs.statSync(REGISTRO).size > 500000) fs.renameSync(REGISTRO, REGISTRO + '.viejo');
    fs.appendFileSync(REGISTRO, linea + '\n');
  } catch (e) { /* el registro no puede frenar al robot */ }
}

const claves = leerClaves();
if (!claves) { log('Faltan las claves: abrí "Instalar robot"'); process.exit(1); }
const bajar = (o) => bajarVentas({ ...o, usuario: claves.usuario, clave: claves.clave });

if (process.argv[2] === '--ver') {
  const [fecha, vendedor] = process.argv.slice(3);
  const productos = configInicial().productos;
  const r = sumarMobility(await bajar({ fecha, vendedor }), { vendedor, productos });
  const nombre = new Map(productos.map((p) => [p.id, p.codigo + ' ' + p.nombre + ' ' + (p.medida || '')]));
  Object.entries(r.unidades).forEach(([pid, n]) => console.log(String(n).padStart(6), nombre.get(pid)));
  r.otros.forEach((o) => console.log(String(o.n).padStart(6), o.codigo, o.nombre, '(no está en el programa)'));
  console.log(r.documentos + ' documentos');
  process.exit(0);
}

log('Robot andando');
const robot = new Robot({ base: new Base(claves.permiso), bajar, log });
let avisado = '';
for (;;) {
  try {
    await robot.pasada();
    if (avisado) log('Anda de nuevo');
    avisado = '';
  } catch (e) {
    // Sin internet, o Firebase caído: se vuelve a probar. Se anota una sola vez.
    if (e.message !== avisado) log('Problema: ' + e.message);
    avisado = e.message;
    await dormir(20000);
  }
  await dormir(Number(process.env.CARGASQR_CADA) || 15000);
}
