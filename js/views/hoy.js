// ── Hoy: los repartos del día y en qué paso está cada uno ──────────────────
import { hoyISO, sumarDias, proximoDia, fechaLarga, fechaCorta, capitalizar, esc, fmt, jornadaId } from '../util.js';
import { estado, totales, controlFacturacion, seControla, ESTADOS } from '../calc.js';
import { datosDelDia } from '../hojas.js';
import { leerCodigoCarga } from '../qr.js';
import { ico, toast, dialogo, pildoraEstado, pildoraControl } from '../ui.js';
import { escucharLector, sonar } from '../lector.js';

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
  if (e === 'ruta') return [['Vuelta', 'vuelta', 'qr'], ['Sumar una recarga', 'salida', 'mas'], ['Ver planilla', 'j', 'editar']];
  if (e === 'contando') return [['Seguir con la vuelta', 'vuelta', 'qr'], ['Ver planilla', 'j', 'editar']];
  return [[e === 'vuelta' ? 'Hacer el control' : 'Ver planilla', 'j']];
}

function pasos(j) {
  const p = (j && j.pasos) || {};
  const t = totales(j);
  const items = [
    ['Salida', !!p.salida],
    ['Recarga', !!p.salida && t.recarga > 0, t.recarga ? '+' + t.recarga : ''],
    ['Vuelta', !!p.vuelta || !!p.cierre],
    ['Control', !!p.cierre]
  ];
  return '<ol class="pasitos">' + items.map(([n, ok, extra]) =>
    '<li class="' + (ok ? 'hecho' : '') + '">' + (ok ? ico('ok') : '<span class="punto"></span>') +
    '<span>' + n + (extra ? ' <b>' + extra + '</b>' : '') + '</span></li>').join('') + '</ol>';
}

function tarjeta(app, r, fecha) {
  const j = app.cache.get(jornadaId(fecha, r.id));
  const e = estado(j);
  const t = totales(j);
  const ctrl = controlFacturacion(j);
  const plan = Object.values((j && j.items) || {}).reduce((a, x) => a + (Number(x && x.salida) || 0), 0);
  const cifras = j && j.pasos && j.pasos.salida
    ? '<dl class="cifras">' +
        '<div><dt>Salió</dt><dd>' + fmt(t.salida) + '</dd></div>' +
        '<div><dt>Recarga</dt><dd>' + fmt(t.recarga) + '</dd></div>' +
        '<div><dt>Volvió</dt><dd>' + (t.contada ? fmt(t.vuelta) : '—') + '</dd></div>' +
        '<div><dt>Se fue</dt><dd>' + (t.contada ? fmt(t.vendido) : '—') + '</dd></div>' +
      '</dl>'
    : '<p class="sutil">' + (e === 'pendiente'
      ? 'La carga sugerida para ' + (fecha === hoyISO() ? 'hoy' : 'ese día') + ' ya está lista para revisar.'
      : e === 'lista' ? 'La lista está confirmada: <b>' + fmt(plan) + '</b> unidades.'
        : e === 'cargando' ? 'Se está cargando el camión.' : 'La lista todavía está sin confirmar.') + '</p>';
  return '<article class="tarjeta reparto">' +
    '<div class="reparto-cab">' +
      '<h3>' + ico('camion') + esc(r.nombre) + '</h3>' + pildoraEstado(e) +
    '</div>' +
    pasos(j) + cifras +
    (t.contada && seControla(j) ? '<div class="reparto-control">' + pildoraControl(ctrl) + '</div>' : '') +
    acciones(e, fecha > hoyISO()).map(([texto, donde, icono], i) =>
      '<a class="btn ' + (i === 0 && e !== 'cerrada' ? 'btn-primario' : 'btn-sec') + ' btn-ancho" href="#/' + donde + '/' + fecha + '/' + encodeURIComponent(r.id) + '">' +
      (icono ? ico(icono) : '') + texto + (icono ? '' : ico('adelante')) + '</a>').join('') +
  '</article>';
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
  const esHoy = fecha === hoy;
  const sig = proximoDia(hoy);
  // Recién instalado: sin las planillas anteriores no hay con qué predecir.
  const sinHistorial = app.store.modo === 'firebase' && !app.config.traido && !app.jornadas().length;

  // Pendientes de días anteriores (no cerrados)
  const atrasadas = app.jornadas(sumarDias(fecha, -7), sumarDias(fecha, -1))
    .filter((j) => estado(j) !== 'cerrada')
    .sort((a, b) => (a.fecha < b.fecha ? 1 : -1));

  main.innerHTML =
    '<div class="encabezado">' +
      '<div>' +
        '<p class="antetitulo">' + (esHoy ? 'Hoy' : fecha < hoy ? 'Día anterior' : 'Próximo día') + '</p>' +
        '<h1>' + capitalizar(fechaLarga(fecha)) + '</h1>' +
      '</div>' +
      '<div class="selector-fecha">' +
        '<a class="btn-icono" href="#/hoy/' + sumarDias(fecha, -1) + '" aria-label="Día anterior">' + ico('atras') + '</a>' +
        '<input type="date" id="hoy-fecha" value="' + fecha + '" aria-label="Elegir fecha" />' +
        '<a class="btn-icono" href="#/hoy/' + sumarDias(fecha, 1) + '" aria-label="Día siguiente">' + ico('adelante') + '</a>' +
        (esHoy ? '' : '<a class="btn btn-sec btn-chico" href="#/">Hoy</a>') +
      '</div>' +
    '</div>' +
    (sinHistorial
      ? '<div class="aviso">' + ico('info') + '<p><b>Falta traer los datos del programa actual.</b> Sin las planillas anteriores no hay con qué sugerir la carga.</p>' +
        '<a class="btn btn-primario btn-chico" href="#/ajustes">Traerlos</a></div>'
      : '') +
    '<div class="atajos">' +
      (fecha === sig ? '' : '<a class="btn btn-primario" href="#/hoy/' + sig + '">' + ico('camion') + 'Programar ' + esc(fechaCorta(sig)) + '</a>') +
      '<button type="button" class="btn btn-sec" id="btn-vuelta">' + ico('qr') + 'Vuelta</button>' +
      '<button type="button" class="btn btn-sec" id="btn-codigo">' + ico('qr') + 'Abrir una hoja con su QR</button>' +
    '</div>' +
    (repartos.length
      ? '<div class="grilla-repartos">' + repartos.map((r) => tarjeta(app, r, fecha)).join('') + '</div>'
      : '<div class="vacio"><p>No hay repartos cargados.</p><a class="btn btn-primario" href="#/ajustes">Agregar repartos</a></div>') +
    (atrasadas.length
      ? '<section class="bloque"><h2>Quedaron sin cerrar</h2><ul class="lista-simple">' +
        atrasadas.map((j) => '<li><a href="#/j/' + j.fecha + '/' + encodeURIComponent(j.repartoId) + '">' +
          '<span>' + capitalizar(fechaCorta(j.fecha)) + ' · ' + esc(app.reparto(j.repartoId).nombre) + '</span>' +
          '<span class="sutil">' + ESTADOS[estado(j)].label + '</span>' + ico('adelante') + '</a></li>').join('') +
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
    toast('Primero abrí una carga: leé el QR de la hoja o tocá Cargar con QR o Vuelta', 'mal');
  });
}
