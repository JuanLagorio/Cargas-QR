// ── Repartos: los camiones del día y por dónde va cada uno ─────────────────
import { hoyISO, aISO, sumarDias, proximoDia, fechaLarga, fechaCorta, capitalizar, plural, esc, fmt, jornadaId } from '../util.js';
import { estado, totales, controlFacturacion, seControla, ESTADOS } from '../calc.js';
import { datosDelDia } from '../hojas.js';
import { cuandoVolvio } from '../planta.js';
import { leerCodigoCarga } from '../qr.js';
import { ico, toast, dialogo, pildoraEstado, pildoraControl } from '../ui.js';
import { escucharLector, sonar } from '../lector.js';
import { hora } from './lectura.js';

// Botones de cada tarjeta: [texto, pantalla, ícono]. El primero es el principal.
//  'j' = la planilla (la lista y el control) · 'salida' y 'vuelta' = leyendo los QR
function acciones(e, futura) {
  const lista = { pendiente: 'Armar la carga', borrador: 'Seguir armando la carga', lista: 'Ver la lista', cargando: 'Ver la lista' }[e];
  if (lista) {
    const planilla = [lista, 'j', 'editar'];
    const cargar = [e === 'cargando' ? 'Seguir cargando' : 'Cargar con QR', 'salida', 'qr'];
    if (!futura) return [cargar, planilla];
    return e === 'cargando' ? [cargar, planilla] : e === 'lista' ? [planilla, cargar] : [planilla];
  }
  if (e === 'ruta') return [['Contar la vuelta', 'vuelta', 'vuelta'], ['Recarga', 'salida', 'mas'], ['Planilla', 'j', 'editar']];
  if (e === 'contando') return [['Seguir con la vuelta', 'vuelta', 'vuelta'], ['Ver la planilla', 'j', 'editar']];
  return [[e === 'vuelta' ? 'Hacer el control' : 'Ver la planilla', 'j', e === 'vuelta' ? 'ok' : 'editar']];
}

// Por dónde va el camión: lo hecho, lo que toca ahora y lo que falta.
const AHORA = { pendiente: 0, borrador: 0, lista: 1, cargando: 1, ruta: 2, contando: 2, vuelta: 3, cerrada: 4 };
function recorrido(j, e, fecha) {
  const p = (j && j.pasos) || {};
  const cuando = (iso) => {
    const d = new Date(iso);
    return !iso || Number.isNaN(d.getTime()) ? '' : aISO(d) === fecha ? hora(iso) : fechaCorta(aISO(d));
  };
  return '<ol class="recorrido" aria-label="Por dónde va">' +
    [['Lista', p.lista], ['Salida', p.salida], ['Vuelta', p.vuelta], ['Control', p.cierre]].map(([nombre, iso], i) => {
      const hecho = i < AHORA[e], ahora = i === AHORA[e];
      return '<li' + (hecho ? ' class="hecho"' : ahora ? ' class="ahora" aria-current="step"' : '') + '>' +
        '<span class="parada" aria-hidden="true">' + (hecho ? ico('ok') : ahora ? ico('camion') : i + 1) + '</span>' + nombre +
        (hecho ? '<span class="sr"> (hecho)</span><small>' + cuando(iso) + '</small>' : '') + '</li>';
    }).join('') + '</ol>';
}

function tarjeta(app, r, fecha) {
  const j = app.cache.get(jornadaId(fecha, r.id));
  const e = estado(j);
  const t = totales(j);
  const d = datosDelDia(app, j, fecha, r.id);
  const quien = [d.camion && 'Camión ' + d.camion, d.vendedor, d.acompanante].filter(Boolean).join(' · ');
  const plan = Object.values((j && j.items) || {}).reduce((a, x) => a + (Number(x && x.salida) || 0), 0);
  const cifra = (nombre, n) => '<div><dt>' + nombre + '</dt><dd>' + fmt(n) + '</dd></div>';
  const cuerpo = j && j.pasos && j.pasos.salida
    ? '<dl class="cifras">' + cifra('Salió', t.salida) + (t.recarga ? cifra('Recarga', t.recarga) : '') +
        (t.contada ? cifra('Volvió', t.vuelta) + cifra('Se fue', t.vendido) : '') + '</dl>'
    : '<p class="reparto-dice">' + {
      pendiente: 'La carga sugerida ya está lista para revisar.',
      borrador: 'La lista está empezada y falta confirmarla.',
      lista: 'Lista confirmada: <b>' + fmt(plan) + '</b> unidades.',
      cargando: 'Se está cargando el camión.'
    }[e] + '</p>';
  return '<article class="tarjeta reparto" data-reparto="' + esc(r.id) + '">' +
    '<div class="reparto-cab"><div><h2>' + esc(r.nombre) + '</h2>' + (quien ? '<p class="quien">' + esc(quien) + '</p>' : '') + '</div>' + pildoraEstado(e) + '</div>' +
    recorrido(j, e, fecha) + cuerpo +
    (t.contada && seControla(j) ? '<div class="reparto-control">' + pildoraControl(controlFacturacion(j)) + '</div>' : '') +
    '<div class="reparto-botones">' + acciones(e, fecha > hoyISO()).map(([texto, donde, icono], i) =>
      '<a class="btn ' + (i === 0 ? (e === 'cerrada' ? 'btn-sec' : 'btn-primario') : 'btn-sec btn-chico') + '" href="#/' + donde + '/' + fecha + '/' + encodeURIComponent(r.id) + '">' +
      ico(icono) + texto + '<span class="sr"> de ' + esc(r.nombre) + '</span></a>').join('') + '</div>' +
  '</article>';
}

// Lo que volvió, para que se use primero. El detalle está en cada lista.
function avisoVolvio(app, fecha, hoy) {
  const v = fecha >= hoy ? app.volvio(fecha) : null;
  const falta = v ? v.camiones - v.contados : 0;
  if (!v || (!v.total && !falta)) return '';
  const cuando = cuandoVolvio(v.dia, hoy);
  return '<div class="aviso" id="aviso-volvio">' + ico('vuelta') + '<p>' +
    (v.total ? '<b>' + capitalizar(cuando) + (v.total === 1 ? ' volvió 1 unidad sin vender.' : ' volvieron ' + fmt(v.total) + ' unidades sin vender.') + '</b> En cada lista está marcado qué cargar primero.' : '') +
    (falta ? ' Falta contar la vuelta de ' + plural(falta, 'camión', 'camiones') + (cuando.startsWith('el ') ? ' d' : ' de ') + cuando + '.' : '') + '</p></div>';
}

// La hoja abre la carga para leer los bidones; si el camión ya salió, la vuelta; y si la
// vuelta ya se contó, el control.
function abrirCarga(app, c) {
  const e = estado(app.cache.get(jornadaId(c.fecha, c.repartoId)));
  const donde = { ruta: 'vuelta', contando: 'vuelta', vuelta: 'j', cerrada: 'j' }[e] || 'salida';
  location.hash = '#/' + donde + '/' + c.fecha + '/' + encodeURIComponent(c.repartoId);
}

// Los camiones que están en la calle (de ese día o de los anteriores): se toca el que volvió.
function elegirVuelta(app, fecha) {
  const enCalle = app.jornadas(sumarDias(fecha, -7), fecha).filter((j) => ['ruta', 'contando'].includes(estado(j)))
    .sort((a, b) => (a.fecha !== b.fecha ? (a.fecha < b.fecha ? 1 : -1) : app.reparto(a.repartoId).nombre.localeCompare(app.reparto(b.repartoId).nombre)));
  if (!enCalle.length) { toast('No hay ningún camión en la calle'); return; }
  const cerrar = (e) => { if (e.target.closest('#dialogo .elegir-vuelta a')) document.getElementById('dialogo').close(''); };
  document.addEventListener('click', cerrar);
  dialogo({
    titulo: '¿Qué camión volvió?',
    html: '<ul class="lista-simple elegir-vuelta">' + enCalle.map((j) => {
      const d = datosDelDia(app, j, j.fecha, j.repartoId);
      return '<li><a href="#/vuelta/' + j.fecha + '/' + encodeURIComponent(j.repartoId) + '"><span><b>' +
        esc([d.camion && 'Camión ' + d.camion, d.vendedor, app.reparto(j.repartoId).nombre].filter(Boolean).join(' · ')) + '</b></span>' +
        '<span class="sutil">' + (j.fecha === fecha ? '' : capitalizar(fechaCorta(j.fecha)) + ' · ') + ESTADOS[estado(j)].label + '</span>' + ico('adelante') + '</a></li>';
    }).join('') + '</ul>',
    botones: [{ texto: 'Cancelar', valor: null, clase: 'btn-sec' }]
  }).then(() => document.removeEventListener('click', cerrar));
}

// Abre una carga leyendo el QR de la hoja impresa (el lector escribe el código y
// manda Enter) o escribiendo el código a mano.
async function abrirPorCodigo(app) {
  let texto = '';
  for (;;) {
    const espera = dialogo({
      titulo: 'Abrir una hoja de carga',
      html: '<label class="campo"><span>Código de la hoja</span>' +
          '<input type="text" id="codigo-hoja" autofocus autocomplete="off" autocapitalize="characters" spellcheck="false" ' +
          'placeholder="CARGA20261229R1" value="' + esc(texto) + '" /></label>' +
        '<p class="sutil">Leé el QR de arriba de la hoja con el lector, o escribí el código que tiene abajo.</p>',
      botones: [{ texto: 'Cancelar', valor: null, clase: 'btn-sec' }, { texto: 'Abrir', valor: 'abrir', clase: 'btn-primario' }]
    });
    const d = document.getElementById('dialogo');
    const inp = document.getElementById('codigo-hoja');
    inp.select();
    // Enter = "Abrir" (si no, el navegador toca el primer botón, que es cerrar)
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); d.close('1'); } });
    if (await espera !== 'abrir') return;
    texto = inp.value.trim();
    const c = leerCodigoCarga(texto, app.config.repartos);
    if (c) { abrirCarga(app, c); return; }
    toast('Ese código no es de una hoja de carga', 'mal');
  }
}

export async function render({ app, main, params }) {
  const hoy = hoyISO();
  const fecha = params.fecha || hoy;
  main.innerHTML = '<div class="vacio sutil">Cargando…</div>';
  try { await app.refrescar(sumarDias(fecha, -7), fecha); } catch (e) { /* sin conexión: se usa lo que hay */ }

  const repartos = app.repartosActivos();
  const sig = proximoDia(hoy);
  const manana = sig === sumarDias(hoy, 1);
  const larga = fechaLarga(fecha);
  const [titulo, sub] = fecha === hoy ? ['Repartos de hoy', capitalizar(larga)]
    : fecha === sig && manana ? ['Repartos de mañana', capitalizar(larga)]
      : ['Repartos del ' + larga, fecha < hoy ? 'Día anterior' : 'Para programar'];
  // Recién instalado: sin las planillas anteriores no hay con qué predecir.
  const sinHistorial = app.store.modo === 'firebase' && !app.config.traido && !app.jornadas().length;

  // Pendientes de días anteriores (no cerrados)
  const atrasadas = app.jornadas(sumarDias(fecha, -7), sumarDias(fecha, -1))
    .filter((j) => estado(j) !== 'cerrada')
    .sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
  const botonDia = (iso, texto) => '<a href="' + (iso === hoy ? '#/' : '#/hoy/' + iso) + '"' + (iso === fecha ? ' class="activo" aria-current="date"' : '') + '>' + texto + '</a>';

  main.innerHTML =
    '<div class="encabezado">' +
      '<div><h1>' + titulo + '</h1><p class="sub">' + sub + '</p></div>' +
      '<div class="acciones">' +
        '<button type="button" class="btn btn-sec" id="btn-vuelta">' + ico('vuelta') + 'Volvió un camión</button>' +
        '<button type="button" class="btn btn-sec" id="btn-codigo">' + ico('qr') + 'Abrir una hoja</button>' +
      '</div>' +
    '</div>' +
    '<div class="atajos dias" role="group" aria-label="Día">' +
      '<div class="segmentado">' + botonDia(hoy, 'Hoy') + botonDia(sig, manana ? 'Mañana' : capitalizar(fechaCorta(sig))) + '</div>' +
      '<div class="otro-dia"><a class="btn-icono" href="#/hoy/' + sumarDias(fecha, -1) + '" aria-label="Día anterior">' + ico('atras') + '</a>' +
        '<input type="date" id="hoy-fecha" value="' + fecha + '" aria-label="Elegir otro día" />' +
        '<a class="btn-icono" href="#/hoy/' + sumarDias(fecha, 1) + '" aria-label="Día siguiente">' + ico('adelante') + '</a></div>' +
    '</div>' +
    (sinHistorial
      ? '<div class="aviso">' + ico('info') + '<p><b>Falta traer los datos del programa actual.</b> Sin las planillas anteriores no hay con qué sugerir la carga.</p>' +
        '<a class="btn btn-primario btn-chico" href="#/ajustes/datos">Traerlos</a></div>'
      : '') +
    avisoVolvio(app, fecha, hoy) +
    (repartos.length
      ? '<div class="grilla-repartos">' + repartos.map((r) => tarjeta(app, r, fecha)).join('') + '</div>'
      : '<div class="vacio"><p>No hay repartos cargados.</p><a class="btn btn-primario" href="#/ajustes">Agregar repartos</a></div>') +
    (atrasadas.length
      ? '<section class="bloque"><h2>Quedaron sin cerrar</h2><ul class="lista-simple">' +
        atrasadas.map((j) => '<li><a href="#/j/' + j.fecha + '/' + encodeURIComponent(j.repartoId) + '">' +
          '<span>' + capitalizar(fechaCorta(j.fecha)) + ' · ' + esc(app.reparto(j.repartoId).nombre) + '</span>' +
          pildoraEstado(estado(j)) + ico('adelante') + '</a></li>').join('') +
        '</ul></section>'
      : '');

  document.getElementById('btn-codigo').addEventListener('click', () => abrirPorCodigo(app));
  document.getElementById('btn-vuelta').addEventListener('click', () => elegirVuelta(app, fecha));
  const inp = document.getElementById('hoy-fecha');
  inp.addEventListener('change', () => {
    if (inp.value) location.hash = inp.value === hoy ? '#/' : '#/hoy/' + inp.value;
  });

  // Con el lector alcanza con leer la hoja: no hace falta tocar nada.
  return escucharLector((texto) => {
    const c = leerCodigoCarga(texto, app.config.repartos);
    if (c) { sonar('ok'); abrirCarga(app, c); return; }
    sonar('alerta');
    toast('Primero abrí una carga: leé el QR de la hoja o tocá Cargar con QR o Contar la vuelta', 'mal');
  });
}
