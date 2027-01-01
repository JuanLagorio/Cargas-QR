// ── La vuelta del camión leyendo los QR ────────────────────────────────────
// Se leen los bidones que volvieron y se cuenta a mano lo que no lleva sticker. Al cerrar,
// lo que salió y no volvió queda vendido. Todo se guarda en el equipo al instante, haya
// señal o no.
import { esc, fmt, plural, fechaLarga, capitalizar, jornadaId, debounce } from '../util.js';
import { estado, cargado } from '../calc.js';
import { ordenarProductos } from '../catalogo.js';
import { fusionar } from '../store.js';
import { datosDelDia } from '../hojas.js';
import { leerCodigo, esDePrueba } from '../codigos.js';
import { leerCodigoCarga, codigoCarga } from '../qr.js';
import { cuenta, contarLeidos, enOtraCarga, cargaAbierta } from '../carga.js';
import {
  evaluarVuelta, volvio, vendida, contarVuelta, aManoVuelta, itemsVuelta, emparejar, anomaliasVuelta, planillaAlDia
} from '../vuelta.js';
import { pedido, hayQuePedir } from '../mobility.js';
import { sonar, prepararSonido } from '../lector.js';
import { ico, cuidarToque, toast, confirmar, dialogo, miniatura, nombreProducto, pildora } from '../ui.js';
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
  const enlace = (donde) => '#/' + donde + '/' + fecha + '/' + encodeURIComponent(repartoId);

  main.innerHTML = '<div class="vacio sutil">Preparando la vuelta…</div>';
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
  let alertas = [];           // lo que no se contó, para revisar
  const tomados = new Set();  // códigos leídos recién, antes de que vuelva el guardado
  const abiertos = new Set(); // productos con los botones "a mano" a la vista
  const extras = new Set();   // productos agregados que no estaban en la salida

  const productos = ordenarProductos(app.config.productos.filter((p) => p.activo !== false || (j && j.items && j.items[p.id])));
  const it = (pid) => (j && j.items && j.items[pid]) || {};
  const pasos = () => (j && j.pasos) || {};
  const salio = () => !!pasos().salida;
  const cerrada = () => !!(pasos().vuelta || pasos().cierre);
  // ¿La salida se hizo con QR? Si se hizo a mano no hay lista de códigos para comparar.
  const salidaLeida = () => !!(j && j.salidaQR) || movs.some(cuenta);
  const totalCargado = () => productos.reduce((a, p) => a + cargado(it(p.id)), 0);

  function guardar(cambios) {
    j = fusionar(j || { id }, cambios);
    app.guardar(id, cambios);
  }
  const empezar = () => { if (!pasos().conteo) guardar({ pasos: { conteo: ahoraISO() } }); };

  // ── Lecturas ─────────────────────────────────────────────────────────────
  const leidos = () => { const s = new Set(movs.filter(volvio).map((m) => m.codigo)); tomados.forEach((c) => s.add(c)); return s; };

  async function leer(texto, forzar = null) {
    if (L.repetida(texto) && !forzar) return;
    if (!salio()) { mostrar({ tono: 'alerta', titulo: 'Esta carga todavía no salió', detalle: 'Primero hay que cerrar la carga.' }); return; }
    if (cerrada()) { mostrar({ tono: 'alerta', titulo: 'La vuelta ya está cerrada', detalle: 'Para sumar o sacar algo, tocá Corregir la vuelta.' }); return; }
    const codigo = leerCodigo(texto);
    const subio = codigo && movs.find((m) => cuenta(m) && m.codigo === codigo);
    const nuevo = codigo && !leidos().has(codigo);
    let c = codigo ? codigos.enMemoria(codigo) : null;
    let seguro = true;
    if (nuevo && !c && !subio && esDePrueba(codigo) === prueba) {
      mostrar({ tono: 'espera', titulo: 'Buscando ' + codigo + '…' }, false);
      ({ c, seguro } = await codigos.buscar(codigo));
      if (!sigueVigente()) return;
    }
    let otraAbierta = false;
    if (nuevo && !subio && !salidaLeida() && enOtraCarga(c, id)) {
      const otra = await planillaDe(app, c.cargaId);
      if (!sigueVigente()) return;
      otraAbierta = otra === undefined || cargaAbierta(otra);
    }
    const r = evaluarVuelta({ texto, prueba, c, seguro, cargaId: id, movs, leidos: leidos(), salidaLeida: salidaLeida(), otraAbierta });
    if (['ok', 'a-confirmar'].includes(r.tipo) || (forzar && r.tipo === forzar)) sumar(r, c || subio);
    else avisar(r, c, texto);
  }

  function sumar(r, c) {
    const codigo = r.codigo;
    tomados.add(codigo);
    alertas = alertas.filter((a) => a.codigo !== codigo);
    empezar();
    app.revisarLuego(id);
    const anomalia = r.tipo === 'no-salio' ? r.tipo : null;
    const conVenta = movs.some((m) => vendida(m) && m.codigo === codigo);
    datos.devolver({ codigo, c, cargaId: id, anomalia, conVenta }, () => {
      tomados.delete(codigo);
      sonar('alerta');
      mostrar({ tono: 'alerta', titulo: codigo + ' no se guardó', detalle: 'Firebase lo rechazó. Leelo de nuevo.' }, false);
    }).then((m) => {
      if (!movs.some((x) => x.id === m.id && volvio(x))) movs = [...movs.filter((x) => x.id !== m.id), m];
      if (!c) {
        app.hayPorConfirmar = true;
        setTimeout(() => app.resolverEscaneos(), 4000);
        mostrar({ tono: 'repetido', titulo: 'Anotado, a confirmar', codigo, detalle: 'No hay señal y este código no está en el equipo. Se revisa solo cuando vuelva internet.' });
      } else {
        const n = (contarVuelta(movs)[c.productoId] || 0) + aManoVuelta(it(c.productoId));
        const salieron = cargado(it(c.productoId));
        mostrar({
          tono: 'ok', codigo, producto: app.producto(c.productoId), nombre: c.nombre, cuenta: n + ' de ' + salieron,
          detalle: anomalia ? 'Agregado igual: queda anotado en la hoja de control.' : n > salieron ? 'Volvieron más de los que salieron.' : ''
        });
      }
      toque.repintar();
    });
  }

  function avisar(r, c, texto) {
    const codigo = r.codigo;
    if (r.tipo === 'repetido') {
      const m = movs.find((x) => x.codigo === codigo && volvio(x));
      mostrar({ tono: 'repetido', titulo: 'Ya leído', codigo, nombre: m && m.nombre, detalle: 'No se contó de nuevo.' });
      return;
    }
    const hoja = r.tipo === 'ajeno' ? leerCodigoCarga(texto, app.config.repartos) : null;
    if (hoja && codigoCarga(hoja.fecha, hoja.repartoId) === codigoCarga(fecha, repartoId)) {
      mostrar({ tono: 'repetido', titulo: 'Es la hoja de esta carga', detalle: 'Ya está abierta: leé los bidones que volvieron.' });
      return;
    }
    const a = { codigo, tipo: r.tipo, nombre: c && c.nombre, tono: 'alerta', titulo: '', detalle: '' };
    if (hoja) { a.titulo = 'Esa hoja es de otra carga'; a.detalle = quien(app, jornadaId(hoja.fecha, hoja.repartoId)) + '. Para cambiar, volvé a Repartos.'; }
    else if (r.tipo === 'ajeno') { a.titulo = 'No es un sticker de bidón'; a.detalle = 'Se leyó: ' + String(texto).slice(0, 40); }
    else if (r.tipo === 'otro-modo') { a.titulo = prueba ? 'Es un sticker de verdad' : 'Es un sticker de prueba'; a.detalle = 'No se cuenta ' + (prueba ? 'en el modo prueba.' : 'en las cargas de verdad.'); }
    else if (r.tipo === 'no-existe') { a.titulo = 'Ese código no existe'; a.detalle = 'No se contó.'; }
    else if (r.tipo === 'anulado') { a.titulo = 'Sticker anulado'; a.detalle = 'No se contó.'; }
    else {
      a.titulo = 'No salió en este camión';
      a.detalle = c.estado === 'EN_CAMION' && c.cargaId ? 'Figura en ' + quien(app, c.cargaId) + '.'
        : c.estado === 'VENDIDO' ? 'Figuraba vendido' + (c.cuando ? ' el ' + diaMes(c.cuando) : '') + '.' : 'Figuraba en planta.';
      a.accion = 'Agregar igual';
    }
    if (codigo) alertas = [a, ...alertas.filter((x) => x.codigo !== codigo)].slice(0, 30);
    mostrar(a);
    toque.repintar();
  }

  // ── Pantalla ─────────────────────────────────────────────────────────────
  main.innerHTML = marco(fecha);
  const raiz = main.firstElementChild;
  const $ = (s) => raiz.querySelector(s);
  const L = crearLectura({ raiz, codigos, alLeer: (x) => leer(x), sigueVigente });
  const mostrar = L.mostrar;

  function fila(p, n, conQR) {
    const pid = p.id;
    const mano = aManoVuelta(it(pid));
    const salieron = cargado(it(pid));
    const fija = cerrada() || !salio();
    return '<div class="sa-fila ' + (n > salieron ? 'sa-demas' : '') + '" data-id="' + esc(pid) + '">' + miniatura(p) +
      '<div class="sa-nombre"><span class="fila-nombre">' + nombreProducto(p) + '</span>' +
        (conQR && mano ? '<span class="sutil chico">' + fmt(mano) + ' a mano</span>' : '') + '</div>' +
      '<div class="sa-num"><b>' + fmt(n) + '</b><span class="sutil"> de ' + fmt(salieron) + '</span></div>' +
      (fija ? '' : !conQR || abiertos.has(pid) ? filaMano(nombreDe(p), { faltan: salieron - n, todos: salieron === 1 ? 'Volvió' : 'Volvieron los ' + fmt(salieron) })
        : '<button type="button" class="btn-link chico sa-abrir" data-abrir aria-label="Sumar a mano – ' + esc(nombreDe(p)) + '">+ A mano</button>') + '</div>';
  }

  function pintar() {
    const deVuelta = contarVuelta(movs);
    const salieronLeidos = [contarLeidos(movs, 'salida'), contarLeidos(movs, 'recarga')];
    const total = (pid) => (deVuelta[pid] || 0) + aManoVuelta(it(pid));
    // Con la vuelta anotada a mano en la planilla no hay lecturas: se muestra lo anotado.
    const aLaVista = (pid) => (cerrada() && !(j && j.vueltaQR) ? Number(it(pid).vuelta) || 0 : total(pid));
    const d = datosDelDia(app, j, fecha, repartoId);
    $('#sa-titulo').textContent = reparto.nombre + ' · vuelta';
    $('#sa-sub').innerHTML = capitalizar(fechaLarga(fecha)) + [d.camion && 'Camión ' + d.camion, d.vendedor, d.acompanante].filter(Boolean).map((x) => ' · ' + esc(x)).join('');

    const lista = movs.filter(volvio);
    const nada = !lista.length && !productos.some((p) => total(p.id));
    $('#sa-avisos').innerHTML = avisoSinCopia(app) +
      (!salio() ? '<div class="aviso">' + ico('info') + '<p><b>Esta carga todavía no salió.</b> ' + (pasos().carga ? 'Se leyeron bidones pero falta tocar <b>Cerrar carga</b>.' : 'Primero hay que cargar el camión.') + '</p>' +
          '<a class="btn btn-sec btn-chico" href="' + enlace('salida') + '">Ir a la carga</a></div>'
        : cerrada() ? '<div class="aviso">' + ico('ok') + '<p>Vuelta cerrada' + (pasos().vuelta ? ' a las <b>' + hora(pasos().vuelta) + '</b>' : '') + (j.vueltaQR ? '.' : ', anotada a mano.') + '</p></div>'
          : nada ? '<div class="aviso">' + ico('camion') + '<p>Salió a las <b>' + hora(pasos().salida) + '</b> con <b>' + fmt(totalCargado()) + '</b>. Lo que no se cuente acá queda como <b>vendido</b>.' +
              (salidaLeida() ? '' : ' La salida se anotó a mano: no se puede controlar bidón por bidón.') + '</p>' +
              '<a class="btn btn-sec btn-chico" href="' + enlace('salida') + '">Sumar una recarga</a></div>' : '') +
      avisosConfirmar(lista);

    $('#sa-alertas').innerHTML = cerrada() ? '' : htmlAlertas('No se contaron', alertas);

    const conSticker = codigos.conSticker();
    const esQR = (p) => deVuelta[p.id] > 0 || salieronLeidos.some((x) => x[p.id] > 0) || (!salidaLeida() && conSticker.has(p.id));
    const visibles = productos.filter((p) => cargado(it(p.id)) > 0 || aLaVista(p.id) > 0 || extras.has(p.id));
    const grupo = (titulo, ps, conQR) => (ps.length ? '<h2 class="sa-grupo">' + titulo + '</h2><div class="grupo">' + ps.map((x) => fila(x, aLaVista(x.id), conQR)).join('') + '</div>' : '');
    $('#sa-lista').innerHTML = !salio() ? '' : grupo('Con sticker', visibles.filter(esQR), true) + grupo('A mano', visibles.filter((x) => !esQR(x)), false) +
      (cerrada() ? '' : '<button type="button" class="btn btn-sec btn-chico sa-otro" id="sa-otro">' + ico('mas') + 'Sumar a mano otro producto</button>');

    const enLista = lista.filter((m) => !m.rechazado).sort((a, b) => (a.cuando < b.cuando ? 1 : -1));
    $('#sa-leidos-t').textContent = 'Códigos leídos (' + enLista.length + ')';
    $('#sa-leidos').hidden = !enLista.length;
    $('#sa-leidos-l').innerHTML = !$('#sa-leidos').open ? '' : '<ul class="sa-codigos">' + enLista.map((m) => '<li><span><b>' + esc(m.codigo) + '</b> ' + esc(m.nombre || 'a confirmar') +
      ' <span class="sutil">' + hora(m.cuando) + '</span>' + (m.anomalia ? ' ' + pildora('No figuraba en la salida', 'aviso') : '') + '</span>' +
      (cerrada() ? '' : '<button type="button" class="btn btn-sec btn-chico" data-sacar="' + esc(m.codigo) + '">Sacar</button>') + '</li>').join('') + '</ul>';

    const suma = productos.reduce((a, p) => a + aLaVista(p.id), 0);
    L.avance(suma, salio() ? totalCargado() : 0, 'Volvieron ' + fmt(suma) + ' de ' + fmt(totalCargado()));
    $('#sa-pie').innerHTML = '<div class="pie-texto"><span>' + (suma === 1 ? 'Volvió' : 'Volvieron') + ' <b>' + fmt(suma) + '</b> de ' + fmt(totalCargado()) + '</span>' + pildoraEnvio(prueba, pendientes) + '</div><div class="pie-botones">' +
      (!salio() ? '<a class="btn btn-sec" href="#/hoy/' + fecha + '">Volver</a>'
        : cerrada() ? '<button type="button" class="btn btn-sec" id="sa-reabrir">' + ico('editar') + 'Corregir la vuelta</button>' +
            '<a class="btn btn-primario" href="' + enlace('j') + '?paso=control">Ver el control' + ico('adelante') + '</a>'
          : '<button type="button" class="btn btn-primario" id="sa-cerrar">' + ico('candado') + 'Cerrar vuelta</button>') + '</div>';
  }

  // ── Acciones ─────────────────────────────────────────────────────────────
  function sumarMano(pid, d) {
    empezar();
    guardar({ items: { [pid]: { aManoV: Math.max(0, aManoVuelta(it(pid)) + d) } } });
    pintar();
  }

  async function cerrar() {
    const contado = () => itemsVuelta({ items: j.items, leidos: contarVuelta(movs) });
    const items = contado();
    const volvieron = Object.values(items).reduce((a, x) => a + x.vuelta, 0);
    const salieron = totalCargado();
    const sinConfirmar = movs.filter((m) => m.porConfirmar && volvio(m)).length;
    const d = datosDelDia(app, j, fecha, repartoId);
    const antes = { controlo: d.controlo || '', nota: (j && j.notas) || '' };
    const usados = [...new Set(app.jornadas().map((x) => x.datos && x.datos.controlo).filter(Boolean))].sort();
    const espera = dialogo({
      titulo: 'Cerrar vuelta',
      html: '<p>' + (volvieron === 1 ? 'Volvió' : 'Volvieron') + ' <b>' + fmt(volvieron) + '</b> de <b>' + fmt(salieron) + '</b>. ' +
          (salieron > volvieron ? (salieron - volvieron === 1 ? 'Queda vendido <b>1</b>.' : 'Quedan vendidos <b>' + fmt(salieron - volvieron) + '</b>.') : '') + '</p>' +
        (volvieron ? '' : '<p><b>No se contó nada:</b> todo lo que salió queda como vendido.</p>') +
        (sinConfirmar ? '<p>Hay ' + plural(sinConfirmar, 'código', 'códigos') + ' a confirmar: se suman solos cuando vuelva internet.</p>' : '') +
        '<label class="campo"><span>Quién controló</span><input type="text" id="vu-quien" autocomplete="off" list="vu-usados" value="' + esc(antes.controlo) + '" /></label>' +
        '<datalist id="vu-usados">' + usados.map((v) => '<option value="' + esc(v) + '">').join('') + '</datalist>' +
        '<label class="campo"><span>Nota (opcional)</span><textarea id="vu-nota" class="area" rows="2" placeholder="Ej.: se regaló una lavandina, se rompió un bidón…">' + esc(antes.nota) + '</textarea></label>',
      botones: [{ texto: 'Seguir contando', valor: null, clase: 'btn-sec' }, { texto: 'Cerrar vuelta', valor: 'si', clase: 'btn-primario' }]
    });
    const inp = document.getElementById('vu-quien');
    const area = document.getElementById('vu-nota');
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); area.focus(); } });
    const r = await espera;
    const escrito = {
      ...(inp.value.trim() !== antes.controlo || (r === 'si' && antes.controlo) ? { datos: { ...(j.datos ? {} : d), controlo: inp.value.trim() } } : {}),
      ...(area.value.trim() !== antes.nota ? { notas: area.value.trim() } : {})
    };
    if (r !== 'si') { if (Object.keys(escrito).length) guardar(escrito); return; }
    app.revisarLuego(id);
    guardar({ ...escrito, items: contado(), pasos: { vuelta: ahoraISO() }, vueltaQR: true, anomalias: anomaliasVuelta(movs), ...(!prueba && hayQuePedir(j) ? pedido(ahoraISO()) : {}) });
    datos.vender(emparejar(movs).porVender, () => toast('No se pudo anotar lo vendido', 'mal'));
    toast('Vuelta cerrada', 'bien');
    location.hash = enlace('j') + '?paso=control';
  }

  async function reabrir() {
    const ok = await confirmar('Corregir la vuelta', 'La vuelta vuelve a quedar abierta para leer o sacar bidones' +
      (j.vueltaQR ? '' : '. Los bidones hay que leerlos: lo anotado a mano queda solo para lo que no lleva sticker') +
      '. Cuando termines, tocá <b>Cerrar vuelta</b> de nuevo.', 'Corregir');
    if (!ok) return;
    const items = {};
    if (!j.vueltaQR) {
      const conQR = new Set([...codigos.conSticker(), ...movs.filter(cuenta).map((m) => m.productoId)]);
      Object.entries(j.items || {}).forEach(([pid, x]) => { if (x && x.vuelta && !conQR.has(pid)) items[pid] = { aManoV: x.vuelta }; });
    }
    guardar({ items, pasos: { vuelta: null, cierre: null, conteo: pasos().conteo || ahoraISO() } });
    esperando();
    pintar();
  }

  raiz.addEventListener('click', async (e) => {
    prepararSonido();
    const b = e.target.closest('button');
    if (!b) return;
    const f = b.closest('[data-id]');
    if (b.dataset.forzar) { const a = alertas.find((x) => x.codigo === b.dataset.forzar); if (a) leer(a.codigo, a.tipo); }
    else if (b.dataset.mano) sumarMano(f.dataset.id, Number(b.dataset.mano));
    else if ('todo' in b.dataset) { const pid = f.dataset.id; sumarMano(pid, cargado(it(pid)) - (contarVuelta(movs)[pid] || 0) - aManoVuelta(it(pid))); }
    else if ('abrir' in b.dataset) { abiertos.add(f.dataset.id); pintar(); }
    else if (b.dataset.sacar) {
      const m = movs.find((x) => x.codigo === b.dataset.sacar && volvio(x));
      if (!m) return;
      tomados.delete(m.codigo);
      L.olvidar();
      app.revisarLuego(id);
      movs = movs.map((x) => (x === m ? { ...m, sacado: ahoraISO() } : x));
      datos.sacar([m], () => toast('No se pudo sacar ' + m.codigo, 'mal'));
      toast(m.codigo + ' ya no figura como vuelto');
      pintar();
    } else if (b.id === 'sa-cerrar') cerrar();
    else if (b.id === 'sa-reabrir') reabrir();
    else if (b.id === 'sa-otro') {
      const quedan = productos.filter((p) => !raiz.querySelector('#sa-lista [data-id="' + CSS.escape(p.id) + '"]'));
      const pid = await elegirProducto(quedan);
      if (pid) { extras.add(pid); abiertos.add(pid); sumarMano(pid, 1); }
    } else if (b.id === 'sa-escribir') L.escribir();
    else if (b.id === 'sa-camara') L.cambiarCamara();
  });
  $('#sa-leidos').addEventListener('toggle', pintar);

  function esperando() {
    if (cerrada()) L.esperando('Vuelta cerrada', '');
    else if (!salio()) L.esperando('Todavía no salió', '');
    else L.esperando('Listo para leer', 'Leé todos los bidones que volvieron en el camión.');
  }

  esperando();
  pintar();

  const toque = cuidarToque(pintar);
  const dejarMovs = datos.escucharCarga(id, (x) => {
    movs = x.movs;
    pendientes = x.pendientes;
    movs.forEach((m) => { if (m.tipo === 'vuelta' && m.sacado) tomados.delete(m.codigo); });
    // Otra tablet pudo leer algo sin señal, al salir o al volver, y recién llega.
    if (x.completo && j) {
      const cambios = planillaAlDia(j, movs);
      if (Object.keys(cambios).length) guardar(cambios);
    }
    toque.repintar();
  });
  const dejarJornada = app.store.escucharJornada(id, (remoto) => {
    if (!remoto) return;
    const antes = estado(j);
    j = remoto;
    app.cache.set(id, remoto);
    if (estado(j) !== antes && (cerrada() || antes !== 'ruta')) esperando();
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
