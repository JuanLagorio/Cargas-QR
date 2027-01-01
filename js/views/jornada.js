// ── Planilla de una jornada: Salida → Recarga → Vuelta → Control ───────────
import { esc, fmt, fmtSigno, num, normalizar, capitalizar, fechaLarga, fechaCorta,
  sumarDias, debounce, jornadaId, DIAS_PLURAL, diaSemana, hoyISO } from '../util.js';
import {
  estado, totales, controlFacturacion, filaProducto, cargado, tieneMovimiento, seControla, hayFacturacion, textoDiferencia
} from '../calc.js';
import { predecirJornada } from '../predict.js';
import { leerFacturacion } from '../importar.js';
import { mobilityDeEjemplo } from '../demo.js';
import { EN_CAMINO, pedido, hayQuePedir, situacion, vendedorDe } from '../mobility.js';
import { esBolsa, paquetes } from '../bolsas.js';
import { ordenarProductos } from '../catalogo.js';
import { fusionar } from '../store.js';
import { datosHoja, imprimirHojas, planillaImprimible, CAMPOS_DATOS, datosDelDia, datosPrevios, valoresUsados } from '../hojas.js';
import { resumenPlanta, cuandoVolvio, htmlPrimero } from '../planta.js';
import { ico, cuidarToque, toast, pildoraEstado, pildoraControl, miniatura, nombreProducto, dialogo, confirmar } from '../ui.js';

const PASOS = [
  { id: 'salida',  n: 1, nombre: 'Salida' },
  { id: 'recarga', n: 2, nombre: 'Recarga' },
  { id: 'vuelta',  n: 3, nombre: 'Vuelta' },
  { id: 'control', n: 4, nombre: 'Control' }
];
const GRILLA = 'grilla'; // la planilla entera, todas las columnas juntas

const AYUDA = {
  salida: 'Poné cuánto cargar de cada producto y confirmá la carga.',
  recarga: 'Sumá lo que se agrega al camión por pedidos que la app no conocía: tocá +1 o +2 en cada producto.',
  vuelta: 'Anotá cuánto volvió de cada producto. Lo que quede vacío se toma como 0 (se vendió todo).',
  control: 'Lo que se fue (salió menos volvió) tiene que coincidir con lo vendido: lo facturado en Mobility más lo vendido sin factura.',
  cierre: 'Lo que se fue de cada producto (salió menos volvió). Esta planilla viene del programa actual: no se compara con las ventas.',
  grilla: 'Toda la planilla junta, como la hoja impresa. Sirve también para pasar planillas viejas a mano.'
};

function pasoInicial(e) {
  return { pendiente: 'salida', borrador: 'salida', lista: 'salida', cargando: 'salida', ruta: 'recarga', contando: 'vuelta', vuelta: 'control', cerrada: 'control' }[e];
}

const ahoraISO = () => new Date().toISOString();
const cuando = (iso) => new Date(iso).toLocaleString('es-UY', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', ' a las');

export async function render({ app, main, params, sigueVigente }) {
  const { fecha, repartoId } = params;
  const id = jornadaId(fecha, repartoId);
  const reparto = app.reparto(repartoId);
  const opts = app.config.prediccion;

  main.innerHTML = '<div class="vacio sutil">Calculando la carga sugerida…</div>';
  await app.asegurarHistorial(fecha);
  try {
    const fresca = await app.store.getJornada(id);
    if (fresca) app.cache.set(id, fresca);
  } catch (e) { /* sin conexión: se usa la copia local */ }
  if (!sigueVigente()) return;

  // ── Estado local ─────────────────────────────────────────────────────────
  let j = app.cache.get(id) ? structuredClone(app.cache.get(id)) : null;
  let baseNueva = false;
  const conFact = () => seControla(j); // ¿se compara con las ventas? (las traídas del programa actual, no)
  let pend = {};          // cambios sin guardar: { productoId: { campo: valor } }
  let pendOtros = {};     // otros campos (pasos, notas)
  let paso = params.paso && (params.paso === GRILLA || PASOS.some((p) => p.id === params.paso)) ? params.paso : pasoInicial(estado(j));
  const filtro = { texto: '', ocultarCeros: false, soloDif: false, soloVolvio: false };

  const productos = app.config.productos.filter((p) => p.activo !== false || (j && j.items && j.items[p.id]));
  if (j && j.items) {
    Object.keys(j.items).forEach((pid) => {
      if (!productos.some((p) => p.id === pid)) productos.push({ id: pid, nombre: pid, medida: '', cat: 'otros' });
    });
  }
  ordenarProductos(productos).forEach((p, i) => { productos[i] = p; }); // orden de la grilla de papel
  const porId = Object.fromEntries(productos.map((p) => [p.id, p]));

  const preds = predecirJornada(app.jornadas(), productos, repartoId, fecha, opts);
  const hayPrediccion = Object.values(preds).some((p) => p.sugerido != null);

  // Lo anotado en Registro de Ventas (llega después, sin frenar la pantalla)
  let rv = null;

  // Lo que volvió el último día y lo que hay en planta. Lo que volvió sale de las planillas y
  // está enseguida; lo que hay en planta llega después, sin frenar la pantalla.
  let planta = resumenPlanta(app.volvio(fecha), null);
  const nombreVolvio = () => (planta.volvio ? cuandoVolvio(planta.volvio.dia, hoyISO()) : 'hoy');

  // ── Lectura de valores ───────────────────────────────────────────────────
  const it = (pid) => (j && j.items && j.items[pid]) || {};
  const salidaConfirmada = () => !!(j && j.pasos && j.pasos.salida);
  // La lista confirmada (el día antes) no es todavía la salida: el camión sale cuando se
  // cierra la carga con QR o se confirma la salida a mano.
  const listaConfirmada = () => !!(j && j.pasos && j.pasos.lista);
  const cargando = () => estado(j) === 'cargando';
  const contando = () => estado(j) === 'contando'; // se están leyendo los bidones que volvieron
  const enlaceQR = '#/salida/' + fecha + '/' + encodeURIComponent(repartoId);
  const enlaceVuelta = '#/vuelta/' + fecha + '/' + encodeURIComponent(repartoId);
  const vueltaConfirmada = () => !!(j && j.pasos && (j.pasos.vuelta || j.pasos.cierre));
  const cerrada = () => !!(j && j.pasos && j.pasos.cierre);
  // Después de confirmar, la salida y la vuelta quedan fijas (para no cambiarlas
  // de un toque sin querer); se corrigen con el botón Editar.
  const editando = { salida: false, vuelta: false };
  const fija = (campo) => (campo === 'salida' && (salidaConfirmada() || listaConfirmada() || cargando()) && !editando.salida) ||
    (campo === 'vuelta' && (vueltaConfirmada() || contando()) && !editando.vuelta);
  const sugerido = (pid) => (preds[pid] ? preds[pid].sugerido : null);
  function salidaMostrada(pid) {
    const v = it(pid).salida;
    if (v != null) return v;
    if (!salidaConfirmada()) return it(pid).pred ?? sugerido(pid);
    return null;
  }
  const esSugerida = (pid) => it(pid).salida == null && !salidaConfirmada();

  // ── Guardado ─────────────────────────────────────────────────────────────
  function crearBase() {
    j = { id, fecha, repartoId, items: {}, pasos: {}, notas: '', datos: datosPrevios(app, fecha, repartoId) };
    productos.forEach((p) => {
      const s = sugerido(p.id);
      if (s != null) j.items[p.id] = { pred: s };
    });
    baseNueva = true;
  }

  async function guardarAhora() {
    if (!baseNueva && !Object.keys(pend).length && !Object.keys(pendOtros).length) return;
    // "items" va solo si cambió algún producto: un items vacío borraría todos en Firebase
    let cambios = { ...pendOtros };
    if (Object.keys(pend).length) cambios.items = pend;
    if (baseNueva) {
      cambios = fusionar({ fecha, repartoId, pasos: j.pasos, notas: j.notas || '', datos: j.datos || {}, items: j.items }, cambios);
      baseNueva = false;
    }
    pend = {};
    pendOtros = {};
    await app.guardar(id, cambios);
  }
  const guardarLuego = debounce(guardarAhora, 500);

  function cambiar(pid, campo, valor) {
    if (!j) crearBase();
    if (campo === 'fact') dejarAMano();
    if (valor != null) valor = Math.max(0, Math.round(paquetes(pid, valor)));
    const antes = j.items[pid] || {};
    const habiaVentas = hayFacturacion(j);
    const cambio = { [campo]: valor };
    // Lo leído con QR no se toca: lo que se cambia acá es la parte a mano.
    if (campo === 'recarga' && (antes.recQR != null || antes.aManoRec != null)) cambio.aManoRec = Math.max(0, (valor || 0) - (antes.recQR || 0));
    if (campo === 'salida' && j.salidaQR) cambio.aMano = (antes.aMano || 0) + (valor || 0) - (antes.salida || 0);
    if (campo === 'vuelta' && j.vueltaQR) cambio.aManoV = (valor || 0) - (antes.volQR || 0);
    j.items[pid] = { ...antes, ...cambio };
    pend[pid] = { ...(pend[pid] || {}), ...cambio };
    if (hayFacturacion(j) !== habiaVentas) actualizarControl(); else actualizarFila(pid);
    pintarPie();
    pintarCabecera();
    guardarLuego();
  }

  // Si se carga lo facturado a mano mientras el robot lo busca, el robot no lo pisa.
  function dejarAMano() {
    if (!j.mobility || !EN_CAMINO.includes(j.mobility.estado)) return;
    cambiarOtros({ mobility: { estado: 'a-mano' } });
    pintarResumen();
  }

  function cambiarOtros(cambios) {
    if (!j) crearBase();
    j = fusionar(j, cambios);
    pendOtros = fusionar(pendOtros, cambios);
    pintarCabecera();
  }

  // Deja la planilla como si nunca se hubiera abierto (sin guardar nada pendiente).
  function olvidarPlanilla() {
    j = null;
    pend = {};
    pendOtros = {};
    baseNueva = false;
    editando.salida = false;
    editando.vuelta = false;
    app.cache.delete(id);
  }

  // Cambios que llegan de otro equipo (ej. la PC mientras se usa la tablet)
  let estabaGuardada = false; // la base ya mandó esta planilla al menos una vez
  let borrada = false;        // se borró desde este equipo
  const dejarDeEscuchar = app.store.escucharJornada(id, (remoto) => {
    if (!remoto) {
      // La borraron desde otro equipo: vuelve a empezar, con la carga sugerida.
      if (!estabaGuardada || borrada) return;
      estabaGuardada = false;
      olvidarPlanilla();
      toast('Esta planilla se borró desde otro equipo');
      irA('salida');
      return;
    }
    estabaGuardada = true;
    const antes = estado(j);
    const ventasAntes = JSON.stringify((j && j.mobility) || null);
    j = fusionar(fusionar(remoto, { items: pend }), pendOtros);
    app.cache.set(id, remoto);
    // si desde otro equipo se confirmó, reabrió o cerró, cambia lo que se puede editar
    if (estado(j) !== antes) { pintarTabs(); pintarLista(); cargarVentas(); }
    else if (JSON.stringify(j.mobility || null) !== ventasAntes) {
      // llegó algo del robot: pueden aparecer productos que no estaban en la carga
      if (escribiendo()) actualizarControl(); else pintarLista();
      if (j.mobility && j.mobility.estado === 'listo' && !ventasAntes.includes('"listo"')) toast('Llegaron las ventas de Mobility', 'bien');
    } else document.querySelectorAll('#lista [data-id]').forEach((el) => actualizarFila(el.dataset.id));
    pintarPie();
    pintarCabecera();
  });

  // ¿Está andando el robot de Mobility? undefined = todavía no se sabe
  let robotVisto;
  const dejarRobot = app.store.escucharRobot((visto) => { robotVisto = visto; pintarResumen(); });
  const relojRobot = setInterval(() => { if (j && j.mobility && EN_CAMINO.includes(j.mobility.estado)) pintarResumen(); }, 30000);

  const alSalir = () => { guardarAhora(); };
  window.addEventListener('pagehide', alSalir);
  document.addEventListener('visibilitychange', alSalir);
  const alVolver = () => { if (document.visibilityState === 'visible') cargarVentas(); };
  document.addEventListener('visibilitychange', alVolver);

  // ── Estructura de la pantalla ────────────────────────────────────────────
  main.innerHTML = '<div class="vista">' +
    '<div class="jornada">' +
      '<div class="encabezado">' +
        '<div>' +
          '<a class="volver" href="#/hoy/' + fecha + '">' + ico('atras') + 'Repartos del día</a>' +
          '<h1>' + esc(reparto.nombre) + '</h1>' +
          '<p class="sub">' + capitalizar(fechaLarga(fecha)) + '<span id="pildora-estado"></span></p>' +
        '</div>' +
        '<div class="acciones">' +
          '<button class="btn btn-sec btn-chico btn-borrar" id="btn-borrar" hidden>' + ico('borrar') + '<span>Borrar planilla</span></button>' +
          '<button class="btn btn-sec btn-chico" id="btn-imprimir">' + ico('imprimir') + '<span>Imprimir</span></button>' +
        '</div>' +
      '</div>' +
      '<div class="pasos-barra"><nav class="pasos-tabs" id="tabs" aria-label="Pasos de la planilla"></nav>' +
        '<button class="btn btn-sec btn-chico tab-grilla" id="btn-grilla" data-paso="grilla">' + ico('tabla') + 'Planilla completa</button></div>' +
      '<p class="ayuda-paso" id="ayuda"></p>' +
      '<div id="datos-reparto"></div>' +
      '<div class="herramientas" id="herramientas"></div>' +
      '<div id="ventas-rv"></div>' +
      '<div id="lista" class="lista"></div>' +
      '<div class="pie-fijo" id="pie"></div>' +
    '</div>' +
    '<div class="solo-impresion" id="impresion"></div></div>';

  // Los eventos van en este contenedor (se descarta al cambiar de pantalla).
  const raiz = main.firstElementChild;
  const $ = (sel) => raiz.querySelector(sel);

  function pintarCabecera() {
    $('#pildora-estado').innerHTML = pildoraEstado(estado(j));
    $('#btn-borrar').hidden = !j; // sin nada guardado no hay qué borrar
  }

  function pintarTabs() {
    $('#tabs').innerHTML = PASOS.map((p) => {
      const hecho = (p.id === 'salida' && salidaConfirmada()) ||
        (p.id === 'vuelta' && vueltaConfirmada()) || (p.id === 'control' && cerrada());
      return '<button class="tab' + (p.id === paso ? ' activo' : '') + (hecho ? ' hecho' : '') + '" data-paso="' + p.id + '"' + (p.id === paso ? ' aria-current="step"' : '') + '>' +
        '<span class="tab-n" aria-hidden="true">' + (hecho ? ico('ok') : p.n) + '</span>' + p.nombre + (hecho ? '<span class="sr"> (hecho)</span>' : '') + '</button>';
    }).join('');
    // En el celular no entran todos: que el paso en el que se está quede a la vista.
    const tabs = $('#tabs');
    const elActivo = tabs.querySelector('.activo');
    if (elActivo) {
      const activo = elActivo.getBoundingClientRect();
      const marco = tabs.getBoundingClientRect();
      tabs.scrollLeft += activo.left + activo.width / 2 - marco.left - marco.width / 2;
    }
    $('#btn-grilla').classList.toggle('activo', paso === GRILLA);
    $('#btn-grilla').setAttribute('aria-pressed', String(paso === GRILLA));
    let ayuda = paso === 'control' && !conFact() ? AYUDA.cierre : paso === 'salida' && hayPrediccion ? ayudaSugerencia() : AYUDA[paso];
    if ((paso === 'salida' && salidaConfirmada()) || (paso === 'vuelta' && vueltaConfirmada())) {
      const nombre = paso === 'salida' ? 'salida' : 'vuelta';
      ayuda = editando[paso]
        ? 'Corregí lo que haga falta: se guarda solo. Al terminar tocá Listo.'
        : 'La ' + nombre + ' ya está confirmada. Para corregir algo, tocá Editar ' + nombre + ' (abajo).';
    }
    if (paso === 'salida' && !salidaConfirmada() && (listaConfirmada() || cargando())) {
      ayuda = editando.salida ? 'Corregí la carga: se guarda sola. Al terminar tocá Listo.'
        : cargando() ? 'El camión se está cargando. La salida queda confirmada al tocar Cerrar carga.'
          : 'La carga ya está armada. Al cargar el camión, tocá Cargar con QR y leé los bidones.';
    }
    if (paso === 'vuelta' && contando()) ayuda = 'Se está contando con QR. Los números quedan acá cuando se toque Cerrar vuelta.';
    $('#ayuda').textContent = ayuda;
  }

  function pintarHerramientas() {
    let toggle = '';
    if (paso === 'salida' || paso === 'grilla') toggle = '<label class="interruptor"><input type="checkbox" id="f-ceros"' + (filtro.ocultarCeros ? ' checked' : '') + '><span>Ocultar los que van en 0</span></label>';
    if (paso === 'salida' && planta.hay) toggle += '<label class="interruptor"><input type="checkbox" id="f-volvio"' + (filtro.soloVolvio ? ' checked' : '') + '><span>Solo lo que volvió</span></label>';
    if (paso === 'control' && conFact()) toggle = '<label class="interruptor"><input type="checkbox" id="f-dif"' + (filtro.soloDif ? ' checked' : '') + '><span>Solo diferencias</span></label>';
    const extra = paso === 'control' && conFact() && vueltaConfirmada() && !cerrada()
      ? '<button class="btn btn-sec btn-chico" id="btn-pegar">' + ico('pegar') + '<span>Pegar de Mobility</span></button>'
      : '';
    $('#herramientas').innerHTML =
      '<div class="buscador">' + ico('buscar') +
        '<input type="search" id="f-texto" placeholder="Buscar producto" value="' + esc(filtro.texto) + '" aria-label="Buscar producto" /></div>' +
      '<div class="herr-fila">' + toggle + extra + '</div>';
  }

  // ── Qué productos se ven en cada paso ────────────────────────────────────
  function visibles() {
    const t = normalizar(filtro.texto);
    return productos.filter((p) => {
      if (t && !normalizar(p.nombre + ' ' + (p.medida || '')).includes(t) && normalizar(p.codigo) !== t) return false;
      const x = it(p.id);
      if (paso === 'salida' && filtro.ocultarCeros && !(salidaMostrada(p.id) > 0)) return false;
      if (paso === 'salida' && filtro.soloVolvio && planta.hay) { const d = planta.de(p.id); if (!d.volvio && !d.primero) return false; }
      if (paso === 'grilla' && filtro.ocultarCeros && !tieneMovimiento(x) && !(salidaMostrada(p.id) > 0)) return false;
      if (paso === 'vuelta' && !(cargado(x) > 0) && !(x.vuelta > 0)) return false;
      if (paso === 'control') {
        if (!tieneMovimiento(x)) return false;
        if (filtro.soloDif) {
          const f = filaProducto(j, p.id);
          if (!f.diferencia) return false;
        }
      }
      return true;
    });
  }

  // ── Filas ────────────────────────────────────────────────────────────────
  function stepper(p, campo, valor, { botones = [-1, 1], clase = '' } = {}) {
    const nombre = esc(p.nombre + (p.medida ? ' ' + p.medida : ''));
    // Con botones rápidos (recarga) se ve "+1" y "+2", que es como lo piensa quien carga.
    const rapidos = botones.some((d) => d > 1);
    const btn = (d) => '<button type="button" class="paso-btn ' + (d > 0 && rapidos ? 'paso-rapido' : '') + '" data-d="' + d + '" data-campo="' + campo + '" aria-label="' +
      (d < 0 ? 'Uno menos' : 'Sumar ' + d) + ' – ' + nombre + '">' +
      (d === -1 ? ico('menos') : d === 1 && !rapidos ? ico('mas') : '+' + d) + '</button>';
    const menos = botones.filter((d) => d < 0).map(btn).join('');
    const mas = botones.filter((d) => d > 0).map(btn).join('');
    return '<div class="stepper ' + clase + '">' + menos +
      '<input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" data-campo="' + campo + '" value="' + (valor == null ? '' : valor) + '" aria-label="' + campo + ' – ' + nombre + '" placeholder="0" />' +
      mas + '</div>';
  }

  // Número confirmado (sin botones): se cambia con Editar
  function valorFijo(v) {
    return '<span class="valor-fijo" data-fijo>' + (v == null ? '–' : v) + '</span>';
  }

  function confianza(pr) {
    if (!pr || pr.sugerido == null) return '';
    const nivel = { alta: 3, media: 2, baja: 1 }[pr.confianza] || 0;
    return '<span class="conf" aria-label="Confianza ' + pr.confianza + '">' +
      [1, 2, 3].map((k) => '<i class="' + (k <= nivel ? 'lleno' : '') + '"></i>').join('') + '</span>';
  }

  function celdaSugerido(p) {
    const s = it(p.id).pred ?? sugerido(p.id);
    if (s == null) return '<span class="sutil chico">sin datos</span>';
    return '<button type="button" class="sug" data-info="' + p.id + '" aria-label="Por qué se sugiere ' + s + '">' +
      '<span class="sug-et">Sugerido</span><b>' + s + '</b>' + confianza(preds[p.id]) + '</button>';
  }

  // Sugerido · lo que volvió · lo que hay en planta. Los números los llena actualizarFila.
  function celdasSalida(p) {
    const dato = (nombre, et) => '<span class="dato"><span class="dato-et">' + et + '</span><b data-' + nombre + '></b></span>';
    return '<span class="dato">' + celdaSugerido(p) + '</span>' +
      (planta.volvio ? dato('volvio', 'Volvió ' + nombreVolvio()) : '') + (planta.conQR ? dato('planta', 'En planta') : '');
  }
  const titulosSalida = () => '<div class="fila-titulos" aria-hidden="true"><span>Producto</span><span class="datos-fila"><span>Sugerido</span>' +
    (planta.volvio ? '<span>Volvió ' + nombreVolvio() + '</span>' : '') + (planta.conQR ? '<span>En planta</span>' : '') + '</span><span>Cargar</span></div>';
  const claseSalida = () => 'grupo grupo-salida columnas-' + (1 + (planta.volvio ? 1 : 0) + (planta.conQR ? 1 : 0));

  function llenarPlanta(el, pid) {
    const d = planta.de(pid);
    const poner = (s, v) => { const x = el.querySelector(s); if (x) { x.textContent = v == null ? '—' : fmt(v); x.classList.toggle('nada', !v); } };
    poner('[data-volvio]', d.volvio);
    poner('[data-planta]', d.enPlanta);
    const aviso = el.querySelector('[data-primero]');
    // una vez que el camión salió ya no hay nada que elegir
    const texto = salidaConfirmada() ? '' : htmlPrimero(d.primero, salidaMostrada(pid) || 0);
    aviso.hidden = !texto;
    aviso.innerHTML = texto ? ico('vuelta') + texto : '';
  }

  function avisoVolvio() {
    const v = planta.volvio;
    const falta = v ? v.camiones - v.contados : 0;
    if (!v || (!v.total && !falta)) return '';
    const cuando = nombreVolvio();
    return '<div class="aviso" id="aviso-volvio">' + ico('vuelta') + '<p>' +
      (v.total ? '<b>' + capitalizar(cuando) + (v.total === 1 ? ' volvió 1 unidad sin vender.' : ' volvieron ' + fmt(v.total) + ' unidades sin vender.') + '</b> Cargá eso primero, así no queda producto viejo en planta.' : '') +
      (falta ? ' Falta contar la vuelta de ' + falta + (falta === 1 ? ' camión' : ' camiones') + (cuando.startsWith('el ') ? ' d' : ' de ') + cuando + '.' : '') + '</p></div>';
  }

  function fila(p) {
    const x = it(p.id);
    const f = filaProducto(j, p.id);
    const prod = '<div class="fila-prod">' + miniatura(p) + '<div><span class="fila-nombre">' + nombreProducto(p) + '</span>' + (paso === 'salida' ? '<span class="primero" data-primero hidden></span>' : '') + '</div></div>';
    let ref = '', ctrl = '';
    if (paso === 'salida') {
      ref = celdasSalida(p);
      ctrl = fija('salida') ? valorFijo(salidaMostrada(p.id))
        : stepper(p, 'salida', salidaMostrada(p.id), { clase: esSugerida(p.id) ? 'es-sugerido' : '' });
    } else if (paso === 'recarga') {
      ref = '<span class="ref">Salió <b>' + fmt(x.salida ?? 0) + '</b></span>';
      ctrl = stepper(p, 'recarga', x.recarga ?? null, { botones: [-1, 1, 2] });
    } else if (paso === 'vuelta') {
      ref = '<span class="ref">Cargó <b>' + fmt(f.cargado) + '</b>' + (x.recarga ? ' <span class="sutil">(' + fmt(x.salida ?? 0) + ' + ' + x.recarga + ')</span>' : '') + '</span>';
      ctrl = fija('vuelta') ? valorFijo(contando() ? null : x.vuelta ?? 0)
        : stepper(p, 'vuelta', x.vuelta ?? null, { clase: (x.vuelta ?? 0) > f.cargado ? 'error' : '' });
    } else if (paso === 'control') {
      ref = '<span class="ref ref-control">' +
        '<span>Salió <b>' + fmt(f.cargado) + '</b></span>' +
        '<span>Volvió <b>' + fmt(x.vuelta ?? (vueltaConfirmada() ? 0 : null)) + '</b></span>' +
        '<span>Se fue <b class="vendido">' + fmt(f.vendido) + '</b>' + (conFact() ? '' : '<span data-rv></span>') + '</span></span>';
      if (conFact()) ctrl = '<span data-rv></span><label class="fact"><span>Facturado</span>' +
        '<input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" data-campo="fact" value="' + (x.fact ?? '') + '" placeholder="0" aria-label="Facturado – ' + esc(p.nombre) + '"' + (cerrada() ? ' disabled' : '') + ' /></label>' +
        '<span class="celda-dif" data-dif></span>';
    }
    return '<div class="fila fila-' + paso + '" data-id="' + p.id + '">' + prod + '<div class="fila-ref' + (paso === 'salida' ? ' datos-fila' : '') + '">' + ref + '</div><div class="fila-ctrl">' + ctrl + '</div></div>';
  }

  function filaGrilla(p) {
    const inp = (campo, v, extra = '') => '<input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" data-campo="' + campo + '" value="' + (v == null ? '' : v) + '" placeholder="0" class="' + extra + '" aria-label="' + campo + ' – ' + esc(p.nombre) + '"' + (campo === 'vuelta' && contando() ? ' disabled' : '') + ' />';
    const x = it(p.id);
    return '<tr data-id="' + p.id + '">' +
      '<th scope="row"><span class="fila-prod">' + miniatura(p) + '<span class="fila-nombre">' + nombreProducto(p) + '</span></span></th>' +
      '<td class="num">' + celdaSugerido(p) + '</td>' +
      '<td>' + inp('salida', salidaMostrada(p.id), esSugerida(p.id) ? 'es-sugerido' : '') + '</td>' +
      '<td>' + inp('recarga', x.recarga) + '</td>' +
      '<td>' + inp('vuelta', x.vuelta) + '</td>' +
      '<td class="num c-vendido"><span data-vendido></span><span data-rv></span></td>' +
      (conFact() ? '<td>' + inp('fact', x.fact) + '</td><td class="num" data-dif></td>' : '') + '</tr>';
  }

  function pintarLista() {
    const lista = $('#lista');
    if (paso !== 'salida' && paso !== 'grilla' && !salidaConfirmada()) {
      lista.innerHTML = '<div class="vacio">' + ico('info') + '<p>Primero hay que confirmar la salida.</p>' +
        '<button class="btn btn-primario" data-ir="salida">Ir a la salida</button></div>';
      return;
    }
    const ps = visibles();
    if (!ps.length) {
      const msg = paso === 'vuelta' ? 'No hay productos cargados para contar.' :
        paso === 'control' && filtro.soloDif ? 'No hay diferencias. ' + ico('ok') : 'No hay productos con ese filtro.';
      lista.innerHTML = '<div class="vacio"><p>' + msg + '</p></div>';
      return;
    }
    let html = '';
    if (paso === 'salida' && !salidaConfirmada()) html += (hayPrediccion || listaConfirmada() || cargando() ? '' : SIN_PREDICCION) + avisoVolvio();
    if (paso === 'control') html += resumenControl();
    if (paso === 'grilla') {
      html += '<div class="tabla-scroll"><table class="tabla grilla"><thead><tr>' +
        '<th scope="col">Producto</th><th scope="col" class="num">Sug.</th><th scope="col">Salida</th><th scope="col">Recarga</th>' +
        '<th scope="col">Vuelta</th><th scope="col" class="num">Se fue</th>' +
        (conFact() ? '<th scope="col">Facturado</th><th scope="col" class="num">Dif.</th>' : '') +
        '</tr></thead><tbody>' + ps.map(filaGrilla).join('') + '</tbody></table></div>';
    } else {
      html += '<div class="' + (paso === 'salida' ? claseSalida() : 'grupo') + '">' + (paso === 'salida' ? titulosSalida() : '') + ps.map(fila).join('') + '</div>';
    }
    if (paso === 'control') {
      html += '<div class="notas"><label class="campo"><span>Nota</span><textarea id="notas" rows="2" placeholder="Ej.: se regaló una lavandina, se rompió un bidón…">' + esc((j && j.notas) || '') + '</textarea></label>' +
        (conFact() ? '<label class="campo"><span>Quién controló</span><input type="text" data-dato="controlo" autocomplete="off" value="' + esc(datosDelDia(app, j, fecha, repartoId).controlo || '') + '" /></label>' : '') + '</div>';
    }
    lista.innerHTML = html;
    lista.querySelectorAll('[data-id]').forEach((el) => actualizarFila(el.dataset.id));
  }

  const SIN_PREDICCION = '<div class="aviso">' + ico('info') + '<p><b>Todavía no hay planillas anteriores de este reparto.</b> ' +
    'Completá la salida a mano. Cuando haya jornadas cerradas, la carga se va a sugerir sola.</p></div>';

  function ayudaSugerencia() {
    const ej = Object.values(preds).find((p) => p.n > 0);
    const base = ej && ej.base === 'dia'
      ? 'los últimos ' + ej.n + ' ' + DIAS_PLURAL[diaSemana(fecha)]
      : 'las últimas ' + (ej ? ej.n : 0) + ' jornadas';
    return 'La sugerencia sale de lo vendido ' + base + ' en este reparto. Tocá el número sugerido para ver por qué, ajustá lo que haga falta y confirmá la carga.';
  }

  function resumenControl() { return '<div id="resumen-control">' + htmlResumen() + '</div>'; }
  function pintarResumen() { const el = raiz && $('#resumen-control'); if (el) el.innerHTML = htmlResumen(); }

  function htmlResumen() {
    if (!vueltaConfirmada()) {
      return '<div class="aviso">' + ico('info') + '<p>Para ver lo vendido, primero confirmá la vuelta.</p>' +
        '<button class="btn btn-sec btn-chico" data-ir="vuelta">Ir a la vuelta</button></div>';
    }
    if (!conFact()) return '';
    const raros = (j.anomalias || []).map((a) => '<b>' + esc(a.codigo) + '</b>' + (porId[a.productoId] ? ' ' + esc(porId[a.productoId].nombre) : ''));
    const aviso = raros.length ? '<div class="aviso">' + ico('alerta') + '<p>Volvieron sin figurar en la salida: ' + raros.join(', ') + '.</p></div>' : '';
    const prueba = app.store.modo === 'prueba';
    const s = situacion(j, { visto: prueba ? null : robotVisto, conSenal: navigator.onLine, vendedor: vendedorDe(reparto), cuando });
    const boton = s.boton && !prueba && !cerrada() ? '<button class="btn btn-sec btn-chico" id="btn-mobility">' + s.boton + '</button>' : '';
    if (hayFacturacion(j)) {
      const m = j.mobility || {};
      const llego = m.estado === 'listo';
      const otros = (llego && m.otros || []).map((o) => esc(o.nombre || o.codigo) + ' (' + fmt(o.n) + ')').join(', ');
      const kilos = (llego && m.porKilo || []).filter((k) => porId[k.productoId])
        .map((k) => esc(porId[k.productoId].nombre) + ' (' + fmt(k.kilos, 2) + ' kg) = ' + k.n + (k.n === 1 ? ' paquete' : ' paquetes')).join(', ');
      const raras = (llego && m.tiposRaros || []).map(esc).join(', ');
      return aviso + (s.detalle ? '<div class="aviso" id="aviso-mobility">' + ico(m.estado === 'error' ? 'alerta' : s.buscando ? 'info' : 'ok') + '<p>' + (s.titulo ? '<b>' + s.titulo + '</b> ' : '') + esc(s.detalle) +
        (kilos ? ' Por kilo: ' + kilos + '.' : '') +
        (otros ? ' <b>Facturado que no está en la lista de productos:</b> ' + otros + '.' : '') +
        (raras ? ' <b>No se contaron estos documentos:</b> ' + raras + '.' : '') + '</p>' + boton + '</div>' : '');
    }
    if (cerrada() && !s.buscando) return aviso + '<div class="aviso">' + ico('info') + '<p><b>Ventas pendientes.</b> Se cerró sin lo facturado en Mobility: para cargarlo, tocá Reabrir.</p></div>';
    return aviso + '<div class="aviso" id="aviso-ventas">' + ico((j.mobility || {}).estado === 'error' ? 'alerta' : 'info') + '<p><b>' + s.titulo + '</b> ' + esc(s.detalle) + '</p>' +
      '<span class="aviso-botones">' + boton + (s.buscando || cerrada() ? '' : '<button class="btn btn-sec btn-chico" id="btn-sin-mobility">No hubo nada facturado</button>') +
      (prueba ? '<button class="btn btn-sec btn-chico" id="btn-ejemplo">Llenar con un ejemplo</button>' : '') + '</span></div>';
  }

  // Al llegar las ventas (o al sacarlas) cambian las diferencias de todos los productos.
  function actualizarControl() {
    pintarResumen();
    raiz.querySelectorAll('#lista [data-id]').forEach((el) => actualizarFila(el.dataset.id));
  }

  // Actualiza una fila sin redibujar la lista (para no perder el foco).
  function actualizarFila(pid) {
    const el = $('#lista [data-id="' + CSS.escape(pid) + '"]');
    if (!el) return;
    const x = it(pid);
    const f = filaProducto(j, pid);
    el.querySelectorAll('input[data-campo]').forEach((inp) => {
      const c = inp.dataset.campo;
      // El valor no se toca mientras se está escribiendo; los avisos sí.
      if (inp !== document.activeElement) {
        const v = c === 'salida' ? salidaMostrada(pid) : c === 'fact' && x.fact == null && j && j.sinMobility ? 0 : x[c];
        inp.value = v == null ? '' : v;
      }
      if (c === 'salida') {
        inp.classList.toggle('es-sugerido', esSugerida(pid));
        inp.closest('.stepper') && inp.closest('.stepper').classList.toggle('es-sugerido', esSugerida(pid));
      }
      if (c === 'vuelta') {
        const mal = (x.vuelta ?? 0) > f.cargado;
        (inp.closest('.stepper') || inp).classList.toggle('error', mal);
        el.classList.toggle('fila-error', mal);
      }
    });
    const fijo = el.querySelector('[data-fijo]');
    if (fijo) {
      const v = paso === 'salida' ? salidaMostrada(pid) : contando() ? null : (x.vuelta ?? 0);
      fijo.textContent = v == null ? '–' : v;
    }
    const vEl = el.querySelector('[data-vendido]');
    if (vEl) vEl.textContent = fmt(f.vendido);
    const vb = el.querySelector('.vendido');
    if (vb) vb.textContent = fmt(f.vendido);
    const rEl = el.querySelector('[data-rv]');
    if (rEl) rEl.innerHTML = parentesis(pid, f.vendido);
    const d = el.querySelector('[data-dif]');
    if (d) {
      // El contenedor (celda o span) no se toca; la marca va adentro.
      if (f.diferencia == null) d.innerHTML = paso === 'grilla' ? '' : '<span class="sutil chico">—</span>';
      else if (f.diferencia === 0) d.innerHTML = '<span class="dif dif-ok">' + ico('ok') + '<span>0</span></span>';
      else {
        const t = f.diferencia > 0 ? 'Se fue del camión y no figura vendido' : 'Figura vendido y no se fue del camión';
        d.innerHTML = '<span class="dif dif-mal" title="' + t + '">' + ico('alerta') + '<span>' + textoDiferencia(f.diferencia) + '</span></span>';
      }
    }
    if (paso === 'salida') llenarPlanta(el, pid);
    const ref = el.querySelector('.fila-ref .ref b');
    if (ref && paso === 'recarga') ref.textContent = fmt(x.salida ?? 0);
  }

  // ── Registro de Ventas ───────────────────────────────────────────────────
  const hayVentas = () => !!(rv && rv.jornadas);

  // Lo anotado en Registro de Ventas, entre paréntesis al lado de lo vendido.
  // Si no anotaron nada de ese producto, no va "(0)": queda solo lo vendido.
  // Resaltado si no coincide.
  function parentesis(pid, vendido) {
    if (conFact()) { // ya sumado en lo vendido
      const s = it(pid).sinFact || 0;
      return s ? '<span class="rv" title="Anotado en Registro de Ventas">' + (paso === 'grilla' ? ' (' + fmt(s) + ')' : fmt(s) + ' sin factura') + '</span>' : '';
    }
    const n = hayVentas() ? rv.porProducto[pid] || 0 : 0;
    if (!n) return '';
    const distinto = vendido != null && n !== vendido;
    return ' <span class="rv' + (distinto ? ' rv-dif' : '') + '" title="Anotado en Registro de Ventas' +
      (distinto ? ': no coincide con lo vendido' : '') + '">(' + fmt(n) + ')</span>';
  }

  function pintarVentas() {
    const cont = $('#ventas-rv');
    const aca = paso === 'grilla' || (paso === 'control' && salidaConfirmada());
    if (!rv || !aca) {
      cont.innerHTML = aca && app.ventasSinPermiso
        ? '<div class="aviso">' + ico('info') + '<p>Para ver lo anotado en <b>Registro de Ventas</b>, cerrá sesión en Ajustes y volvé a entrar con tu contraseña. Es una sola vez en este equipo.</p></div>'
        : '';
      return;
    }
    if (!hayVentas()) {
      cont.innerHTML = paso === 'control'
        ? '<p class="nota-rv sutil">Registro de Ventas no tiene ventas anotadas de ' + esc(reparto.nombre) + ' este día.</p>' : '';
      return;
    }
    const lista = (pares) => pares.map(([nombre, n]) => esc(nombre) + ' (' + fmt(n) + ')').join(', ');
    // anotado en ventas pero sin carga en la planilla (en Control no aparece en la lista)
    const sinCarga = paso === 'control'
      ? productos.filter((p) => rv.porProducto[p.id] > 0 && !tieneMovimiento(it(p.id)))
        .map((p) => [p.nombre + (p.medida ? ' ' + p.medida : ''), rv.porProducto[p.id]])
      : [];
    const sinEnlazar = Object.entries(rv.sinEnlazar);
    const cambio = conFact() && cerrada() && j.sinFactGuardado && productos.some((p) => (rv.porProducto[p.id] || 0) !== (it(p.id).sinFact || 0));
    if (conFact() && !rv.abiertas && !sinEnlazar.length && !cambio) { cont.innerHTML = ''; return; } // cada producto ya lo dice
    cont.innerHTML = '<div class="aviso aviso-rv">' + ico('info') + '<div>' +
      '<p>' + (conFact() ? 'Las ventas sin factura salen de <b>Registro de Ventas</b>' : 'Entre paréntesis, lo anotado en <b>Registro de Ventas</b>') +
        (rv.vendedores.length ? ' (' + esc(rv.vendedores.join(', ')) + ')' : '') +
        (conFact() ? '.' : '. Resaltado, lo que no coincide con lo vendido.') +
        (cambio ? ' <b>Cambiaron después de cerrar esta jornada:</b> para actualizarlas, tocá Reabrir.' : '') +
        (rv.abiertas ? ' <b>Todavía no finalizaron la jornada de ventas.</b>' : '') + '</p>' +
      (sinCarga.length && !conFact() ? '<p>Anotado sin carga en la planilla: ' + lista(sinCarga) + '.</p>' : '') +
      (sinEnlazar.length ? '<p>Anotado de productos que la planilla no tiene: ' + lista(sinEnlazar) + '.</p>' : '') +
    '</div></div>';
  }

  // Se vuelve a pedir al entrar a Control o a la planilla completa, y al volver a la app.
  async function cargarVentas() {
    if (paso !== 'control' && paso !== 'grilla') return;
    const r = await app.ventasRegistradas(fecha, repartoId);
    if (!sigueVigente()) return;
    if (!r) { if (app.ventasSinPermiso) pintarVentas(); return; } // sin conexión: queda lo que había
    rv = r;
    const nuevos = guardarSinFactura();
    pintarVentas();
    if (nuevos && !escribiendo()) pintarLista(); // algo vendido que no salió en la carga
    else raiz.querySelectorAll('#lista [data-id]').forEach((el) => actualizarFila(el.dataset.id));
    pintarPie();
  }
  const escribiendo = () => !!document.activeElement && raiz.contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);

  // Lo vendido sin factura queda guardado en la planilla: la hoja de control sale igual sin
  // internet y, una vez cerrada la jornada, no cambia sola. Devuelve si apareció un producto.
  function guardarSinFactura() {
    if (!vueltaConfirmada() || cerrada() || !conFact()) return false;
    let nuevos = false;
    let hay = false;
    productos.forEach((p) => {
      const n = rv.porProducto[p.id] || 0;
      if (n === (it(p.id).sinFact || 0)) return;
      if (!tieneMovimiento(it(p.id))) nuevos = true;
      hay = true;
      j.items[p.id] = { ...(j.items[p.id] || {}), sinFact: n };
      pend[p.id] = { ...(pend[p.id] || {}), sinFact: n };
    });
    const otros = Object.entries(rv.sinEnlazar).map(([nombre, n]) => ({ nombre, n }));
    if (JSON.stringify(otros) !== JSON.stringify(j.sinFactOtros || [])) { cambiarOtros({ sinFactOtros: otros }); hay = true; }
    if (!j.sinFactGuardado) { cambiarOtros({ sinFactGuardado: true }); hay = true; }
    if (hay) guardarAhora();
    return nuevos;
  }

  // ── Pie con totales y el botón del paso ──────────────────────────────────
  function pintarPie() {
    const pie = $('#pie');
    const t = totales(j);
    let texto = '', boton = '';
    if (paso === 'salida' || (paso === 'grilla' && !salidaConfirmada())) {
      let tot = 0, prods = 0;
      productos.forEach((p) => { const v = salidaMostrada(p.id) || 0; tot += v; if (v > 0) prods++; });
      if (!salidaConfirmada() && editando.salida) {
        texto = 'Corrigiendo la carga · <b>' + fmt(tot) + '</b> unidades';
        boton = '<button class="btn btn-primario" data-accion="listo-salida">' + ico('ok') + 'Listo</button>';
      } else if (!salidaConfirmada() && paso === 'salida' && (listaConfirmada() || cargando())) {
        texto = (cargando() ? 'Cargando · previstas <b>' : 'Carga armada · <b>') + fmt(tot) + '</b> unidades';
        boton = '<button class="btn btn-sec" data-accion="editar-salida">' + ico('editar') + 'Editar carga</button>' +
          (cargando() ? '' : '<button class="btn btn-sec" data-accion="confirmar-salida">Salió sin leer QR</button>') +
          '<a class="btn btn-primario" href="' + enlaceQR + '">' + ico('qr') + (cargando() ? 'Seguir cargando' : 'Cargar con QR') + '</a>';
      } else if (!salidaConfirmada()) {
        texto = '<b>' + fmt(tot) + '</b> unidades · ' + prods + ' productos';
        boton = paso === 'salida'
          ? '<button class="btn btn-primario" data-accion="confirmar-lista">' + ico('ok') + 'Confirmar la carga</button>'
          : '<button class="btn btn-primario" data-accion="confirmar-salida">' + ico('ok') + 'Confirmar salida</button>';
      } else if (editando.salida) {
        texto = 'Corrigiendo la salida · <b>' + fmt(tot) + '</b> unidades';
        boton = '<button class="btn btn-primario" data-accion="listo-salida">' + ico('ok') + 'Listo</button>';
      } else {
        texto = 'Salida confirmada · <b>' + fmt(tot) + '</b> unidades';
        boton = '<button class="btn btn-sec" data-accion="editar-salida">' + ico('editar') + 'Editar salida</button>' +
          '<button class="btn btn-sec" data-ir="recarga">Ir a la recarga' + ico('adelante') + '</button>';
      }
    } else if (paso === 'recarga') {
      texto = 'Recarga: <b>' + fmtSigno(t.recarga) + '</b> unidades';
      boton = (salidaConfirmada() && !vueltaConfirmada() ? '<a class="btn btn-sec" href="' + enlaceQR + '">' + ico('qr') + 'Recarga con QR</a>' : '') +
        '<button class="btn btn-sec" data-ir="vuelta">Ir a la vuelta' + ico('adelante') + '</button>';
    } else if (paso === 'vuelta' || (paso === 'grilla' && !vueltaConfirmada())) {
      const cargados = productos.filter((p) => cargado(it(p.id)) > 0);
      const contados = cargados.filter((p) => it(p.id).vuelta != null).length;
      texto = 'Contados <b>' + contados + '</b> de ' + cargados.length + ' · volvieron <b>' + fmt(t.vuelta) + '</b>';
      if (!vueltaConfirmada()) {
        const qr = (clase) => '<a class="btn ' + clase + '" href="' + enlaceVuelta + '">' + ico('qr') + (contando() ? 'Seguir con la vuelta' : 'Contar con QR') + '</a>';
        const aMano = (clase) => '<button class="btn ' + clase + '" data-accion="confirmar-vuelta">' + ico('ok') + 'Confirmar vuelta</button>';
        if (contando()) texto = 'Se está contando con QR';
        boton = !salidaConfirmada() ? '' : contando() ? qr('btn-primario') : j.salidaQR ? aMano('btn-sec') + qr('btn-primario') : qr('btn-sec') + aMano('btn-primario');
      } else if (editando.vuelta) {
        texto = 'Corrigiendo la vuelta · volvieron <b>' + fmt(t.vuelta) + '</b>';
        boton = '<button class="btn btn-primario" data-accion="listo-vuelta">' + ico('ok') + 'Listo</button>';
      } else {
        texto = 'Vuelta confirmada · volvieron <b>' + fmt(t.vuelta) + '</b>';
        boton = '<button class="btn btn-sec" data-accion="editar-vuelta">' + ico('editar') + 'Editar vuelta</button>' +
          '<button class="btn btn-sec" data-ir="control">Ir al control' + ico('adelante') + '</button>';
      }
    } else {
      const c = controlFacturacion(j);
      const totAnotado = conFact() ? t.sinFact : hayVentas() ? Object.values(rv.porProducto).reduce((a, n) => a + n, 0) : 0;
      const anotado = totAnotado
        ? ' <span class="rv" title="Anotado en Registro de Ventas">(' + fmt(totAnotado) + ')</span>' : '';
      const vend = '<span class="pie-vendido">Se fue <b>' + fmt(t.vendido) + '</b>' +
        (!conFact() ? anotado + ' unidades' : t.conFact ? ' · vendido <b>' + fmt(t.fact + t.sinFact) + '</b>' + anotado : '') + '</span>';
      texto = vueltaConfirmada() ? (conFact() ? pildoraControl(c) + ' ' : '') + vend : '';
      const imprimir = conFact() ? '<button class="btn btn-sec" data-accion="imprimir">' + ico('imprimir') + 'Hoja de control</button>' : '';
      if (cerrada()) boton = '<button class="btn btn-sec" data-accion="reabrir">Reabrir</button>' + imprimir;
      else if (vueltaConfirmada()) boton = imprimir + '<button class="btn btn-primario" data-accion="cerrar">' + ico('candado') + 'Cerrar jornada</button>';
    }
    const dos = (boton.match(/class="btn /g) || []).length > 1; // en el celular van abajo del texto
    pie.innerHTML = '<div class="pie-in' + (dos ? ' pie-dos' : '') + '"><div class="pie-texto">' + texto + '</div><div class="pie-botones">' + boton + '</div></div>';
  }

  // Vendedor, acompañante, camión, libretas y recibo (como el encabezado del papel).
  // Se ve en Salida y en la planilla completa; trae lo de la última vez.
  function pintarDatos() {
    const cont = $('#datos-reparto');
    if (paso !== 'salida' && paso !== 'grilla') { cont.innerHTML = ''; return; }
    const d = datosDelDia(app, j, fecha, repartoId);
    const usados = valoresUsados(app);
    const abierto = cont.querySelector('details[open]');
    cont.innerHTML = '<details class="bloque datos-reparto"' + (abierto ? ' open' : '') + '>' +
      '<summary><h2>Datos del reparto</h2><span class="sutil" id="datos-resumen">' + resumenDatos(d) + '</span></summary>' +
      '<div class="datos-grilla">' + CAMPOS_DATOS.map((c) =>
        '<label class="campo"><span>' + c.nombre + '</span>' +
          '<input type="text" data-dato="' + c.id + '" value="' + esc(d[c.id] || '') + '" list="dl-' + c.id + '" autocomplete="off"' +
          (c.id.startsWith('libreta') || c.id === 'recibo' ? ' inputmode="numeric"' : '') + ' />' +
          '<datalist id="dl-' + c.id + '">' + [...usados[c.id]].sort().map((v) => '<option value="' + esc(v) + '">').join('') + '</datalist>' +
        '</label>').join('') +
      '</div></details>';
  }

  // Lo que está puesto y, resaltado, lo que falta. Se ve sin abrir nada.
  function resumenDatos(d) {
    const faltan = CAMPOS_DATOS.filter((c) => !d[c.id]).map((c) => c.nombre.toLowerCase());
    const puestos = [d.vendedor, d.acompanante, d.camion && 'Camión ' + d.camion].filter(Boolean).map(esc).join(' · ');
    return (puestos ? puestos + (faltan.length ? ' · ' : '') : '') + (faltan.length ? '<span class="falta">Falta' + (faltan.length === 1 ? '' : 'n') + ': ' + faltan.join(', ') + '</span>' : '');
  }

  function pintarTodo() {
    pintarCabecera();
    pintarTabs();
    pintarDatos();
    pintarHerramientas();
    pintarVentas();
    pintarLista();
    pintarPie();
  }

  function irA(p) {
    paso = p;
    editando.salida = false; // al cambiar de paso vuelve a quedar fija (lo corregido ya se guardó)
    editando.vuelta = false;
    history.replaceState(null, '', '#/j/' + fecha + '/' + encodeURIComponent(repartoId) + '?paso=' + p);
    pintarTodo();
    window.scrollTo({ top: 0 });
    if (p === 'control' || p === 'grilla') cargarVentas();
  }

  // ── Acciones de cada paso ────────────────────────────────────────────────
  // Deja fijos los números de la lista (los sugeridos pasan a ser los elegidos).
  function fijarSalida() {
    if (!j) crearBase();
    productos.forEach((p) => {
      if (it(p.id).salida == null) {
        const v = salidaMostrada(p.id);
        if (v != null) {
          j.items[p.id] = { ...(j.items[p.id] || {}), salida: v };
          pend[p.id] = { ...(pend[p.id] || {}), salida: v };
        }
      }
    });
  }

  const resumenSalida = () => {
    const vs = productos.map((p) => salidaMostrada(p.id) || 0).filter((v) => v > 0);
    return '<b>' + fmt(vs.reduce((a, v) => a + v, 0)) + '</b> unidades de ' + vs.length + ' productos';
  };

  async function confirmarLista() {
    const ok = await confirmar('Confirmar la carga', 'La carga queda con ' + resumenSalida() + ', lista para imprimir y para cargar el camión con los QR. ' +
      'Si después hace falta corregir algo, se puede con <b>Editar carga</b>.', 'Confirmar la carga');
    if (!ok) return;
    fijarSalida();
    cambiarOtros({ pasos: { lista: ahoraISO() } });
    await guardarAhora();
    toast('Carga confirmada', 'bien');
    pintarTodo();
  }

  // Sin leer los QR: el camión sale con lo que dice la carga armada.
  async function confirmarSalida() {
    const ok = await confirmar('Confirmar salida', 'Salen ' + resumenSalida() + ', <b>sin leer los QR</b>. Si después hace falta corregir algo, se puede con <b>Editar salida</b>.', 'Confirmar salida');
    if (!ok) return;
    fijarSalida();
    cambiarOtros({ pasos: { salida: ahoraISO() } });
    await guardarAhora();
    toast('Salida confirmada', 'bien');
    irA(paso === 'grilla' ? 'grilla' : 'recarga');
  }

  async function confirmarVuelta() {
    const sinAnotar = productos.filter((p) => cargado(it(p.id)) > 0 && it(p.id).vuelta == null);
    const texto = sinAnotar.length
      ? sinAnotar.length + (sinAnotar.length === 1 ? ' producto no tiene' : ' productos no tienen') +
        ' vuelta anotada: se toman como <b>0</b> (se vendió todo).'
      : 'Todos los productos tienen la vuelta anotada.';
    const ok = await confirmar('Confirmar vuelta', texto, 'Confirmar vuelta');
    if (!ok) return;
    sinAnotar.forEach((p) => {
      j.items[p.id] = { ...(j.items[p.id] || {}), vuelta: 0 };
      pend[p.id] = { ...(pend[p.id] || {}), vuelta: 0 };
    });
    cambiarOtros({ pasos: { vuelta: ahoraISO() }, ...(app.store.modo !== 'prueba' && hayQuePedir(j) ? pedido(ahoraISO()) : {}) });
    await guardarAhora();
    toast('Vuelta confirmada', 'bien');
    irA(paso === 'grilla' ? 'grilla' : 'control');
  }

  async function cerrarJornada() {
    const c = controlFacturacion(j);
    if (conFact() && (c.tipo === 'dif' || c.tipo === 'sin-fact')) {
      const ok = await confirmar('Cerrar jornada',
        (c.tipo === 'dif' ? '<b>' + c.texto + '</b> con las ventas.' : 'Todavía falta lo facturado en Mobility.') +
        ' ¿Cerrar igual? Queda marcado en el panel para revisar.', 'Cerrar igual');
      if (!ok) return;
    }
    cambiarOtros({ pasos: { cierre: ahoraISO() } });
    await guardarAhora();
    toast('Jornada cerrada', 'bien');
    pintarTodo();
  }

  async function reabrir() {
    cambiarOtros({ pasos: { cierre: null } });
    await guardarAhora();
    pintarTodo();
    cargarVentas();
  }

  // Corregir la salida o la vuelta ya confirmadas. Si la jornada está cerrada, primero se reabre.
  async function editar(campo) {
    // se corrige donde se leyó
    if (campo === 'salida' && j.salidaQR && !vueltaConfirmada()) { location.hash = enlaceQR; return; }
    if (campo === 'vuelta' && j.vueltaQR) { location.hash = enlaceVuelta; return; }
    if (cerrada()) {
      const ok = await confirmar('Editar ' + campo,
        'La jornada está cerrada. Para corregir la ' + campo + ' se reabre; cuando termines, cerrala de nuevo desde <b>Control</b>.',
        'Reabrir y editar');
      if (!ok) return;
      cambiarOtros({ pasos: { cierre: null } });
      await guardarAhora();
    }
    editando[campo] = true;
    pintarTodo();
  }

  async function listo(campo) {
    editando[campo] = false;
    await guardarAhora();
    toast(campo === 'vuelta' ? 'Vuelta corregida' : salidaConfirmada() ? 'Salida corregida' : 'Carga corregida', 'bien');
    pintarTodo();
  }

  // Para una planilla abierta sin querer, o un reparto que al final no salió:
  // se borra entera y el día queda como si no se hubiera abierto.
  async function borrarPlanilla() {
    if (!j) return;
    const t = totales(j);
    const aviso = cerrada()
      ? ' Está <b>cerrada</b>: lo vendido ese día deja de contar para la carga sugerida.'
      : salidaConfirmada() ? ' Ya tiene la salida confirmada (' + fmt(t.salida) + ' unidades).' : '';
    const ok = await confirmar('Borrar planilla',
      'Se borra toda la planilla de <b>' + esc(reparto.nombre) + '</b> del ' + esc(fechaLarga(fecha)) +
      ': salida, recarga, vuelta, datos del reparto y notas. Los bidones leídos vuelven a quedar en planta.' + aviso +
      ' Queda como si no se hubiera abierto. <b>No se puede deshacer.</b>',
      'Borrar planilla');
    if (!ok) return;
    borrada = true;
    dejarDeEscuchar && dejarDeEscuchar();
    olvidarPlanilla();
    app.store.stickers.soltarCarga(id).catch((e) => console.error(e));
    app.borrar(id); // sin esperar: sin señal se borra cuando vuelve internet
    toast('Planilla borrada', 'bien');
    location.hash = fecha === hoyISO() ? '#/' : '#/hoy/' + fecha;
  }

  async function pegarFacturacion() {
    const r = await dialogo({
      titulo: 'Pegar de Mobility',
      ancho: 'ancho',
      html: '<p>Pegá dos columnas: el <b>código</b> del producto (o el nombre) y la <b>cantidad</b> facturada. Lo que no pegues queda en 0.</p>' +
        '<textarea id="txt-fact" rows="9" class="area" placeholder="3&#9;12&#10;46&#9;8"></textarea>',
      botones: [{ texto: 'Cancelar', valor: false }, { texto: 'Cargar', valor: true, clase: 'btn-primario' }]
    });
    if (!r) return;
    const texto = document.getElementById('txt-fact').value;
    const { encontrados, noReconocidos } = leerFacturacion(texto, productos);
    if (!j) crearBase();
    if (Object.keys(encontrados).length) dejarAMano();
    Object.entries(encontrados).forEach(([pid, v]) => {
      j.items[pid] = { ...(j.items[pid] || {}), fact: v };
      pend[pid] = { ...(pend[pid] || {}), fact: v };
    });
    await guardarAhora();
    pintarLista();
    pintarPie();
    const n = Object.keys(encontrados).length;
    if (noReconocidos.length) {
      dialogo({
        titulo: 'Se cargó una parte',
        html: '<p>Se cargaron <b>' + n + '</b> productos. Estas líneas no las reconocí; cargalas a mano:</p>' +
          '<ul class="lista-simple">' + noReconocidos.map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul>'
      });
    } else {
      toast('Ventas cargadas: ' + n + ' productos', 'bien');
    }
  }

  async function sinMobility() {
    const ok = await confirmar('No hubo nada facturado', 'El control se hace solo con las ventas sin factura.', 'No hubo');
    if (!ok) return;
    dejarAMano();
    cambiarOtros({ sinMobility: true });
    await guardarAhora();
    pintarTodo();
  }

  // Lo que ya esté anotado se cambia por lo que diga Mobility.
  async function traerDeMobility() {
    if (hayFacturacion(j)) {
      const ok = await confirmar('Traer las ventas de nuevo', 'Lo facturado de cada producto se cambia por lo que diga Mobility ahora.', 'Traer');
      if (!ok) return;
    }
    cambiarOtros({ ...pedido(ahoraISO()), ...(j.sinMobility ? { sinMobility: false } : {}) });
    await guardarAhora();
    pintarTodo();
  }

  // Solo en modo prueba: para ver cómo queda el control sin tener lo de Mobility.
  async function llenarEjemplo() {
    Object.entries(mobilityDeEjemplo(j)).forEach(([pid, v]) => {
      j.items[pid] = { ...j.items[pid], fact: v };
      pend[pid] = { ...(pend[pid] || {}), fact: v };
    });
    await guardarAhora();
    pintarTodo();
  }

  function verPrediccion(pid) {
    const p = porId[pid];
    const pr = preds[pid];
    const guardada = it(pid).pred;
    const d = planta.de(pid);
    const hay = [d.volvio != null && capitalizar(nombreVolvio()) + (d.volvio === 1 ? ' volvió <b>1</b>' : ' volvieron <b>' + fmt(d.volvio) + '</b>'), d.enPlanta != null && 'En planta hay <b>' + fmt(d.enPlanta) + '</b>'].filter(Boolean).join(' · ');
    const filas = (pr.muestras || []).map((m) =>
      '<tr><td>' + capitalizar(fechaCorta(m.fecha)) + '</td><td class="num">' + m.vendido + '</td><td>' + (m.agotado ? 'se agotó' : '') + '</td></tr>').join('');
    dialogo({
      titulo: p.nombre + (p.medida ? ' ' + p.medida : ''),
      html: '<p class="sug-grande">Sugerido: <b>' + (guardada ?? pr.sugerido ?? '—') + '</b>' +
        (pr.sugerido != null ? ' · confianza ' + pr.confianza : '') + '</p>' +
        '<p>' + esc(pr.texto) + '</p>' +
        (hay ? '<p>' + hay + '</p>' : '') +
        (guardada != null && pr.sugerido != null && guardada !== pr.sugerido
          ? '<p class="sutil">Con los datos de ahora daría ' + pr.sugerido + '. Se guarda el valor del momento en que se armó la planilla.</p>' : '') +
        (filas ? '<table class="tabla compacta"><thead><tr><th>Día</th><th class="num">Vendió</th><th></th></tr></thead><tbody>' + filas + '</tbody></table>' : '')
    });
  }

  // Lo mismo que el panel: hoja de carga de hoy en adelante; hoja de control con la vuelta
  // contada; y las planillas del programa actual, como la grilla de papel.
  async function imprimir() {
    await guardarAhora();
    const modo = planillaImprimible(j, fecha, hoyISO());
    if (!modo) {
      toast('La hoja de carga es de hoy en adelante. La hoja de control se imprime con la vuelta contada');
      return;
    }
    const h = await datosHoja(app, fecha, repartoId, modo);
    imprimirHojas($('#impresion'), [h]);
  }

  // ── Eventos ──────────────────────────────────────────────────────────────
  raiz.addEventListener('click', (e) => {
    const t = e.target.closest('button, [data-ir]');
    if (!t || !raiz.contains(t)) return;
    if (t.dataset.paso) { irA(t.dataset.paso); return; }
    if (t.dataset.ir) { irA(t.dataset.ir); return; }
    if (t.dataset.info) { verPrediccion(t.dataset.info); return; }
    if (t.dataset.d) {
      const fila = t.closest('[data-id]');
      const pid = fila.dataset.id;
      const campo = t.dataset.campo;
      const actual = campo === 'salida' ? salidaMostrada(pid) : it(pid)[campo];
      const nuevo = Math.max(0, (actual || 0) + Number(t.dataset.d));
      cambiar(pid, campo, nuevo);
      return;
    }
    const a = t.dataset.accion;
    if (a === 'confirmar-lista') confirmarLista();
    else if (a === 'confirmar-salida') confirmarSalida();
    else if (a === 'confirmar-vuelta') confirmarVuelta();
    else if (a === 'cerrar') cerrarJornada();
    else if (a === 'imprimir') imprimir();
    else if (a === 'reabrir') reabrir();
    else if (a === 'editar-salida') editar('salida');
    else if (a === 'editar-vuelta') editar('vuelta');
    else if (a === 'listo-salida') listo('salida');
    else if (a === 'listo-vuelta') listo('vuelta');
    else if (t.id === 'btn-pegar') pegarFacturacion();
    else if (t.id === 'btn-sin-mobility') sinMobility();
    else if (t.id === 'btn-ejemplo') llenarEjemplo();
    else if (t.id === 'btn-mobility') traerDeMobility();
    else if (t.id === 'btn-imprimir') imprimir();
    else if (t.id === 'btn-borrar') borrarPlanilla();
  });

  raiz.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'f-texto') { filtro.texto = t.value; pintarLista(); return; }
    if (t.id === 'notas') { cambiarOtros({ notas: t.value }); guardarLuego(); return; }
    if (t.dataset.dato) {
      // la primera vez se guardan también los que vinieron de la última jornada
      const base = (j && j.datos && Object.keys(j.datos).length) ? {} : datosDelDia(app, j, fecha, repartoId);
      cambiarOtros({ datos: { ...base, [t.dataset.dato]: t.value.trim() } });
      guardarLuego();
      $('#datos-resumen').innerHTML = resumenDatos(datosDelDia(app, j, fecha, repartoId));
      return;
    }
    if (t.dataset.campo) {
      const pid = t.closest('[data-id]').dataset.id;
      const limpio = t.value.replace(esBolsa(pid) ? /[^0-9.,]/g : /[^0-9]/g, ''); // de las bolsas se puede poner el peso
      if (limpio !== t.value) t.value = limpio;
      cambiar(pid, t.dataset.campo, num(limpio));
    }
  });

  raiz.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'f-ceros') { filtro.ocultarCeros = t.checked; pintarLista(); }
    if (t.id === 'f-volvio') { filtro.soloVolvio = t.checked; pintarLista(); }
    if (t.id === 'f-dif') { filtro.soloDif = t.checked; pintarLista(); }
    if (t.dataset.campo && j) { // se escribió un peso: queda en paquetes
      const pid = t.closest('[data-id]').dataset.id;
      if (esBolsa(pid) && t.value) t.value = (j.items[pid] || {})[t.dataset.campo] ?? '';
    }
  });

  raiz.addEventListener('focusin', (e) => {
    if (e.target.tagName === 'INPUT' && e.target.dataset.campo) e.target.select();
  });

  // Enter pasa al siguiente casillero de la misma columna
  raiz.addEventListener('keydown', (e) => {
    const t = e.target;
    if (e.key !== 'Enter' || !t.dataset || !t.dataset.campo) return;
    e.preventDefault();
    const todos = [...raiz.querySelectorAll('#lista input[data-campo="' + t.dataset.campo + '"]')];
    const sig = todos[todos.indexOf(t) + 1];
    if (sig) sig.focus(); else t.blur();
  });

  pintarTodo();
  cargarVentas();

  // Lo que hay en planta, al día mientras la pantalla está abierta. Si se está escribiendo o
  // tocando algo, solo cambian los números: la lista se redibuja después.
  let codigos = null;
  const toque = cuidarToque(() => { if (paso === 'salida' && !escribiendo()) { pintarHerramientas(); pintarLista(); } });
  const mirarPlanta = () => {
    if (!sigueVigente()) return;
    const antes = planta;
    planta = resumenPlanta(app.volvio(fecha), codigos.enPlanta());
    if (paso !== 'salida') return;
    if (planta.conQR !== antes.conQR || planta.hay !== antes.hay) toque.repintar();
    else raiz.querySelectorAll('#lista [data-id]').forEach((el) => actualizarFila(el.dataset.id));
  };
  const mirarLuego = debounce(mirarPlanta, 300);
  app.codigosVivos({ deLector: false }).then((c) => {
    if (!sigueVigente()) return;
    codigos = c;
    codigos.alCambiar = mirarLuego;
    mirarPlanta();
  }).catch((e) => console.warn('En planta:', e));

  return () => {
    if (codigos && codigos.alCambiar === mirarLuego) codigos.alCambiar = null;
    toque.dejar();
    guardarAhora();
    dejarDeEscuchar && dejarDeEscuchar();
    dejarRobot();
    clearInterval(relojRobot);
    window.removeEventListener('pagehide', alSalir);
    document.removeEventListener('visibilitychange', alSalir);
    document.removeEventListener('visibilitychange', alVolver);
  };
}
