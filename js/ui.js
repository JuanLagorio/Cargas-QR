// ── Piezas de interfaz compartidas ─────────────────────────────────────────
import { esc } from './util.js';
import { ESTADOS } from './calc.js';
import { CATEGORIAS } from './catalogo.js';

export function ico(nombre, clase = '') {
  return '<svg class="ico ' + clase + '" aria-hidden="true"><use href="#i-' + nombre + '"/></svg>';
}

let toastTimer;
export function toast(msg, tipo = '') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast visible ' + tipo;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, 3200);
}

// Si un botón se redibuja entre que el dedo baja y sube, el toque se pierde. Con esto, lo que
// se redibuja por un aviso de la base espera a que se levante el dedo.
export function cuidarToque(pintar) {
  let apoyado = false, falta = false, t;
  const baja = () => { clearTimeout(t); apoyado = true; };
  const sube = () => { clearTimeout(t); t = setTimeout(() => { apoyado = false; if (falta) { falta = false; pintar(); } }, 50); };
  window.addEventListener('pointerdown', baja);
  window.addEventListener('pointerup', sube);
  window.addEventListener('pointercancel', sube);
  return {
    repintar() { if (apoyado) falta = true; else pintar(); },
    dejar() {
      clearTimeout(t);
      window.removeEventListener('pointerdown', baja);
      window.removeEventListener('pointerup', sube);
      window.removeEventListener('pointercancel', sube);
    }
  };
}

const ICONO_TONO = { neutro: 'camion', info: 'camion', aviso: 'alerta', bien: 'ok', mal: 'alerta' };

export function pildora(texto, tono, icono) {
  return '<span class="pildora pildora-' + tono + '">' + ico(icono || ICONO_TONO[tono] || 'info') +
    '<span>' + esc(texto) + '</span></span>';
}

export function pildoraEstado(estadoKey) {
  const e = ESTADOS[estadoKey];
  return pildora(e.label, e.tono, estadoKey === 'lista' ? 'ok' : estadoKey === 'cargando' ? 'qr' : null);
}

export function pildoraControl(c) {
  const map = {
    ok: ['bien', 'ok'],
    dif: ['mal', 'alerta'],
    'sin-fact': ['aviso', 'info'],
    pendiente: ['neutro', 'info']
  };
  const [tono, icono] = map[c.tipo];
  return pildora(c.texto, tono, icono);
}

export function miniatura(p) {
  const inicial = esc((p.nombre || '?').charAt(0));
  const img = p.foto
    ? '<img src="' + esc(p.foto) + '" alt="" loading="lazy" onerror="this.remove()" />'
    : '';
  return '<span class="mini" aria-hidden="true" data-cat="' + esc(p.cat) + '"><span class="mini-ini">' + inicial + '</span>' + img + '</span>';
}

export function nombreProducto(p) {
  return '<span class="np">' + (p.codigo ? '<span class="cod">' + esc(p.codigo) + '</span> ' : '') +
    '<span>' + esc(p.nombre) + (p.medida ? ' <span class="medida">' + esc(p.medida) + '</span>' : '') + '</span></span>';
}

export function nombreCategoria(id) {
  const c = CATEGORIAS.find((x) => x.id === id);
  return c ? c.nombre : id;
}

// ── Este equipo: pantalla clara u oscura y tamaño de letra ────────────────
function recordar(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } }
export const temaActual = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
export function ponerTema(tema) {
  if (tema === 'dark') document.documentElement.dataset.theme = 'dark'; else delete document.documentElement.dataset.theme;
  recordar('donasol_qr_tema', tema);
  pintarTema();
}
// El color de la barra del sistema y el botón del menú
export function pintarTema() {
  const oscuro = temaActual() === 'dark';
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.querySelector('.barra')).backgroundColor;
  const b = document.getElementById('btn-tema');
  if (b) b.innerHTML = ico(oscuro ? 'hoy' : 'luna') + '<span>' + (oscuro ? 'Pantalla clara' : 'Pantalla oscura') + '</span>';
}
export const LETRAS = [['1', 'Normal'], ['1.125', 'Grande'], ['1.25', 'Muy grande']];
export function letraActual() {
  let v = null;
  try { v = localStorage.getItem('donasol_qr_letra'); } catch (e) { /* nada */ }
  return LETRAS.some(([x]) => x === v) ? v : '1';
}
export function ponerLetra(v) {
  document.documentElement.style.fontSize = v === '1' ? '' : v * 100 + '%';
  recordar('donasol_qr_letra', v);
}

// Pestañas de una pantalla: [id, texto, enlace]
export function pestanas(lista, activa, nombre) {
  return '<nav class="pestanas" aria-label="' + esc(nombre) + '">' + lista.map(([id, texto, href]) =>
    '<a href="' + href + '" data-pestana="' + id + '"' + (id === activa ? ' class="activo" aria-current="page"' : '') + '>' + texto + '</a>').join('') + '</nav>';
}

// ── Diálogo (en lugar de alert/confirm del navegador) ──────────────────────
export function dialogo({ titulo, html, botones = [{ texto: 'Cerrar', valor: null, clase: 'btn-sec' }], ancho = '' }) {
  const d = document.getElementById('dialogo');
  d.className = 'dialogo ' + ancho;
  d.innerHTML =
    '<form method="dialog" class="dialogo-in">' +
      '<div class="dialogo-cab"><h2 id="dialogo-titulo">' + esc(titulo) + '</h2>' +
        '<button value="" class="btn-icono" aria-label="Cerrar">' + ico('cerrar') + '</button></div>' +
      '<div class="dialogo-cuerpo">' + html + '</div>' +
      '<div class="dialogo-pie">' +
        botones.map((b, i) => '<button value="' + i + '" class="btn ' + (b.clase || 'btn-sec') + '">' + esc(b.texto) + '</button>').join('') +
      '</div>' +
    '</form>';
  return new Promise((resolve) => {
    d.addEventListener('close', function alCerrar() {
      d.removeEventListener('close', alCerrar);
      const i = d.returnValue;
      resolve(i === '' || i == null ? null : botones[Number(i)].valor);
    });
    d.returnValue = '';
    d.showModal();
  });
}

export function confirmar(titulo, texto, si = 'Sí, seguir', clase = 'btn-primario') {
  return dialogo({
    titulo,
    html: '<p>' + texto + '</p>',
    botones: [
      { texto: 'Cancelar', valor: false, clase: 'btn-sec' },
      { texto: si, valor: true, clase }
    ]
  }).then((v) => v === true);
}

export function descargar(nombre, contenido, tipo = 'text/csv;charset=utf-8') {
  const blob = new Blob(['﻿' + contenido], { type: tipo });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
