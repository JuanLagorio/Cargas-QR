// ── Cargar el camión leyendo los QR ────────────────────────────────────────
// Dos momentos con la misma pantalla: la salida (hasta "Cerrar carga") y la recarga
// (lo que se suma después). Todo se guarda en el equipo al instante, haya señal o no.
import { esc, fmt, plural, fechaLarga, capitalizar, jornadaId, debounce } from '../util.js';
import { estado } from '../calc.js';
import { predecirJornada } from '../predict.js';
import { ordenarProductos } from '../catalogo.js';
import { fusionar } from '../store.js';
import { datosDelDia, datosPrevios } from '../hojas.js';
import { leerCodigo, completarCodigo, esDePrueba } from '../codigos.js';
import { leerCodigoCarga, codigoCarga } from '../qr.js';
import {
  evaluarLectura, SE_CARGA, SE_PUEDE_FORZAR, contarLeidos, cuenta, ocupa, enOtraCarga, cargaAbierta, aManoSalida, aManoRecarga,
  cerrarSalida, reabrirSalida, recargaAlDia
} from '../carga.js';
import { escucharLector, sonar, prepararSonido } from '../lector.js';
import { abrirCamara, errorCamara } from '../camara.js';
import { ico, toast, dialogo, confirmar, miniatura, nombreProducto, pildora } from '../ui.js';

const ahoraISO = () => new Date().toISOString();
const hora = (iso) => { const d = new Date(iso); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const diaMes = (iso) => { const d = new Date(iso); return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0'); };
const nombreDe = (p) => p.nombre + (p.medida ? ' ' + p.medida : '');

export async function render({ app, main, params, sigueVigente }) {
  const { fecha, repartoId } = params;
  const id = jornadaId(fecha, repartoId);
  const reparto = app.reparto(repartoId);
  const datos = app.store.stickers;
  const prueba = app.store.modo === 'prueba';

  main.innerHTML = '<div class="vacio sutil">Preparando la carga…</div>';
  await app.asegurarHistorial(fecha);
  try {
    const fresca = await app.store.getJornada(id);
    if (fresca) app.cache.set(id, fresca);
  } catch (e) { /* sin señal: se usa la copia del equipo */ }
  const codigos = await app.codigosVivos();
  if (!sigueVigente()) return null;

  // ── Estado ───────────────────────────────────────────────────────────────
  let j = app.cache.get(id) ? structuredClone(app.cache.get(id)) : null;
  let movs = [];
  let pendientes = 0;
  let ultimo = null;          // la última lectura: lo que se ve en grande
  let alertas = [];           // lo que no se cargó, para revisar
  const tomados = new Set();  // códigos leídos recién, antes de que vuelva el guardado
  const abiertos = new Set(); // productos con los botones "a mano" a la vista
  const extras = new Set();   // productos agregados que no estaban en la lista
  let camara = null;

  const productos = ordenarProductos(app.config.productos.filter((p) => p.activo !== false || (j && j.items && j.items[p.id])));
  const preds = predecirJornada(app.jornadas(), productos, repartoId, fecha, app.config.prediccion);
  const it = (pid) => (j && j.items && j.items[pid]) || {};
  const salio = () => !!(j && j.pasos && j.pasos.salida);
  const volvio = () => !!(j && j.pasos && (j.pasos.vuelta || j.pasos.cierre));
  const paso = () => (salio() ? 'recarga' : 'salida');
  const objetivo = (pid) => it(pid).salida ?? it(pid).pred ?? (preds[pid] ? preds[pid].sugerido : null) ?? 0;
  const aMano = (pid) => (salio() ? aManoRecarga(it(pid)) : aManoSalida(it(pid)));
  const quien = (cargaId) => {
    const x = app.cache.get(cargaId);
    const camion = x && x.datos && x.datos.camion;
    return app.reparto(x ? x.repartoId : String(cargaId).slice(11)).nombre + (camion ? ' (camión ' + camion + ')' : '') + ' del ' + String(cargaId).slice(8, 10) + '/' + String(cargaId).slice(5, 7);
  };

  // Guarda en la planilla. La primera vez crea la planilla del día con lo sugerido.
  function guardar(cambios) {
    if (!j) {
      const items = {};
      productos.forEach((p) => { const s = preds[p.id] && preds[p.id].sugerido; if (s != null) items[p.id] = { pred: s }; });
      cambios = fusionar({ fecha, repartoId, items, pasos: {}, notas: '', datos: datosPrevios(app, fecha, repartoId) }, cambios);
      j = { id };
    }
    j = fusionar(j, cambios);
    app.guardar(id, cambios);
  }
  const empezar = () => { if (!salio() && !(j && j.pasos && j.pasos.carga)) guardar({ pasos: { carga: ahoraISO() } }); };

  // ── Lecturas ─────────────────────────────────────────────────────────────
  const ocupados = () => { const s = new Set(movs.filter(ocupa).map((m) => m.codigo)); tomados.forEach((c) => s.add(c)); return s; };
  let anterior = { texto: '', cuando: 0 };

  // La planilla de otra carga. La pudo abrir o cerrar otra tablet recién, así que se
  // pregunta. undefined: no se pudo saber.
  async function planillaDe(cargaId) {
    const local = app.cache.get(cargaId);
    if (local && !cargaAbierta(local)) return local;
    const tarde = new Promise((ok) => setTimeout(() => ok(local), navigator.onLine ? 2500 : 600));
    const fresca = await Promise.race([app.store.getJornada(cargaId).catch(() => local), tarde]);
    if (fresca) app.cache.set(cargaId, fresca);
    return fresca;
  }

  async function leer(texto, forzar = null) {
    const ahora = Date.now();
    // Algunos lectores mandan dos veces lo mismo de un solo gatillazo
    if (!forzar && texto === anterior.texto && ahora - anterior.cuando < 700) { anterior.cuando = ahora; return; }
    anterior = { texto, cuando: ahora };
    if (volvio()) { mostrar({ tono: 'alerta', titulo: 'Esta carga ya volvió', detalle: 'No se puede sumar nada.' }); return; }
    const codigo = leerCodigo(texto);
    let c = codigo ? codigos.enMemoria(codigo) : null;
    let seguro = true;
    if (codigo && !c && esDePrueba(codigo) === prueba && !ocupados().has(codigo)) {
      mostrar({ tono: 'espera', titulo: 'Buscando ' + codigo + '…' }, false);
      ({ c, seguro } = await codigos.buscar(codigo));
      if (!sigueVigente()) return;
    }
    let otra;
    if (enOtraCarga(c, id) && !ocupados().has(codigo)) {
      otra = await planillaDe(c.cargaId);
      if (!sigueVigente()) return;
    }
    const r = evaluarLectura({ texto, prueba, c, seguro, cargaId: id, ocupados: ocupados(), jornadaDe: () => otra });
    if (SE_CARGA.includes(r.tipo) || (forzar && r.tipo === forzar)) cargar(r, c);
    else avisar(r, c, texto);
  }

  function cargar(r, c) {
    const codigo = r.codigo;
    tomados.add(codigo);
    alertas = alertas.filter((a) => a.codigo !== codigo);
    empezar();
    const anomalia = SE_PUEDE_FORZAR.includes(r.tipo) ? r.tipo : null;
    const p = paso();
    datos.cargar({ codigo, c, cargaId: id, paso: p, anomalia }, () => {
      tomados.delete(codigo);
      sonar('alerta');
      mostrar({ tono: 'alerta', titulo: codigo + ' no se guardó', detalle: 'Firebase lo rechazó. Leelo de nuevo.' }, false);
    }).then((m) => {
      if (!movs.some((x) => x.id === m.id && ocupa(x))) movs = [...movs.filter((x) => x.id !== m.id), m];
      if (!c) {
        app.hayPorConfirmar = true;
        setTimeout(() => app.resolverEscaneos(), 4000);
        mostrar({ tono: 'repetido', titulo: 'Anotado, a confirmar', codigo, detalle: 'No hay señal y este código no está en el equipo. Se revisa solo cuando vuelva internet.' });
      } else {
        const prod = app.producto(c.productoId);
        const n = (contarLeidos(movs, p)[c.productoId] || 0) + aMano(c.productoId);
        const meta = objetivo(c.productoId);
        mostrar({
          tono: 'ok', codigo, producto: prod, nombre: c.nombre,
          cuenta: p === 'recarga' ? '+' + n : n + (meta ? ' / ' + meta : ''),
          detalle: p === 'recarga' ? 'Recarga' : !meta ? 'No estaba en la lista. Se cuenta igual.' : n > meta ? plural(n - meta, 'más que la lista', 'más que la lista') : n === meta ? '¡Completo!' : ''
        });
        if (p === 'recarga') alDiaRecarga();
        // el otro camión lo descuenta, aunque ya haya cerrado
        if (anomalia === 'otro-camion') { app.hayPorConfirmar = true; setTimeout(() => app.resolverEscaneos(), 300); }
      }
      pintar();
    });
  }

  function avisar(r, c, texto) {
    const codigo = r.codigo;
    if (r.tipo === 'repetido') {
      const m = movs.find((x) => x.codigo === codigo && ocupa(x));
      mostrar({ tono: 'repetido', titulo: 'Ya leído', codigo, nombre: m && m.nombre, detalle: 'No se contó de nuevo.' });
      return;
    }
    const hoja = r.tipo === 'ajeno' ? leerCodigoCarga(texto, app.config.repartos) : null;
    if (hoja && codigoCarga(hoja.fecha, hoja.repartoId) === codigoCarga(fecha, repartoId)) {
      mostrar({ tono: 'repetido', titulo: 'Es la hoja de esta carga', detalle: 'Ya está abierta: leé los bidones.' });
      return;
    }
    const a = { codigo, tipo: r.tipo, nombre: c && c.nombre, tono: 'alerta', titulo: '', detalle: '' };
    if (hoja) { a.titulo = 'Esa hoja es de otra carga'; a.detalle = quien(jornadaId(hoja.fecha, hoja.repartoId)) + '. Para cambiar, volvé a Hoy.'; }
    else if (r.tipo === 'ajeno') { a.titulo = 'No es un sticker de bidón'; a.detalle = 'Se leyó: ' + String(texto).slice(0, 40); }
    else if (r.tipo === 'otro-modo') { a.titulo = prueba ? 'Es un sticker de verdad' : 'Es un sticker de prueba'; a.detalle = 'No se cuenta ' + (prueba ? 'en el modo prueba.' : 'en las cargas de verdad.'); }
    else if (r.tipo === 'no-existe') { a.titulo = 'Ese código no existe'; a.detalle = 'No se contó. Ponele un sticker nuevo.'; }
    else if (r.tipo === 'anulado') { a.titulo = 'Sticker anulado'; a.detalle = 'No se contó. Ponele un sticker nuevo.'; }
    else if (r.tipo === 'vendido') { a.titulo = 'Figuraba vendido' + (r.cuando ? ' el ' + diaMes(r.cuando) : ''); a.detalle = 'Puede ser un sticker viejo sin tapar.'; a.accion = 'Cargar igual'; }
    else if (r.tipo === 'otro-camion') { a.titulo = 'Está en otro camión'; a.detalle = quien(r.cargaId) + '.'; a.accion = 'Pasarlo a este camión'; }
    if (codigo) alertas = [a, ...alertas.filter((x) => x.codigo !== codigo)].slice(0, 30);
    mostrar(a);
    pintar();
  }

  // ── Recarga: el número de la planilla sigue solo a lo leído ──────────────
  const alDiaRecarga = debounce(() => {
    if (!salio() || volvio()) return;
    const cambios = recargaAlDia({ leidos: contarLeidos(movs, 'recarga'), items: (j && j.items) || {} });
    if (Object.keys(cambios).length) guardar({ items: cambios });
  }, 300);

  // ── Pantalla ─────────────────────────────────────────────────────────────
  main.innerHTML = '<div class="vista salida">' +
    '<div class="encabezado"><div>' +
      '<a class="volver" href="#/hoy/' + fecha + '">' + ico('atras') + 'Repartos del día</a>' +
      '<h1 id="sa-titulo"></h1><p class="sub" id="sa-sub"></p></div>' +
      '<div class="acciones"><button type="button" class="btn btn-sec btn-chico" id="sa-camara">' + ico('camara') + '<span>Usar la cámara</span></button>' +
      '<button type="button" class="btn btn-sec btn-chico" id="sa-escribir">' + ico('editar') + '<span>Escribir código</span></button></div></div>' +
    '<div id="sa-avisos"></div>' +
    '<div class="sa-fijo"><div class="sa-video" id="sa-video" hidden><video playsinline muted></video></div>' +
      '<div class="sa-ultimo" id="sa-ultimo" role="status" aria-live="assertive"></div></div>' +
    '<div id="sa-alertas"></div><div id="sa-lista"></div>' +
    '<details class="bloque sa-leidos" id="sa-leidos"><summary><h2 id="sa-leidos-t"></h2></summary><div id="sa-leidos-l"></div></details>' +
    '<div class="pie-fijo"><div class="pie-in pie-dos" id="sa-pie"></div></div></div>';
  const raiz = main.firstElementChild;
  const $ = (s) => raiz.querySelector(s);

  function mostrar(u, suena = true) {
    ultimo = u;
    if (suena) sonar(u.tono);
    const el = $('#sa-ultimo');
    el.className = 'sa-ultimo sa-' + u.tono;
    el.innerHTML = ico({ ok: 'ok', repetido: 'info', alerta: 'alerta', espera: 'buscar' }[u.tono]) +
      '<div class="sa-texto"><b class="sa-tit">' + esc(u.titulo || u.nombre || '') + '</b>' +
        '<span>' + [u.titulo && u.nombre ? esc(u.nombre) : '', u.codigo ? '<b>' + esc(u.codigo) + '</b>' : '', u.detalle ? esc(u.detalle) : ''].filter(Boolean).join(' · ') + '</span></div>' +
      (u.cuenta ? '<b class="sa-cuenta">' + esc(u.cuenta) + '</b>' : '') +
      (u.accion ? '<button type="button" class="btn btn-sec" data-forzar="' + esc(u.codigo) + '">' + esc(u.accion) + '</button>' : '');
    // vuelve a destellar aunque el color sea el mismo que antes
    el.classList.remove('sa-destello'); void el.offsetWidth; el.classList.add('sa-destello');
  }

  function fila(p, n, conQR) {
    const pid = p.id;
    const mano = aMano(pid);
    const meta = salio() ? null : objetivo(pid);
    const clase = salio() ? '' : meta && n === meta ? 'sa-completa' : n > meta ? 'sa-demas' : '';
    const botones = !conQR || abiertos.has(pid);
    const boton = (d, t, et) => '<button type="button" class="paso-btn' + (d > 1 ? ' paso-rapido' : '') + '" data-mano="' + d + '" aria-label="' + et + ' – ' + esc(nombreDe(p)) + '">' + t + '</button>';
    return '<div class="sa-fila ' + clase + '" data-id="' + esc(pid) + '">' + miniatura(p) +
      '<div class="sa-nombre"><span class="fila-nombre">' + nombreProducto(p) + '</span>' +
        (conQR && mano ? '<span class="sutil chico">' + fmt(mano) + ' a mano</span>' : '') + '</div>' +
      '<div class="sa-num"><b>' + (salio() ? '+' : '') + fmt(n) + '</b>' + (salio() ? '<span class="sutil"> · salió ' + fmt(it(pid).salida || 0) + '</span>' : '<span class="sutil"> / ' + fmt(meta) + '</span>') +
        (clase === 'sa-completa' ? ico('ok') : '') + '</div>' +
      (botones && !volvio()
        ? '<div class="sa-mano">' + boton(-1, ico('menos'), 'Uno menos a mano') + boton(1, ico('mas'), 'Uno más a mano') + boton(10, '+10', 'Diez más a mano') +
          (meta > n ? '<button type="button" class="btn btn-sec btn-chico" data-todo>Están los ' + fmt(meta) + '</button>' : '') + '</div>'
        : conQR && !volvio() ? '<button type="button" class="btn-link chico sa-abrir" data-abrir aria-label="Sumar a mano – ' + esc(nombreDe(p)) + '">+ A mano</button>' : '') + '</div>';
  }

  function pintar() {
    const e = estado(j);
    const p = paso();
    const leidos = contarLeidos(movs, p);
    const total = (pid) => (leidos[pid] || 0) + aMano(pid);
    const d = datosDelDia(app, j, fecha, repartoId);
    $('#sa-titulo').textContent = reparto.nombre + (salio() ? ' · recarga' : ' · cargar');
    $('#sa-sub').innerHTML = capitalizar(fechaLarga(fecha)) + [d.camion && 'Camión ' + d.camion, d.vendedor, d.acompanante].filter(Boolean).map((x) => ' · ' + esc(x)).join('');

    const porConfirmar = movs.filter((m) => m.porConfirmar && ocupa(m));
    const rechazados = movs.filter((m) => m.rechazado && ocupa(m));
    // Dos tablets sin señal leyeron el mismo bidón en dos camiones: recién se ve al juntarse.
    // (Si figura donde estaba antes de leerlo acá, es que todavía no se actualizó.)
    const enOtro = volvio() ? [] : movs.filter((m) => {
      const c = cuenta(m) && codigos.enMemoria(m.codigo);
      return c && enOtraCarga(c, id) && !(m.antes && m.antes.cargaId === c.cargaId);
    });
    $('#sa-avisos').innerHTML =
      (app.store.sinCopia ? '<div class="aviso aviso-mal">' + ico('alerta') + '<p><b>Este navegador no guarda sin señal.</b> Cerrá otras ventanas del programa y volvé a abrirlo antes de cargar.</p></div>' : '') +
      (volvio() ? '<div class="aviso">' + ico('info') + '<p>Esta carga ya volvió: queda solo para mirar.</p></div>'
        : salio() ? '<div class="aviso">' + ico('camion') + '<p>Salió a las <b>' + hora(j.pasos.salida) + '</b>. Lo que leas ahora se suma como <b>recarga</b>.</p></div>'
          : e === 'pendiente' || e === 'borrador' ? '<div class="aviso">' + ico('info') + '<p>La lista todavía es la sugerida: nadie la confirmó. Se puede cargar igual.</p>' +
            '<a class="btn btn-sec btn-chico" href="#/j/' + fecha + '/' + encodeURIComponent(repartoId) + '">Ver la lista</a></div>' : '') +
      (enOtro.length ? '<div class="aviso aviso-mal">' + ico('alerta') + '<p><b>Leídos también en otro camión:</b> ' + enOtro.map((m) => esc(m.codigo) + ' (' + esc(quien(codigos.enMemoria(m.codigo).cargaId)) + ')').join(', ') +
        '. Si no están acá, sacalos en <b>Códigos leídos</b>.</p></div>' : '') +
      (rechazados.length ? '<div class="aviso aviso-mal">' + ico('alerta') + '<p><b>Leídos sin señal que no sirven:</b> ' + rechazados.map((m) => esc(m.codigo) + (m.rechazado === 'anulado' ? ' (anulado)' : ' (no existe)')).join(', ') +
        '. No se cuentan: ponerles sticker nuevo y leerlos.</p></div>' : '') +
      (porConfirmar.length ? '<div class="aviso aviso-sug">' + ico('sin-nube') + '<p><b>' + plural(porConfirmar.length, 'código a confirmar', 'códigos a confirmar') + '</b> (' + porConfirmar.map((m) => esc(m.codigo)).join(', ') +
        '). Se revisan solos cuando vuelva internet y ahí se suman.</p></div>' : '');

    $('#sa-alertas').innerHTML = alertas.length && !volvio()
      ? '<details class="bloque sa-revisar"><summary><h2>' + ico('alerta') + 'No se cargaron (' + alertas.length + ')</h2></summary><ul class="sa-codigos">' + alertas.map((a) =>
        '<li><span><b>' + esc(a.codigo) + '</b> ' + esc(a.nombre || '') + ' · ' + esc(a.titulo) + '</span>' +
        (a.accion ? '<button type="button" class="btn btn-sec btn-chico" data-forzar="' + esc(a.codigo) + '">' + esc(a.accion) + '</button>' : '') + '</li>').join('') + '</ul></details>' : '';

    const conSticker = codigos.conSticker();
    const visibles = productos.filter((x) => total(x.id) > 0 || extras.has(x.id) || (salio() ? false : objetivo(x.id) > 0));
    const grupo = (titulo, ps, conQR) => (ps.length ? '<h2 class="sa-grupo">' + titulo + '</h2><div class="grupo">' + ps.map((x) => fila(x, total(x.id), conQR)).join('') + '</div>' : '');
    const esQR = (x) => conSticker.has(x.id) || leidos[x.id] > 0;
    $('#sa-lista').innerHTML = grupo('Con sticker', visibles.filter(esQR), true) + grupo('A mano', visibles.filter((x) => !esQR(x)), false) +
      (!visibles.length ? '<div class="vacio"><p>' + (salio() ? 'Todavía no hay recarga.' : 'La lista está vacía: leé los bidones y se van sumando.') + '</p></div>' : '') +
      (volvio() ? '' : '<button type="button" class="btn btn-sec btn-chico sa-otro" id="sa-otro">' + ico('mas') + 'Sumar a mano otro producto</button>');

    const lista = movs.filter((m) => ocupa(m) && !m.rechazado).sort((a, b) => (a.cuando < b.cuando ? 1 : -1));
    $('#sa-leidos-t').textContent = 'Códigos leídos (' + lista.length + ')';
    $('#sa-leidos').hidden = !lista.length;
    $('#sa-leidos-l').innerHTML = !$('#sa-leidos').open ? '' : '<ul class="sa-codigos">' + lista.map((m) => '<li><span><b>' + esc(m.codigo) + '</b> ' + esc(m.nombre || 'a confirmar') +
      ' <span class="sutil">' + hora(m.cuando) + (m.paso === 'recarga' ? ' · recarga' : '') + '</span>' + (m.anomalia ? ' ' + pildora(m.anomalia === 'vendido' ? 'Figuraba vendido' : 'Estaba en otro camión', 'aviso') : '') + '</span>' +
      (volvio() || (salio() && m.paso === 'salida') ? '' : '<button type="button" class="btn btn-sec btn-chico" data-sacar="' + esc(m.codigo) + '">Sacar</button>') + '</li>').join('') + '</ul>';

    const suma = productos.reduce((a, x) => a + total(x.id), 0);
    const meta = productos.reduce((a, x) => a + (objetivo(x.id) || 0), 0);
    const envio = prueba ? '' : pendientes ? pildora(plural(pendientes, 'pendiente de enviar', 'pendientes de enviar'), 'aviso', 'sin-nube') : pildora('Todo enviado', 'bien', 'nube');
    $('#sa-pie').innerHTML = '<div class="pie-texto"><span><b>' + (salio() ? '+' : '') + fmt(suma) + '</b>' + (salio() ? ' de recarga' : ' / ' + fmt(meta)) + '</span>' + envio + '</div><div class="pie-botones">' +
      (volvio() ? '<a class="btn btn-sec" href="#/j/' + fecha + '/' + encodeURIComponent(repartoId) + '">Ver planilla</a>'
        : salio() ? (j.salidaQR ? '<button type="button" class="btn btn-sec" id="sa-reabrir">' + ico('editar') + 'Corregir la salida</button>' : '') +
            '<a class="btn btn-primario" href="#/hoy/' + fecha + '">' + ico('ok') + 'Listo</a>'
          : '<button type="button" class="btn btn-primario" id="sa-cerrar"' + (suma || porConfirmar.length ? '' : ' disabled') + '>' + ico('candado') + 'Cerrar carga</button>') + '</div>';
  }

  // ── Acciones ─────────────────────────────────────────────────────────────
  function sumarMano(pid, d) {
    const v = Math.max(0, aMano(pid) + d);
    empezar();
    if (salio()) { guardar({ items: { [pid]: { aManoRec: v } } }); alDiaRecarga(); } else guardar({ items: { [pid]: { aMano: v } } });
    pintar();
  }

  async function cerrar() {
    const leidos = contarLeidos(movs, 'salida');
    const cambios = cerrarSalida({ idsProductos: productos.map((p) => p.id), objetivo, leidos, items: (j && j.items) || {} });
    const difs = productos.filter((p) => cambios[p.id] && cambios[p.id].plan !== cambios[p.id].salida).map((p) => {
      const { plan, salida } = cambios[p.id];
      return '<li>' + esc(nombreDe(p)) + ': <b>' + fmt(salida) + '</b> de ' + fmt(plan) + ' · ' + (salida < plan ? 'faltan ' + fmt(plan - salida) : 'hay ' + fmt(salida - plan) + ' de más') + '</li>';
    });
    const total = Object.values(cambios).reduce((a, c) => a + c.salida, 0);
    const sinConfirmar = movs.filter((m) => m.porConfirmar && ocupa(m)).length;
    const ok = await confirmar('Cerrar carga', 'Salen <b>' + fmt(total) + '</b> unidades.' +
      (sinConfirmar ? '</p><p>Hay ' + plural(sinConfirmar, 'código', 'códigos') + ' a confirmar: se suman solos cuando vuelva internet.' : '') +
      (difs.length ? '</p><p>Diferencias con la lista (no frenan la salida):</p><ul class="lista-errores">' + difs.join('') + '</ul><p>' : '</p><p>Coincide con la lista.'), 'Cerrar carga');
    if (!ok) return;
    guardar({ items: cambios, pasos: { salida: ahoraISO() }, salidaQR: true, cargoUsuario: app.store.usuario });
    toast('Carga cerrada. ¡Buen reparto!', 'bien');
    location.hash = '#/hoy/' + fecha;
  }

  async function reabrir() {
    const ok = await confirmar('Corregir la salida', 'La carga vuelve a quedar abierta para leer o sacar bidones. Cuando termines, tocá <b>Cerrar carga</b> de nuevo.', 'Corregir');
    if (!ok) return;
    guardar({ items: reabrirSalida(j.items), pasos: { salida: null }, salidaQR: false });
    ultimo = null;
    esperando();
    pintar();
  }

  async function otroProducto() {
    const quedan = productos.filter((p) => !raiz.querySelector('#sa-lista [data-id="' + CSS.escape(p.id) + '"]'));
    const r = await dialogo({
      titulo: 'Sumar a mano otro producto',
      html: '<label class="campo"><span>Producto</span><select id="sa-sel">' + quedan.map((p) => '<option value="' + esc(p.id) + '">' + esc((p.codigo ? p.codigo + ' · ' : '') + nombreDe(p)) + '</option>').join('') + '</select></label>',
      botones: [{ texto: 'Cancelar', valor: null, clase: 'btn-sec' }, { texto: 'Sumar', valor: 'si', clase: 'btn-primario' }]
    });
    if (r !== 'si') return;
    const pid = document.getElementById('sa-sel').value;
    extras.add(pid); abiertos.add(pid);
    sumarMano(pid, 1);
  }

  async function escribir() {
    const espera = dialogo({
      titulo: 'Escribir un código',
      html: '<label class="campo"><span>El que está al costado del QR</span><input type="text" id="sa-codigo" autofocus autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="SH000123" /></label>',
      botones: [{ texto: 'Cancelar', valor: null, clase: 'btn-sec' }, { texto: 'Sumar', valor: 'si', clase: 'btn-primario' }]
    });
    const inp = document.getElementById('sa-codigo');
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); document.getElementById('dialogo').close('1'); } });
    if (await espera !== 'si') return;
    // Se pueden saltear los ceros, y las letras si hay un solo bidón con ese número.
    const v = inp.value.trim();
    if (!v) return;
    const iguales = /^\d{1,6}$/.test(v) ? codigos.conNumero(Number(v)) : null;
    if (iguales && iguales.length !== 1) { mostrar({ tono: 'alerta', titulo: 'Faltan las dos letras', detalle: iguales.length ? 'Con ese número hay ' + iguales.slice(0, 4).join(', ') + '.' : 'Escribí el código entero, como está en el sticker.' }); return; }
    leer(iguales ? iguales[0] : completarCodigo(v) || v);
  }

  async function cambiarCamara() {
    const caja = $('#sa-video');
    const b = $('#sa-camara');
    if (camara) { camara(); camara = null; caja.hidden = true; b.querySelector('span').textContent = 'Usar la cámara'; return; }
    b.disabled = true;
    caja.hidden = false;
    try {
      const apagar = await abrirCamara(caja.querySelector('video'), (x) => leer(x));
      if (!sigueVigente()) { apagar(); return; }
      camara = apagar;
      b.querySelector('span').textContent = 'Apagar la cámara';
    } catch (e) { console.warn(e); caja.hidden = true; toast(errorCamara(e), 'mal'); }
    b.disabled = false;
  }

  raiz.addEventListener('click', (e) => {
    prepararSonido();
    const b = e.target.closest('button');
    if (!b) return;
    const f = b.closest('[data-id]');
    if (b.dataset.forzar) { const a = alertas.find((x) => x.codigo === b.dataset.forzar); if (a) leer(a.codigo, a.tipo); }
    else if (b.dataset.mano) sumarMano(f.dataset.id, Number(b.dataset.mano));
    else if ('todo' in b.dataset) { const pid = f.dataset.id; sumarMano(pid, objetivo(pid) - (contarLeidos(movs, 'salida')[pid] || 0) - aMano(pid)); }
    else if ('abrir' in b.dataset) { abiertos.add(f.dataset.id); pintar(); }
    else if (b.dataset.sacar) {
      const m = movs.find((x) => x.codigo === b.dataset.sacar && ocupa(x));
      if (!m) return;
      tomados.delete(m.codigo);
      anterior = { texto: '', cuando: 0 }; // si lo vuelven a leer enseguida, cuenta
      movs = movs.map((x) => (x === m ? { ...m, sacado: ahoraISO() } : x));
      datos.sacar([m], () => toast('No se pudo sacar ' + m.codigo, 'mal'));
      if (salio()) alDiaRecarga();
      toast(m.codigo + ' ya no está en esta carga');
      pintar();
    } else if (b.id === 'sa-cerrar') cerrar();
    else if (b.id === 'sa-reabrir') reabrir();
    else if (b.id === 'sa-otro') otroProducto();
    else if (b.id === 'sa-escribir') escribir();
    else if (b.id === 'sa-camara') cambiarCamara();
  });
  $('#sa-leidos').addEventListener('toggle', pintar);

  function esperando() {
    $('#sa-ultimo').className = 'sa-ultimo sa-espera';
    $('#sa-ultimo').innerHTML = ico('qr') + '<div class="sa-texto"><b class="sa-tit">' + (volvio() ? 'Carga terminada' : 'Listo para leer') + '</b><span>' +
      (volvio() ? '' : 'Leé todos los bidones del camión, también los que quedaron de ayer.') + '</span></div>';
  }

  esperando();
  pintar();

  const dejarMovs = datos.escucharCarga(id, (x) => {
    movs = x.movs;
    pendientes = x.pendientes;
    movs.forEach((m) => { if (!ocupa(m)) tomados.delete(m.codigo); });
    if (salio()) alDiaRecarga();
    pintar();
  });
  const dejarJornada = app.store.escucharJornada(id, (remoto) => {
    if (!remoto) return;
    j = remoto;
    app.cache.set(id, remoto);
    pintar();
  });
  codigos.alCambiar = debounce(() => { if (sigueVigente()) pintar(); }, 300);
  const apagarLector = escucharLector((x) => leer(x));
  // Que la tablet no apague la pantalla en el medio de la carga
  let despierta = null;
  const mantener = async () => { try { if (navigator.wakeLock && document.visibilityState === 'visible') despierta = await navigator.wakeLock.request('screen'); } catch (e) { /* nada */ } };
  mantener();
  document.addEventListener('visibilitychange', mantener);

  return () => {
    apagarLector();
    codigos.alCambiar = null;
    if (camara) camara();
    if (dejarMovs) dejarMovs();
    if (dejarJornada) dejarJornada();
    document.removeEventListener('visibilitychange', mantener);
    if (despierta) despierta.release().catch(() => {});
  };
}
