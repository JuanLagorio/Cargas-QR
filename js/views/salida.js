// ── Cargar el camión leyendo los QR ────────────────────────────────────────
// Dos momentos con la misma pantalla: la salida (hasta "Cerrar carga") y la recarga
// (lo que se suma después). Todo se guarda en el equipo al instante, haya señal o no.
import { esc, fmt, plural, fechaLarga, capitalizar, jornadaId, debounce } from '../util.js';
import { estado } from '../calc.js';
import { predecirJornada } from '../predict.js';
import { ordenarProductos } from '../catalogo.js';
import { fusionar } from '../store.js';
import { datosDelDia, datosPrevios } from '../hojas.js';
import { leerCodigo, esDePrueba } from '../codigos.js';
import { leerCodigoCarga, codigoCarga } from '../qr.js';
import {
  evaluarLectura, SE_CARGA, SE_PUEDE_FORZAR, contarLeidos, cuenta, ocupa, enOtraCarga, cargaAbierta, aManoSalida, aManoRecarga,
  cerrarSalida, reabrirSalida, recargaAlDia, recalcular
} from '../carga.js';
import { textoPrimero } from '../planta.js';
import { sonar, prepararSonido } from '../lector.js';
import { ico, cuidarToque, toast, confirmar, miniatura, nombreProducto, pildora } from '../ui.js';
import {
  hora, diaMes, nombreDe, quien, planillaDe, marco, crearLectura, avisoSinCopia, avisosConfirmar, htmlAlertas, pildoraEnvio, filaMano, elegirProducto
} from './lectura.js';

const ahoraISO = () => new Date().toISOString();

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
  let completo = false;       // ¿lo que se ve es todo lo que hay en Firebase, o solo lo de este equipo?
  let alertas = [];           // lo que no se cargó, para revisar
  const tomados = new Set();  // códigos leídos recién, antes de que vuelva el guardado
  const abiertos = new Set(); // productos con los botones "a mano" a la vista
  const extras = new Set();   // productos agregados que no estaban en la lista
  const sacados = new Set();  // productos con algo sacado recién

  const productos = ordenarProductos(app.config.productos.filter((p) => p.activo !== false || (j && j.items && j.items[p.id])));
  const preds = predecirJornada(app.jornadas(), productos, repartoId, fecha, app.config.prediccion);
  const it = (pid) => (j && j.items && j.items[pid]) || {};
  const salio = () => !!(j && j.pasos && j.pasos.salida);
  const volvio = () => !!(j && j.pasos && (j.pasos.vuelta || j.pasos.cierre));
  const paso = () => (salio() ? 'recarga' : 'salida');
  const objetivo = (pid) => it(pid).salida ?? it(pid).pred ?? (preds[pid] ? preds[pid].sugerido : null) ?? 0;
  // Lo que volvió de otros camiones se usa primero. Los que tienen sticker se van
  // descontando a medida que se leen; del resto se sabe lo que se contó al volver.
  const volvieron = (app.volvio(fecha) || { porProducto: {} }).porProducto;
  function porUsar(pid, n, stock = codigos.enPlanta(), conSticker = codigos.conSticker()) {
    return conSticker.has(pid) ? (stock[pid] || {}).vueltos || 0 : Math.max(0, (volvieron[pid] || 0) - n);
  }
  const aMano = (pid) => (salio() ? aManoRecarga(it(pid)) : aManoSalida(it(pid)));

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
  const tocada = () => app.revisarLuego(id); // al salir de la pantalla se controla con el servidor
  const empezar = () => { if (!salio() && !(j && j.pasos && j.pasos.carga)) guardar({ pasos: { carga: ahoraISO() } }); };

  // ── Lecturas ─────────────────────────────────────────────────────────────
  const ocupados = () => { const s = new Set(movs.filter(ocupa).map((m) => m.codigo)); tomados.forEach((c) => s.add(c)); return s; };
  async function leer(texto, forzar = null) {
    if (L.repetida(texto) && !forzar) return;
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
      otra = await planillaDe(app, c.cargaId);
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
    tocada();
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
        // se leyó uno nuevo y todavía quedan de los que volvieron
        const antes = c.estado === 'EN_PLANTA' && !c.cargaId ? porUsar(c.productoId, n) : 0;
        mostrar({
          tono: 'ok', codigo, producto: prod, nombre: c.nombre,
          cuenta: p === 'recarga' ? '+' + n : n + (meta ? ' / ' + meta : ''),
          detalle: antes ? (antes === 1 ? 'Queda 1 que volvió: cargalo primero.' : 'Quedan ' + antes + ' que volvieron: cargalos primero.') : p === 'recarga' ? 'Recarga' : !meta ? 'No estaba en la lista. Se cuenta igual.' : n > meta ? plural(n - meta, 'más que la lista', 'más que la lista') : n === meta ? '¡Completo!' : ''
        });
        if (p === 'recarga') alDiaRecarga();
        // el otro camión lo descuenta, aunque ya haya cerrado
        if (anomalia === 'otro-camion') { app.hayPorConfirmar = true; setTimeout(() => app.resolverEscaneos(), 300); }
      }
      toque.repintar();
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
    if (hoja) { a.titulo = 'Esa hoja es de otra carga'; a.detalle = quien(app, jornadaId(hoja.fecha, hoja.repartoId)) + '. Para cambiar, volvé a Repartos.'; }
    else if (r.tipo === 'ajeno') { a.titulo = 'No es un sticker de bidón'; a.detalle = 'Se leyó: ' + String(texto).slice(0, 40); }
    else if (r.tipo === 'otro-modo') { a.titulo = prueba ? 'Es un sticker de verdad' : 'Es un sticker de prueba'; a.detalle = 'No se cuenta ' + (prueba ? 'en el modo prueba.' : 'en las cargas de verdad.'); }
    else if (r.tipo === 'no-existe') { a.titulo = 'Ese código no existe'; a.detalle = 'No se contó. Ponele un sticker nuevo.'; }
    else if (r.tipo === 'anulado') { a.titulo = 'Sticker anulado'; a.detalle = 'No se contó. Ponele un sticker nuevo.'; }
    else if (r.tipo === 'vendido') { a.titulo = 'Figuraba vendido' + (r.cuando ? ' el ' + diaMes(r.cuando) : ''); a.detalle = 'Puede ser un sticker viejo sin tapar.'; a.accion = 'Cargar igual'; }
    else if (r.tipo === 'otro-camion') { a.titulo = 'Está en otro camión'; a.detalle = quien(app, r.cargaId) + '.'; a.accion = 'Pasarlo a este camión'; }
    if (codigo) alertas = [a, ...alertas.filter((x) => x.codigo !== codigo)].slice(0, 30);
    mostrar(a);
    toque.repintar();
  }

  // ── Recarga: el número de la planilla sigue solo a lo leído ──────────────
  const alDiaRecarga = debounce(() => {
    if (!salio() || volvio()) return;
    const cambios = recargaAlDia({ leidos: contarLeidos(movs, 'recarga'), items: (j && j.items) || {} });
    // Sin señal puede faltar lo que leyó otra tablet: no se baja ningún número por eso.
    if (!completo) Object.keys(cambios).forEach((pid) => { if (cambios[pid].recQR < (it(pid).recQR || 0) && !sacados.has(pid)) delete cambios[pid]; });
    if (Object.keys(cambios).length) guardar({ items: cambios });
  }, 300);

  // ── Pantalla ─────────────────────────────────────────────────────────────
  main.innerHTML = marco(fecha);
  const raiz = main.firstElementChild;
  const $ = (s) => raiz.querySelector(s);

  const L = crearLectura({ raiz, codigos, alLeer: (x) => leer(x), sigueVigente });
  const mostrar = L.mostrar;

  function fila(p, n, conQR, stock, conSticker) {
    const pid = p.id;
    const mano = aMano(pid);
    const meta = salio() ? null : objetivo(pid);
    const clase = salio() ? '' : meta && n === meta ? 'sa-completa' : n > meta ? 'sa-demas' : '';
    const botones = !conQR || abiertos.has(pid);
    const primero = salio() ? '' : textoPrimero(porUsar(pid, n, stock, conSticker), meta - n);
    return '<div class="sa-fila ' + clase + '" data-id="' + esc(pid) + '">' + miniatura(p) +
      '<div class="sa-nombre"><span class="fila-nombre">' + nombreProducto(p) + '</span>' +
        (conQR && mano ? '<span class="sutil chico">' + fmt(mano) + ' a mano</span>' : '') + (primero ? '<span class="primero">' + ico('vuelta') + primero + '</span>' : '') + '</div>' +
      '<div class="sa-num"><b>' + (salio() ? '+' : '') + fmt(n) + '</b>' + (salio() ? '<span class="sutil"> · salió ' + fmt(it(pid).salida || 0) + '</span>' : '<span class="sutil"> / ' + fmt(meta) + '</span>') +
        (clase === 'sa-completa' ? ico('ok') : '') + '</div>' +
      (botones && !volvio() ? filaMano(nombreDe(p), { faltan: meta - n, todos: 'Están los ' + fmt(meta) })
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
    // Dos tablets sin señal leyeron el mismo bidón en dos camiones: recién se ve al juntarse.
    // (Si figura donde estaba antes de leerlo acá, es que todavía no se actualizó.)
    const enOtro = volvio() ? [] : movs.filter((m) => {
      const c = cuenta(m) && codigos.enMemoria(m.codigo);
      return c && enOtraCarga(c, id) && !(m.antes && m.antes.cargaId === c.cargaId);
    });
    $('#sa-avisos').innerHTML =
      avisoSinCopia(app) +
      (volvio() ? '<div class="aviso">' + ico('info') + '<p>Esta carga ya volvió: queda solo para mirar.</p></div>'
        : salio() ? '<div class="aviso">' + ico('camion') + '<p>Salió a las <b>' + hora(j.pasos.salida) + '</b>. Lo que leas ahora se suma como <b>recarga</b>.</p></div>'
          : e === 'pendiente' || e === 'borrador' ? '<div class="aviso">' + ico('info') + '<p>La lista todavía es la sugerida: nadie la confirmó. Se puede cargar igual.</p>' +
            '<a class="btn btn-sec btn-chico" href="#/j/' + fecha + '/' + encodeURIComponent(repartoId) + '">Ver la lista</a></div>' : '') +
      (enOtro.length ? '<div class="aviso aviso-mal">' + ico('alerta') + '<p><b>Leídos también en otro camión:</b> ' + enOtro.map((m) => esc(m.codigo) + ' (' + esc(quien(app, codigos.enMemoria(m.codigo).cargaId)) + ')').join(', ') +
        '. Si no están acá, sacalos en <b>Códigos leídos</b>.</p></div>' : '') +
      avisosConfirmar(movs.filter(ocupa));

    $('#sa-alertas').innerHTML = volvio() ? '' : htmlAlertas('No se cargaron', alertas);

    const conSticker = codigos.conSticker();
    const stock = codigos.enPlanta();
    const visibles = productos.filter((x) => total(x.id) > 0 || extras.has(x.id) || (salio() ? false : objetivo(x.id) > 0));
    const grupo = (titulo, ps, conQR) => (ps.length ? '<h2 class="sa-grupo">' + titulo + '</h2><div class="grupo">' + ps.map((x) => fila(x, total(x.id), conQR, stock, conSticker)).join('') + '</div>' : '');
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
    const envio = pildoraEnvio(prueba, pendientes);
    L.avance(suma, salio() ? 0 : meta, 'Cargados ' + fmt(suma) + ' de ' + fmt(meta));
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
    const contado = () => cerrarSalida({ idsProductos: productos.map((p) => p.id), objetivo, leidos: contarLeidos(movs, 'salida'), items: (j && j.items) || {} });
    const cambios = contado();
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
    guardar({ items: contado(), pasos: { salida: ahoraISO() }, salidaQR: true, cargoUsuario: app.store.usuario });
    toast('Carga cerrada. ¡Buen reparto!', 'bien');
    location.hash = '#/hoy/' + fecha;
  }

  async function reabrir() {
    const ok = await confirmar('Corregir la salida', 'La carga vuelve a quedar abierta para leer o sacar bidones. Cuando termines, tocá <b>Cerrar carga</b> de nuevo.', 'Corregir');
    if (!ok) return;
    guardar({ items: reabrirSalida(j.items), pasos: { salida: null }, salidaQR: false });
    esperando();
    pintar();
  }

  async function otroProducto() {
    const quedan = productos.filter((p) => !raiz.querySelector('#sa-lista [data-id="' + CSS.escape(p.id) + '"]'));
    const pid = await elegirProducto(quedan);
    if (!pid) return;
    extras.add(pid); abiertos.add(pid);
    sumarMano(pid, 1);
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
      sacados.add(m.productoId);
      L.olvidar();
      tocada();
      movs = movs.map((x) => (x === m ? { ...m, sacado: ahoraISO() } : x));
      datos.sacar([m], () => toast('No se pudo sacar ' + m.codigo, 'mal'));
      if (salio()) alDiaRecarga();
      toast(m.codigo + ' ya no está en esta carga');
      pintar();
    } else if (b.id === 'sa-cerrar') cerrar();
    else if (b.id === 'sa-reabrir') reabrir();
    else if (b.id === 'sa-otro') otroProducto();
    else if (b.id === 'sa-escribir') L.escribir();
    else if (b.id === 'sa-camara') L.cambiarCamara();
  });
  $('#sa-leidos').addEventListener('toggle', pintar);

  function esperando() {
    if (volvio()) L.esperando('Carga terminada', '');
    else L.esperando('Listo para leer', 'Leé todos los bidones del camión, también los que quedaron de ayer.');
  }

  esperando();
  pintar();

  const toque = cuidarToque(pintar);
  const dejarMovs = datos.escucharCarga(id, (x) => {
    movs = x.movs;
    pendientes = x.pendientes;
    completo = x.completo;
    movs.forEach((m) => { if (!ocupa(m)) tomados.delete(m.codigo); });
    if (salio() && completo) {
      // otra tablet pudo leer algo sin señal y recién llega: se corrige también la salida
      const items = recalcular(j, movs);
      if (Object.keys(items).length && !volvio()) guardar({ items });
    }
    toque.repintar();
  });
  const dejarJornada = app.store.escucharJornada(id, (remoto) => {
    if (!remoto) return;
    j = remoto;
    app.cache.set(id, remoto);
    toque.repintar();
  });
  codigos.alCambiar = debounce(() => { if (sigueVigente()) toque.repintar(); }, 300);
  const apagar = L.encender();

  return () => {
    apagar();
    toque.dejar();
    codigos.alCambiar = null;
    if (dejarMovs) dejarMovs();
    if (dejarJornada) dejarJornada();
  };
}
