// ── Arranque, ingreso, rutas y guardado ────────────────────────────────────
import { LocalStore, FirebaseStore, fusionar } from './store.js';
import { generarDemo, ventasDeEjemplo } from './demo.js';
import { hoyISO, sumarDias, rangosFaltantes, unirRangos, plural, jornadaId } from './util.js';
import { rangoAnioAnterior } from './predict.js';
import { leerVentas, entrarVentas, salirVentas, esFaltaDePermiso } from './ventas.js';
import { leerProgramaActual, juntarConfig } from './viejo.js';
import { loQueVolvio, resumenPlanta } from './planta.js';
import { ico, toast, temaActual, ponerTema, pintarTema } from './ui.js';
import * as vistaHoy from './views/hoy.js';
import * as vistaJornada from './views/jornada.js';
import * as vistaPanel from './views/panel.js';
import * as vistaHistorial from './views/historial.js';
import * as vistaAjustes from './views/ajustes.js';
import * as vistaStickers from './views/stickers.js';
import * as vistaSalida from './views/salida.js';
import * as vistaVuelta from './views/vuelta.js';
import * as vistaBuscar from './views/buscar.js';
import { planillaAlDia, vueltaCerrada } from './vuelta.js';
import { pedido } from './mobility.js';
import { conPaquetes } from './bolsas.js';

const CLAVE_MODO = 'donasol_qr_modo';
const CLAVE_LECTOR = 'donasol_qr_lector';
const CLAVE_REVISAR = 'donasol_qr_revisar'; // cargas donde se leyó algo y falta controlar con el servidor
const $ = (id) => document.getElementById(id);
function guardarLocal(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* nada */ } }
function leerLocal(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }

function leerModo() {
  try { return localStorage.getItem(CLAVE_MODO); } catch (e) { return null; }
}
function guardarModo(m) {
  try { m ? localStorage.setItem(CLAVE_MODO, m) : localStorage.removeItem(CLAVE_MODO); } catch (e) { /* nada */ }
}

// ── Estado de la app ───────────────────────────────────────────────────────
export const app = {
  store: null,
  config: null,
  cache: new Map(),     // id → jornada
  cubiertos: [],        // [{ desde, hasta }] rangos de fechas ya traídos
  pendientes: 0,
  error: false,

  // Trae (una sola vez) las jornadas de un rango de fechas.
  async asegurarRango(desde, hasta) {
    for (const [d, h] of rangosFaltantes(this.cubiertos, desde, hasta)) {
      const lista = await this.store.getJornadas(d, h);
      lista.forEach((j) => this.cache.set(j.id, j));
    }
    this.cubiertos = unirRangos([...this.cubiertos, { desde, hasta }]);
  },

  // Lo que necesita la predicción de un día: las últimas semanas y, para la
  // temporada, las mismas fechas del año pasado (solo ese tramo, no el año entero).
  async asegurarHistorial(fecha) {
    const semanas = this.config.prediccion.semanas;
    await this.asegurarRango(sumarDias(fecha, -(semanas * 7 + 7)), fecha);
    await this.asegurarRango(...rangoAnioAnterior(fecha, semanas));
  },

  // Vuelve a pedir un rango aunque ya esté (para ver cambios de otros equipos).
  async refrescar(desde, hasta) {
    const lista = await this.store.getJornadas(desde, hasta);
    [...this.cache.values()].forEach((j) => {
      if (j.fecha >= desde && j.fecha <= hasta) this.cache.delete(j.id);
    });
    lista.forEach((j) => this.cache.set(j.id, j));
  },

  jornadas(desde, hasta) {
    return [...this.cache.values()].filter((j) => (!desde || j.fecha >= desde) && (!hasta || j.fecha <= hasta));
  },

  repartosActivos() {
    return this.config.repartos.filter((r) => r.activo !== false);
  },

  reparto(id) {
    return this.config.repartos.find((r) => r.id === id) || { id, nombre: id };
  },

  // Lo anotado en Registro de Ventas (sin factura) para ese día y reparto. null = no se
  // pudo saber (sin internet); { jornadas: 0 } = no anotaron nada.
  async ventasRegistradas(fecha, repartoId) {
    if (!this.store) return null;
    if (this.store.modo === 'prueba') return ventasDeEjemplo(this.cache.get(jornadaId(fecha, repartoId)));
    try {
      const r = await leerVentas(fecha, this.reparto(repartoId), this.config.productos);
      this.ventasSinPermiso = false;
      return r;
    } catch (e) {
      this.ventasSinPermiso = esFaltaDePermiso(e);
      console.warn('Registro de Ventas:', e);
      return null;
    }
  },

  productosActivos() {
    return this.config.productos.filter((p) => p.activo !== false);
  },

  producto(id) {
    return this.config.productos.find((p) => p.id === id);
  },

  // Guarda cambios de una jornada (solo los campos que cambian).
  async guardar(id, cambios) {
    this.cache.set(id, fusionar(this.cache.get(id) || { id }, cambios));
    this.pendientes++;
    pintarGuardado();
    try {
      await this.store.patchJornada(id, cambios);
      this.error = false;
    } catch (e) {
      this.error = true;
      console.error(e);
      toast(mensajeError(e), 'mal');
    } finally {
      this.pendientes--;
      pintarGuardado();
    }
  },

  // Le pide al robot las ventas de Mobility de una planilla. Sin señal, queda en la cola.
  pedirVentas(id) { return this.guardar(id, pedido(new Date().toISOString())); },

  // Borra la planilla de un día entero, como si nunca se hubiera abierto.
  // Sin señal queda anotado en el equipo y se borra cuando vuelve internet.
  async borrar(id) {
    this.cache.delete(id);
    this.pendientes++;
    pintarGuardado();
    try {
      await this.store.borrarJornada(id);
      this.error = false;
    } catch (e) {
      this.error = true;
      console.error(e);
      toast(mensajeError(e), 'mal');
    } finally {
      this.pendientes--;
      pintarGuardado();
    }
  },

  async guardarConfig(cfg) {
    // Firebase guarda hasta 1 MB por documento (las fotos van adentro de la configuración)
    if (JSON.stringify(cfg).length > 950000) {
      toast('Hay demasiadas fotos pesadas: quitá alguna y volvé a guardar.', 'mal');
      throw new Error('config muy grande');
    }
    this.config = cfg;
    try {
      await this.store.saveConfig(cfg);
    } catch (e) {
      toast(mensajeError(e), 'mal');
      throw e;
    }
  },

  async importar(lista) {
    await this.store.importarJornadas(lista);
    lista.forEach((j) => this.cache.set(j.id, conPaquetes(j)));
  },

  // Lo que hay guardado en el programa actual (solo lectura).
  async leerProgramaActual() {
    return leerProgramaActual(this.store.db);
  },

  // Guarda acá lo que se trajo. La marca "traido" va al final: si se corta en el
  // medio, se vuelve a tocar el botón y no se repite nada.
  async traer(viejo, jornadas) {
    if (jornadas.length) await this.importar(jornadas);
    await this.guardarConfig({ ...juntarConfig(this.config, viejo.config), traido: new Date().toISOString() });
  },

  // Los códigos en planta y en camiones, siempre a mano para que el lector conteste al
  // instante. Se piden una sola vez por apertura del programa.
  codigosVivos({ deLector = true } = {}) {
    if (deLector) guardarLocal(CLAVE_LECTOR, '1'); // en este equipo se cargan camiones: la próxima vez se piden de entrada
    if (!this.promesaCodigos) {
      this.promesaCodigos = this.store.stickers.abrirCodigos();
      this.promesaCodigos.catch(() => { this.promesaCodigos = null; });
    }
    return this.promesaCodigos;
  },

  // Para programar: lo que volvió el último día de reparto y lo que hay en planta. Lo
  // primero sale de las planillas; lo segundo, de los códigos, que pueden tardar un poco.
  volvio(fecha) { return loQueVolvio(this.jornadas(sumarDias(fecha, -7), fecha), fecha, hoyISO()); },
  async planta(fecha) {
    const codigos = await this.codigosVivos({ deLector: false }).catch(() => null);
    return resumenPlanta(this.volvio(fecha), codigos && codigos.enPlanta());
  },

  // En esta carga se leyó o se cerró algo desde este equipo: cuando haya internet y ya no
  // esté en pantalla, se controla que los números y los bidones digan lo mismo que lo leído
  // (con dos tablets, una sin señal, se pudo cerrar sin lo que leyó la otra).
  revisarLuego(cargaId) {
    this.enPantalla = cargaId;
    if (this.porRevisar.has(cargaId)) return;
    this.porRevisar.add(cargaId);
    guardarLocal(CLAVE_REVISAR, [...this.porRevisar].join());
  },
  porRevisar: new Set((leerLocal(CLAVE_REVISAR) || '').split(',').filter(Boolean)),
  enPantalla: null,

  async ponerAlDia(cargaId) {
    const st = this.store.stickers;
    const movs = await st.getMovimientos(cargaId, { delServidor: true });
    const j = await this.store.getJornada(cargaId);
    if (!j) return;
    const cambios = planillaAlDia(j, movs);
    if (Object.keys(cambios).length) await this.guardar(cargaId, cambios);
    if (vueltaCerrada(j)) await st.emparejar(movs);
  },

  // Revisa lo que se leyó sin señal y no se conocía, lo que se pasó de un camión a otro y
  // las cargas que quedaron para controlar. Si ya se habían cerrado, corrige sus números.
  async resolverEscaneos() {
    if (!this.store || (this.store.modo === 'firebase' && !navigator.onLine) || this.resolviendo) return;
    const revisar = [...this.porRevisar].filter((id) => id !== this.enPantalla);
    if (!this.hayPorConfirmar && !revisar.length) return;
    this.resolviendo = true;
    try {
      const st = this.store.stickers;
      this.hayPorConfirmar = false; // si mientras tanto se lee otro, se vuelve a poner
      const hechos = await st.resolverPorConfirmar();
      for (const cargaId of new Set([...hechos.flatMap((m) => [m.cargaId, m.otraCarga]).filter(Boolean), ...revisar])) {
        await this.ponerAlDia(cargaId);
        if (cargaId === this.enPantalla) continue;
        this.porRevisar.delete(cargaId);
        guardarLocal(CLAVE_REVISAR, [...this.porRevisar].join());
      }
      const nuevos = hechos.filter((m) => !m.sacado);
      const mal = nuevos.filter((m) => m.rechazado).length;
      if (nuevos.length) toast(mal ? plural(mal, 'código leído sin señal no sirve', 'códigos leídos sin señal no sirven') + ': mirá la carga' : 'Se confirmó lo leído sin señal', mal ? 'mal' : 'bien');
    } catch (e) {
      this.hayPorConfirmar = true; // se vuelve a intentar solo
      console.warn('A confirmar:', e);
    } finally {
      this.resolviendo = false;
    }
  },
  hayPorConfirmar: true,
  resolviendo: false,

  async salir() {
    if (this.store && this.store.modo === 'prueba') {
      guardarModo(null);
      location.hash = '';
      location.reload();
      return;
    }
    await salirVentas();
    await FirebaseStore.iniciarApp().auth().signOut();
    location.hash = '';
    location.reload();
  },

  async entrarPrueba() {
    guardarModo('prueba');
    location.hash = '';
    location.reload();
  }
};

function mensajeError(e) {
  const c = (e && e.code) || '';
  if (c.includes('permission')) return 'Firebase no da permiso para guardar. Revisá las reglas (están en reglas-firestore.txt).';
  if (c.includes('unavailable')) return 'Sin conexión: se guarda cuando vuelva internet.';
  return 'No se pudo guardar. Probá de nuevo.';
}

// ── Indicador de guardado ──────────────────────────────────────────────────
function pintarGuardado() {
  const el = $('estado-guardado');
  if (!el || !app.store) return;
  let html, clase;
  const online = navigator.onLine;
  if (app.store.modo === 'prueba') {
    html = ico('candado') + '<span>Solo este equipo</span>'; clase = 'neutro';
  } else if ((app.pendientes > 0 || app.cola) && !online) {
    html = ico('sin-nube') + '<span>Sin señal · guardado en el equipo</span>'; clase = 'aviso';
  } else if (app.pendientes > 0 || app.cola) {
    html = ico('nube') + '<span>Guardando…</span>'; clase = 'neutro';
  } else if (!online) {
    html = ico('sin-nube') + '<span>Sin señal</span>'; clase = 'aviso';
  } else if (app.error) {
    html = ico('alerta') + '<span>Error al guardar</span>'; clase = 'mal';
  } else {
    html = ico('nube') + '<span>Al día</span>'; clase = 'bien';
  }
  el.className = 'estado-guardado ' + clase;
  el.innerHTML = html;
}
window.addEventListener('online', pintarGuardado);
window.addEventListener('offline', pintarGuardado);

// ── Rutas ──────────────────────────────────────────────────────────────────
const RUTAS = [
  { re: /^#?\/?$/, nav: 'hoy', titulo: 'Repartos', vista: vistaHoy, params: () => ({}) },
  { re: /^#\/hoy\/(\d{4}-\d{2}-\d{2})$/, nav: 'hoy', titulo: 'Repartos', vista: vistaHoy, params: (m) => ({ fecha: m[1] }) },
  { re: /^#\/j\/(\d{4}-\d{2}-\d{2})\/([^/?]+)(?:\?paso=(\w+))?$/, nav: 'hoy', titulo: 'Planilla', vista: vistaJornada,
    params: (m) => ({ fecha: m[1], repartoId: decodeURIComponent(m[2]), paso: m[3] }) },
  { re: /^#\/salida\/(\d{4}-\d{2}-\d{2})\/([^/?]+)$/, nav: 'hoy', pantalla: 'salida', titulo: 'Cargar', vista: vistaSalida,
    params: (m) => ({ fecha: m[1], repartoId: decodeURIComponent(m[2]) }) },
  { re: /^#\/vuelta\/(\d{4}-\d{2}-\d{2})\/([^/?]+)$/, nav: 'hoy', pantalla: 'vuelta', titulo: 'Vuelta', vista: vistaVuelta,
    params: (m) => ({ fecha: m[1], repartoId: decodeURIComponent(m[2]) }) },
  { re: /^#\/stickers(?:\/(impresos|lotes|medida))?$/, nav: 'stickers', titulo: 'Stickers', vista: vistaStickers, params: (m) => ({ pestana: m[1] }) },
  { re: /^#\/panel(?:\/(imprimir|numeros))?$/, nav: 'panel', titulo: 'Panel', vista: vistaPanel, params: (m) => ({ pestana: m[1] }) },
  { re: /^#\/buscar(?:\/([A-Za-z]{2}\d{1,6}))?$/, nav: 'panel', titulo: 'Buscar', vista: vistaBuscar, params: (m) => ({ q: m[1] }) },
  { re: /^#\/historial$/, nav: 'historial', titulo: 'Historial', vista: vistaHistorial, params: () => ({}) },
  { re: /^#\/ajustes(?:\/(productos|sugerencia|datos|equipo))?$/, nav: 'ajustes', titulo: 'Ajustes', vista: vistaAjustes, params: (m) => ({ pestana: m[1] }) }
];

let limpiarVista = null;
let generacion = 0;

async function navegar() {
  const hash = location.hash || '#/';
  const ruta = RUTAS.find((r) => r.re.test(hash)) || RUTAS[0];
  const params = ruta.params(hash.match(ruta.re) || []);
  if (limpiarVista) { try { limpiarVista(); } catch (e) { /* nada */ } limpiarVista = null; }
  app.enPantalla = null;
  if (app.porRevisar.size) setTimeout(() => app.resolverEscaneos(), 3000);
  document.querySelectorAll('#nav a').forEach((a) => {
    const si = a.dataset.ruta === ruta.nav;
    a.classList.toggle('activo', si);
    if (si) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  document.body.dataset.pantalla = ruta.pantalla || ruta.nav;
  pintarTema(); // la barra del sistema acompaña al menú, que cambia al leer bidones
  document.title = ruta.titulo + ' · Cargas QR';
  window.scrollTo({ top: 0 });
  const main = $('main');
  const gen = ++generacion;
  main.classList.add('recargando');
  try {
    const limpiar = await ruta.vista.render({ app, main, params, sigueVigente: () => gen === generacion });
    if (gen === generacion) limpiarVista = limpiar || null;
    else if (limpiar) limpiar();
  } catch (e) {
    console.error(e);
    main.innerHTML = '<div class="vacio">' + ico('alerta') + '<p>Algo salió mal al abrir esta pantalla.</p><p class="sutil">' +
      (e && e.message ? e.message.replace(/</g, '&lt;') : '') + '</p></div>';
  }
  main.classList.remove('recargando');
  // Lo que tenía el foco ya no está: que el teclado y el lector de pantalla sigan desde acá.
  if (gen === generacion && (!document.activeElement || document.activeElement === document.body)) main.focus({ preventScroll: true });
}

// ── Inicio ─────────────────────────────────────────────────────────────────
async function arrancar(store) {
  app.store = store;
  try {
    app.config = await store.getConfig();
  } catch (e) {
    console.error(e);
    mostrarErrorInicio(e);
    return;
  }
  if (store.modo === 'prueba' && store.vacio()) {
    await store.importarJornadas(generarDemo(app.config));
  }
  const hoy = hoyISO();
  await app.asegurarRango(sumarDias(hoy, -120), sumarDias(hoy, 14));
  $('pantalla-ingreso').hidden = true;
  $('app').hidden = false;
  $('aviso-prueba').hidden = store.modo !== 'prueba';
  $('cargando').hidden = true;
  pintarGuardado();
  window.addEventListener('hashchange', navegar);
  // Pide que el navegador no borre lo guardado en el equipo si le falta espacio.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  navegar();
  if (store.modo === 'firebase') {
    // ¿Quedó algo sin enviar de la última vez que se usó?
    app.cola = true;
    store.db.waitForPendingWrites().catch(() => {}).then(() => { app.cola = false; pintarGuardado(); });
    if (leerLocal(CLAVE_LECTOR)) app.codigosVivos();
    app.resolverEscaneos();
    window.addEventListener('online', () => setTimeout(() => app.resolverEscaneos(), 2000));
    setInterval(() => app.resolverEscaneos(), 30000);
  }
}

function mostrarErrorInicio(e) {
  $('cargando').hidden = true;
  $('pantalla-ingreso').hidden = true;
  $('app').hidden = false;
  const permiso = e && e.code && e.code.includes('permission');
  $('main').innerHTML =
    '<div class="vacio">' + ico('alerta') +
    '<h2>' + (permiso ? 'Falta habilitar este programa en Firebase' : 'No se pudo abrir la app') + '</h2>' +
    '<p>' + (permiso
      ? 'La cuenta entró bien, pero falta agregar en Firebase las reglas de las colecciones qr_ (están en el archivo reglas-firestore.txt). Mientras tanto se puede probar con datos de ejemplo.'
      : 'Revisá la conexión a internet y volvé a intentar.') + '</p>' +
    '<p><button class="btn btn-primario" id="btn-prueba-error">Probar con datos de ejemplo</button> ' +
    '<button class="btn btn-sec" id="btn-salir-error">Salir</button></p></div>';
  $('btn-prueba-error').onclick = () => app.entrarPrueba();
  $('btn-salir-error').onclick = () => app.salir();
}

function mostrarIngreso(errorCarga) {
  $('cargando').hidden = true;
  $('app').hidden = true;
  $('pantalla-ingreso').hidden = false;
  if (errorCarga) {
    $('ingreso-error').textContent = 'No se pudo conectar con Firebase. Revisá internet o probá el modo de ejemplo.';
  }
}

function prepararIngreso() {
  $('btn-prueba').onclick = () => app.entrarPrueba();
  $('btn-salir-prueba').onclick = () => app.salir();
  $('btn-tema').onclick = () => ponerTema(temaActual() === 'dark' ? 'light' : 'dark');
  pintarTema();
  // Es un salto dentro de la pantalla, no un cambio de pantalla: no toca la dirección.
  $('saltar').addEventListener('click', (e) => { e.preventDefault(); $('main').focus(); $('main').scrollIntoView(); });
  $('btn-ver-clave').onclick = (e) => {
    const ver = $('ingreso-clave').type === 'password';
    $('ingreso-clave').type = ver ? 'text' : 'password';
    e.currentTarget.textContent = ver ? 'Ocultar' : 'Mostrar';
    e.currentTarget.setAttribute('aria-pressed', String(ver));
    e.currentTarget.setAttribute('aria-label', (ver ? 'Ocultar' : 'Mostrar') + ' la contraseña');
  };
  $('form-ingreso').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('btn-ingresar');
    $('ingreso-error').textContent = '';
    btn.disabled = true;
    btn.textContent = 'Ingresando…';
    try {
      const email = $('ingreso-email').value.trim();
      const clave = $('ingreso-clave').value;
      await FirebaseStore.iniciarApp().auth().signInWithEmailAndPassword(email, clave);
      entrarVentas(email, clave);
    } catch (err) {
      const c = (err && err.code) || '';
      $('ingreso-error').textContent = c.includes('network')
        ? 'Sin conexión. Para entrar la primera vez hace falta internet.'
        : c.includes('unauthorized-domain')
          ? 'Esta dirección no está autorizada en Firebase (Authentication → Settings → Authorized domains).'
          : 'Email o contraseña incorrectos.';
      btn.disabled = false;
      btn.textContent = 'Ingresar';
    }
  });
}

function iniciar() {
  prepararIngreso();
  if (leerModo() === 'prueba') {
    const s = new LocalStore();
    s.init().then(() => arrancar(s));
    return;
  }
  let fb;
  try {
    fb = FirebaseStore.iniciarApp();
  } catch (e) {
    mostrarIngreso(true);
    return;
  }
  let arrancado = false;
  fb.auth().onAuthStateChanged(async (user) => {
    if (user && !arrancado) {
      arrancado = true;
      const s = new FirebaseStore();
      await s.init(user);
      arrancar(s);
    } else if (!user) {
      mostrarIngreso(false);
    }
  });
}

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

iniciar();
