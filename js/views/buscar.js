// ── Buscar un bidón o un lote: dónde está y qué le pasó ────────────────────
import { esc, fechaCorta, capitalizar, plural, aISO } from '../util.js';
import { ESTADOS_CODIGO } from '../codigos.js';
import { leerBusqueda, historia, repartirLote, partesCarga } from '../rastreo.js';
import { escucharLector } from '../lector.js';
import { abrirCamara, errorCamara } from '../camara.js';
import { ico, toast, pildora } from '../ui.js';
import { hora } from './lectura.js';

const fechaPapel = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
// "Mié 30/12" y, si no es de este año, "Mié 30/12/2026"
const dia = (iso) => capitalizar(fechaCorta(iso)) + (iso.slice(0, 4) === aISO(new Date()).slice(0, 4) ? '' : '/' + iso.slice(0, 4));

export async function render({ app, main, params, sigueVigente }) {
  const datos = app.store.stickers;
  const q = params.q ? params.q.toUpperCase() : '';
  let camara = null;

  main.innerHTML = '<div class="vista buscar">' +
    '<div class="encabezado"><div><a class="volver" href="#/panel">' + ico('atras') + 'Panel</a><h1>Buscar un bidón o un lote</h1>' +
      '<p class="sub">Escribí el código (HI000123) o el lote (HI12), o leé el sticker.</p></div></div>' +
    '<form class="form-linea" id="bu-form"><div class="buscador">' + ico('buscar') +
      '<input type="search" id="bu-texto" placeholder="HI000123 o HI12" aria-label="Código o lote" autocomplete="off" autocapitalize="characters" spellcheck="false" value="' + esc(q) + '" /></div>' +
      '<button class="btn btn-primario">Buscar</button>' +
      '<button type="button" class="btn btn-sec" id="bu-camara">' + ico('camara') + '<span>Usar la cámara</span></button></form>' +
    '<div class="sa-video" id="bu-video" hidden><video playsinline muted></video></div>' +
    '<div id="bu-res"></div></div>';
  const $ = (s) => main.querySelector(s);

  function buscar(texto) {
    const b = leerBusqueda(texto);
    if (!b) { toast('Son dos letras y el número: HI000123 es un bidón, HI12 es un lote', 'mal'); return; }
    const ir = '#/buscar/' + (b.lote || b.codigo);
    if (location.hash === ir) pintar(b); else location.hash = ir;
  }

  // ── Piezas ─────────────────────────────────────────────────────────────
  // Camión y día de una carga, con link a su planilla.
  function carga(cargaId, { link = true } = {}) {
    const { fecha, repartoId } = partesCarga(cargaId);
    const j = app.cache.get(cargaId);
    const camion = j && j.datos && j.datos.camion;
    const t = esc(app.reparto(repartoId).nombre) + (camion ? ' (camión ' + esc(camion) + ')' : '') + ' · ' + esc(dia(fecha));
    return link ? '<a class="enlace" href="#/j/' + fecha + '/' + encodeURIComponent(repartoId) + '">' + t + '</a>' : t;
  }
  // Si la vuelta se contó sin leer, los bidones siguen figurando en el camión.
  function sinLeer(cargaId) {
    const j = app.cache.get(cargaId);
    return !!(j && j.pasos && (j.pasos.vuelta || j.pasos.cierre) && !j.vueltaQR);
  }
  const AVISO_SIN_LEER = 'La vuelta de ese camión se contó sin leer los QR: no se sabe si volvió o se vendió.';
  const estadoHtml = (c) => { const e = ESTADOS_CODIGO[c.estado]; return pildora(e.label, e.tono, e.icono); };

  function dondeEsta(c) {
    if (c.estado === 'ANULADO') return 'Se anuló el ' + esc(dia(aISO(new Date(c.cuando)))) + '. Si alguien lo lee, avisa.';
    if (c.estado === 'EN_CAMION') return 'Está en ' + carga(c.cargaId) + '.' + (sinLeer(c.cargaId) ? ' ' + AVISO_SIN_LEER : '');
    if (c.estado === 'VENDIDO') return 'Salió en ' + carga(c.cargaId) + ' y no volvió.';
    return c.cargaId ? 'Volvió de ' + carga(c.cargaId) + '.' : 'Todavía no salió en ningún camión.';
  }

  const PASOS = {
    impresion: ['imprimir', () => 'Se imprimió el sticker'],
    reimpresion: ['imprimir', () => 'Se imprimió de nuevo'],
    carga: ['camion', (e) => 'Salió en ' + carga(e.cargaId)],
    recarga: ['camion', (e) => 'Subió como recarga a ' + carga(e.cargaId)],
    vuelta: ['bajar', (e) => 'Volvió de ' + carga(e.cargaId)],
    venta: ['ok', (e) => 'Vendido: no volvió de ' + carga(e.cargaId)],
    sacado: ['menos', (e) => 'Se sacó de la carga' + (e.cargaId ? ' de ' + carga(e.cargaId) : '')],
    'sacado-vuelta': ['menos', (e) => 'Se sacó de la vuelta de ' + carga(e.cargaId)],
    anulacion: ['cerrar', () => 'Se anuló el sticker']
  };

  function htmlCodigo(codigo, c, movs) {
    const linea = historia(movs).map((e) => {
      const [icono, texto] = PASOS[e.tipo] || ['info', () => esc(e.tipo)];
      const quien = e.usuario && e.usuario !== 'prueba' ? ' · ' + esc(e.usuario.split('@')[0]) : '';
      return '<li class="' + (e.tono ? 'paso-' + e.tono : '') + '">' + ico(icono) + '<div><b>' + texto(e) + '</b>' + (e.nota ? '<span class="nota">' + esc(capitalizar(e.nota)) + '</span>' : '') +
        '<span class="sutil">' + esc(dia(aISO(new Date(e.cuando)))) + ' ' + hora(e.cuando) + quien + '</span></div></li>';
    }).join('');
    return '<section class="bloque" id="bu-codigo">' + (c
      ? '<div class="bu-cab"><h2 class="codigo">' + esc(codigo) + '</h2>' + estadoHtml(c) + '</div>' +
        '<p class="bu-donde">' + dondeEsta(c) + '</p>' +
        '<p class="sutil">' + esc(c.nombre) + ' · lote <a class="enlace" href="#/buscar/' + esc(c.lote) + '">' + esc(c.lote) + '</a>' + (c.elaboracion ? ' · elaborado el ' + fechaPapel(c.elaboracion) : '') + '</p>'
      : '<h2>' + esc(codigo) + '</h2><p>No hay ningún sticker con ese código.</p>') +
      (linea ? '<h3>Historia</h3><ol class="historia">' + linea + '</ol>' : '') + '</section>';
  }

  const chips = (cs) => '<div class="bu-chips">' + cs.map((c) => '<a href="#/buscar/' + esc(c.codigo) + '">' + esc(c.codigo) + '</a>').join('') + '</div>';
  const grupo = (titulo, cs) => '<details class="bu-grupo"><summary><span>' + titulo + '</span><b>' + cs.length + '</b></summary>' + chips(cs) + '</details>';
  const grupoCarga = (antes, { cargaId, codigos }, nota = '') => {
    const { fecha, repartoId } = partesCarga(cargaId);
    return '<details class="bu-grupo"><summary><span>' + antes + carga(cargaId, { link: false }) + '</span><b>' + codigos.length + '</b></summary>' + (nota ? '<p class="sutil">' + nota + '</p>' : '') + chips(codigos) +
      '<p><a class="enlace" href="#/j/' + fecha + '/' + encodeURIComponent(repartoId) + '">Ver la planilla</a></p></details>';
  };

  function htmlLote(lote, codigos) {
    // dos productos pueden tener lotes con el mismo nombre
    const porProducto = new Map();
    codigos.forEach((c) => { if (!porProducto.has(c.productoId)) porProducto.set(c.productoId, []); porProducto.get(c.productoId).push(c); });
    return [...porProducto.values()].map((cs) => {
      const r = repartirLote(cs);
      const elab = [...new Set(cs.map((c) => c.elaboracion).filter(Boolean))].map(fechaPapel).join(', ');
      const suma = (gs) => gs.reduce((a, g) => a + g.codigos.length, 0);
      const parte = (titulo, n, estado, html) => (n ? '<h3>' + titulo + ' ' + pildora(String(n), ESTADOS_CODIGO[estado].tono, ESTADOS_CODIGO[estado].icono) + '</h3>' + html : '');
      return '<section class="bloque bu-lote"><div class="bu-cab"><h2>Lote ' + esc(lote) + '</h2><span>' + esc(cs[0].nombre) + '</span></div>' +
        '<p class="sutil">' + plural(r.total, 'bidón', 'bidones') + (elab ? ' · elaborado el ' + elab : '') + '</p>' +
        parte('En planta', r.enPlanta.total, 'EN_PLANTA',
          (r.enPlanta.sinSalir.length ? grupo('Todavía no salieron', r.enPlanta.sinSalir) : '') + r.enPlanta.volvieron.map((g) => grupoCarga('Volvieron de ', g)).join('')) +
        parte('En camión', suma(r.enCamion), 'EN_CAMION', r.enCamion.map((g) => grupoCarga('', g, sinLeer(g.cargaId) ? AVISO_SIN_LEER : '')).join('')) +
        parte('Vendidos', suma(r.vendidos), 'VENDIDO', r.vendidos.map((g) => grupoCarga('', g)).join('')) +
        parte('Anulados', r.anulados.length, 'ANULADO', grupo('Stickers anulados', r.anulados)) + '</section>';
    }).join('');
  }

  // ── Buscar ─────────────────────────────────────────────────────────────
  async function pintar(b) {
    const res = $('#bu-res');
    res.innerHTML = '<p class="sutil">Buscando…</p>';
    const sinSenal = !navigator.onLine && app.store.modo === 'firebase'
      ? '<div class="aviso">' + ico('sin-nube') + '<p><b>Sin señal.</b> Se muestra lo que tiene guardado este equipo: puede faltar algo.</p></div>' : '';
    try {
      let html = '';
      const lote = b.lote ? await datos.getCodigos({ lote: b.lote }) : [];
      if (lote.length) html = htmlLote(b.lote, lote);
      else {
        const [[c], movs] = await Promise.all([datos.getCodigos({ codigo: b.codigo }), datos.getHistoria(b.codigo)]);
        html = c || movs.length || !b.lote ? htmlCodigo(b.codigo, c, movs) : '<section class="bloque"><h2>' + esc(b.lote) + '</h2><p>No hay ningún lote ni bidón con ese nombre.</p></section>';
      }
      if (sigueVigente()) res.innerHTML = sinSenal + html;
    } catch (e) {
      console.error(e);
      if (sigueVigente()) res.innerHTML = '<div class="aviso aviso-mal">' + ico('alerta') + '<p>' + (navigator.onLine ? 'No se pudo buscar. Probá de nuevo.' : 'Sin señal, y este equipo no lo tiene guardado. Probá cuando vuelva internet.') + '</p></div>';
    }
  }

  $('#bu-form').addEventListener('submit', (e) => { e.preventDefault(); buscar($('#bu-texto').value); });
  $('#bu-camara').addEventListener('click', async (e) => {
    const b = e.currentTarget, caja = $('#bu-video');
    const apagada = () => { camara = null; caja.hidden = true; b.querySelector('span').textContent = 'Usar la cámara'; };
    if (camara) { camara(); apagada(); return; }
    b.disabled = true;
    caja.hidden = false;
    try {
      const apagar = await abrirCamara(caja.querySelector('video'), (x) => { if (camara) { camara(); apagada(); } buscar(x); });
      if (!sigueVigente()) { apagar(); return; }
      camara = apagar;
      b.querySelector('span').textContent = 'Apagar la cámara';
    } catch (err) { console.warn(err); caja.hidden = true; toast(errorCamara(err), 'mal'); }
    b.disabled = false;
  });
  const apagarLector = escucharLector(buscar);
  // En la PC se puede escribir de entrada; en la tablet no, porque aparecería el teclado.
  if (window.matchMedia('(pointer: fine)').matches) { $('#bu-texto').focus(); $('#bu-texto').select(); }
  const inicial = leerBusqueda(q);
  if (inicial) await pintar(inicial);
  return () => { apagarLector(); if (camara) camara(); };
}
