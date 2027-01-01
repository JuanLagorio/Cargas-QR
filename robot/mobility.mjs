// Entra a Mobility y baja el reporte "Productos por items" de un día y un vendedor.
// Hace los mismos pedidos que hace la página al tildar, filtrar y exportar, de a uno y
// esperando cada respuesta. No abre ningún navegador y en Mobility solo lee.
import { leerXlsx } from './xlsx.mjs';

const BASE = 'https://mobilitysol.com:20443/mobility-sfe/';
const REPORTE = BASE + 'ui/workingday/documentItemsList.xhtml';
const COLUMNAS = ['colTipoDoc', 'colNumero', 'colFecha', 'colVendedor', 'colCodigoProd', 'colNombreProd', 'colCantidad'];
const ESPERA = 90000; // Mobility es lento: cada pedido puede tardar

// final: no sirve reintentar (la clave está mal)
export class ErrorMobility extends Error {
  constructor(mensaje, { final = false } = {}) { super(mensaje); this.final = final; }
}

const limpiar = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const atributo = (tag, n) => { const m = tag.match(new RegExp('\\s' + n + '="([^"]*)"')); return m ? limpiar(m[1]) : null; };
const dos = (n) => String(n).padStart(2, '0');
const aFecha = (iso, mas = 0) => { const [a, m, d] = iso.split('-').map(Number); const f = new Date(Date.UTC(a, m - 1, d + mas)); return dos(f.getUTCDate()) + '/' + dos(f.getUTCMonth() + 1) + '/' + f.getUTCFullYear(); };

// Campos de un formulario con el valor que tienen ahora
export function camposDe(html, formId) {
  const ini = html.search(new RegExp('<form\\b[^>]*\\sid="' + formId + '"'));
  if (ini < 0) throw new ErrorMobility('La página del reporte cambió (no está el formulario)');
  const form = html.slice(ini, html.indexOf('</form>', ini));
  const campos = new Map();
  for (const m of form.matchAll(/<input\b[^>]*>|<select\b[^>]*>[\s\S]*?<\/select>/g)) {
    const tag = m[0].slice(0, m[0].indexOf('>') + 1);
    const nombre = atributo(tag, 'name');
    if (!nombre) continue;
    if (tag.startsWith('<select')) {
      const ops = [...m[0].matchAll(/<option\b[^>]*>/g)].map((o) => o[0]);
      const op = ops.find((o) => /\sselected/.test(o)) || ops[0];
      campos.set(nombre, op ? atributo(op, 'value') || '' : '');
    } else if (atributo(tag, 'type') === 'checkbox') {
      if (/\schecked/.test(tag)) campos.set(nombre, 'on');
    } else campos.set(nombre, atributo(tag, 'value') || '');
  }
  return campos;
}

class Sesion {
  constructor(log) { this.galletas = new Map(); this.log = log || (() => {}); }

  async pedir(url, { cuerpo, ajax = false } = {}) {
    for (let salto = 0; salto < 6; salto++) {
      let r;
      try {
        r = await fetch(url, {
          method: cuerpo ? 'POST' : 'GET', redirect: 'manual', signal: AbortSignal.timeout(ESPERA),
          headers: {
            Cookie: [...this.galletas].map(([k, v]) => k + '=' + v).join('; '),
            ...(cuerpo ? { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' } : {}),
            ...(ajax ? { 'Faces-Request': 'partial/ajax', 'X-Requested-With': 'XMLHttpRequest' } : {})
          },
          body: cuerpo && new URLSearchParams([...cuerpo]).toString()
        });
      } catch (e) {
        throw new ErrorMobility(e.name === 'TimeoutError' ? 'Mobility no contestó a tiempo' : 'No se pudo conectar con Mobility');
      }
      (r.headers.getSetCookie() || []).forEach((g) => { const [k, v] = g.split(';')[0].split(/=(.*)/s); this.galletas.set(k.trim(), v); });
      const ir = r.headers.get('location');
      if (r.status >= 300 && r.status < 400 && ir) { await r.arrayBuffer(); url = new URL(ir, url).href; cuerpo = null; ajax = false; continue; }
      if (r.status >= 400) throw new ErrorMobility('Mobility contestó con error ' + r.status);
      return { url, tipo: r.headers.get('content-type') || '', datos: Buffer.from(await r.arrayBuffer()) };
    }
    throw new ErrorMobility('Mobility no deja abrir la página');
  }

  async entrar(usuario, clave) {
    const inicio = (await this.pedir(BASE + 'index.xhtml')).datos.toString('utf8');
    const form = (inicio.match(/<form\b[^>]*\sid="login"[^>]*>/) || [])[0];
    if (!form) throw new ErrorMobility('La página de entrada de Mobility cambió');
    const campos = camposDe(inicio, 'login');
    campos.delete('rememberMe');
    campos.set('j_username', usuario).set('j_password', clave).set('submit', '');
    try {
      await this.pedir(new URL(atributo(form, 'action'), BASE).href, { cuerpo: campos });
    } catch (e) { // con un usuario que no existe contesta error 500
      throw /error 500/.test(e.message) ? new ErrorMobility('Mobility no dejó entrar: revisá el usuario y la clave') : e;
    }
  }

  // Después de entrar a veces sale "Ups, algo salió mal": no molesta, porque se va directo
  // a la dirección del reporte.
  async abrirReporte() {
    const html = (await this.pedir(REPORTE)).datos.toString('utf8');
    if (/id="j_password"/.test(html)) throw new ErrorMobility('Mobility no aceptó el usuario o la clave', { final: true });
    const m = html.match(/\sid="([^":]+):colVendedor_input"/);
    if (!m) throw new ErrorMobility('La página del reporte de Mobility cambió');
    this.form = m[1];
    this.campos = camposDe(html, this.form);
    this.tomarEstado(html);
    const excel = html.match(/mojarra\.jsfcljs\([^{]*\{'([^']+)':'[^']+'\}[^>]*><img\b[^>]*title="Exportar/);
    if (!excel) throw new ErrorMobility('No está el botón de Excel en el reporte');
    this.excel = excel[1];
  }

  tomarEstado(html) {
    const m = html.match(/name="javax\.faces\.ViewState"[^>]*\svalue="([^"]+)"/) || html.match(/<update id="[^"]*javax\.faces\.ViewState[^"]*"><!\[CDATA\[([\s\S]*?)\]\]>/);
    if (m) this.campos.set('javax.faces.ViewState', limpiar(m[1]));
  }

  id(parte) { return this.form + ':' + parte; }

  async accion(origen, actualiza, extra) {
    const cuerpo = new Map([
      ['javax.faces.partial.ajax', 'true'], ['javax.faces.source', origen], ['javax.faces.partial.execute', origen],
      ['javax.faces.partial.render', actualiza], ...Object.entries(extra), [this.form, this.form], ...this.campos
    ]);
    const xml = (await this.pedir(REPORTE, { cuerpo, ajax: true })).datos.toString('utf8');
    if (!/<partial-response/.test(xml) || /<error>|<redirect /.test(xml)) throw new ErrorMobility('Mobility no aceptó un paso del reporte');
    this.tomarEstado(xml);
    return xml;
  }

  async tildar(col) {
    this.campos.set(this.id(col + '_input'), 'on');
    return this.accion(this.id(col), this.id('columnas') + ' ' + this.id('itemstable'), { 'javax.faces.behavior.event': 'valueChange', 'javax.faces.partial.event': 'change' });
  }

  async filtrar() {
    const t = this.id('itemstable');
    return this.accion(t, t, { [t]: t, [t + '_filtering']: 'true', [t + '_encodeFeature']: 'true' });
  }

  async poner(parte, valor, evento) {
    const campo = this.id('itemstable:' + parte);
    this.campos.set(evento === 'change' ? campo + '_input' : campo, valor);
    return this.accion(campo, this.id('itemstable'), { 'javax.faces.behavior.event': evento, 'javax.faces.partial.event': 'change' });
  }

  async bajarExcel() {
    const r = await this.pedir(REPORTE, { cuerpo: new Map([[this.form, this.form], ...this.campos, [this.excel, this.excel]]) });
    if (r.datos.subarray(0, 2).toString() !== 'PK') throw new ErrorMobility('Mobility no entregó el Excel');
    return r.datos;
  }
}

// El campo para filtrar por vendedor no tiene un nombre fijo: se busca por su título.
export function campoVendedor(xml) {
  const th = [...xml.matchAll(/<th\b[^>]*>[\s\S]*?<\/th>/g)].map((m) => m[0]).find((x) => />\s*Vendedor\s*</.test(x));
  const m = th && th.match(/<input\b[^>]*\sid="[^"]*:itemstable:([^":]+)"[^>]*type="text"/);
  if (!m) throw new ErrorMobility('No está el filtro de vendedor en el reporte');
  return m[1];
}

// Filas del reporte: [{ tipo, numero, fecha, vendedor, codigo, producto, cantidad }]
export function filasDe(tabla) {
  const titulos = { tipo: 'Tipo Documento', numero: 'Número', fecha: 'Fecha', vendedor: 'Vendedor', codigo: 'Código Prod.', producto: 'Producto', cantidad: 'Cantidad' };
  const cab = (tabla[0] || []).map((x) => x.trim());
  const pos = Object.entries(titulos).map(([k, t]) => {
    const i = cab.indexOf(t);
    if (i < 0) throw new ErrorMobility('Al Excel de Mobility le falta la columna ' + t);
    return [k, i];
  });
  return tabla.slice(1).filter((f) => f.some(Boolean)).map((f) => Object.fromEntries(pos.map(([k, i]) => [k, String(f[i] ?? '').trim()])));
}

// vendedor: null = todos
export async function bajarVentas({ usuario, clave, fecha, vendedor = null, log }) {
  const s = new Sesion(log);
  await s.entrar(usuario, clave);
  await s.abrirReporte();
  s.log('reporte abierto');
  let xml = '';
  for (const c of COLUMNAS) if (!s.campos.has(s.id(c + '_input'))) xml = await s.tildar(c);
  // En Mobility el "hasta" no incluye ese día: se pide hasta el siguiente. Va primero.
  await s.poner('cal2', aFecha(fecha, 1), 'change');
  await s.poner('cal1', aFecha(fecha), 'change');
  if (vendedor) await s.poner(campoVendedor(xml), vendedor, 'valueChange');
  await s.filtrar();
  s.log('filtrado');
  const filas = filasDe(leerXlsx(await s.bajarExcel()));
  s.log(filas.length + ' filas');
  // Por las dudas: si el filtro no se hubiera aplicado, no se puede mezclar otro día.
  const dia = aFecha(fecha);
  if (filas.some((f) => !f.fecha.startsWith(dia))) throw new ErrorMobility('Mobility devolvió ventas de otro día');
  return filas;
}
