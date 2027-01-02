// Service worker: el programa abre aunque no haya internet en el depósito.
// Archivos propios: primero la red (siempre la última versión); si no hay red,
// la copia guardada. Los datos los maneja Firebase por su cuenta.
//
// OJO: la copia se guarda en IndexedDB y NO en "caches". Todas las apps de
// juanlagorio.github.io comparten "caches", y las de Cargas y Ruta Clientes
// borran las copias de las demás cada vez que se actualizan.
const VERSION = 'cargasqr-v15';
const BASE = 'qr-copia-programa';
const TABLA = 'archivos';

const APP = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css', 'css/hojas.css',
  'fuentes/atkinson.woff2', 'fuentes/atkinson-mono.woff2', 'fuentes/archivo.woff2', 'fuentes/figtree.woff2',
  'js/app.js', 'js/ui.js', 'js/util.js', 'js/calc.js', 'js/predict.js', 'js/store.js', 'js/viejo.js',
  'js/catalogo.js', 'js/importar.js', 'js/demo.js', 'js/firebase-config.js', 'js/hojas.js', 'js/ventas.js',
  'js/qr.js', 'js/qrcode.mjs', 'js/codigos.js', 'js/store-stickers.js', 'js/sticker.js', 'js/pdf.js',
  'js/carga.js', 'js/vuelta.js', 'js/planta.js', 'js/mobility.js', 'js/bolsas.js', 'js/rastreo.js', 'js/lector.js', 'js/camara.js', 'js/jsqr.mjs',
  'js/views/hoy.js', 'js/views/jornada.js', 'js/views/panel.js', 'js/views/historial.js', 'js/views/ajustes.js', 'js/views/stickers.js', 'js/views/salida.js', 'js/views/vuelta.js', 'js/views/lectura.js', 'js/views/buscar.js',
  'icons/icon-192.png', 'icons/app-192.png', 'icons/app-512.png', 'icons/app-180.png', 'icons/logo-donasol.jpg'
  // las fotos de productos se guardan solas la primera vez que se ven
];
const EXTERNOS = [
  'https://www.gstatic.com/firebasejs/9.23.0/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth-compat.js',
  'https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore-compat.js'
];

// ── Copia guardada ─────────────────────────────────────────────────────────
let conexion = null;
function abrir() {
  if (!conexion) {
    conexion = new Promise((ok, mal) => {
      const p = indexedDB.open(BASE, 1);
      p.onupgradeneeded = () => p.result.createObjectStore(TABLA);
      p.onsuccess = () => ok(p.result);
      p.onerror = () => mal(p.error);
    });
    conexion.catch(() => { conexion = null; });
  }
  return conexion;
}

async function enTabla(modo, hacer) {
  const db = await abrir();
  return new Promise((ok, mal) => {
    const tx = db.transaction(TABLA, modo);
    const pedido = hacer(tx.objectStore(TABLA));
    tx.oncomplete = () => ok(pedido && pedido.result);
    tx.onerror = tx.onabort = () => mal(tx.error);
  });
}

// "css/app.css?v=1" y "css/app.css" son el mismo archivo. Las tipografías sí
// necesitan lo que va después del "?".
function clave(url) {
  const u = new URL(url, self.location.href);
  return VERSION + '|' + u.origin + u.pathname + (u.origin === self.location.origin ? '' : u.search);
}

async function guardar(url, resp) {
  const cuerpo = await resp.arrayBuffer();
  const tipo = resp.headers.get('Content-Type') || 'application/octet-stream';
  await enTabla('readwrite', (t) => t.put({ tipo, cuerpo }, clave(url)));
}

async function copia(url) {
  const x = await enTabla('readonly', (t) => t.get(clave(url)));
  return x ? new Response(x.cuerpo, { headers: { 'Content-Type': x.tipo } }) : null;
}

async function bajarYGuardar(url, opciones) {
  const r = await fetch(url, opciones);
  if (!r.ok) throw new Error(url + ': ' + r.status);
  await guardar(url, r);
}

// ── Instalación y limpieza ─────────────────────────────────────────────────
self.addEventListener('install', (e) => {
  e.waitUntil(
    Promise.all([
      ...APP.map((u) => bajarYGuardar(new URL(u, self.location.href).href, { cache: 'no-cache' })),
      ...EXTERNOS.map((u) => bajarYGuardar(u, { mode: 'cors' }).catch(() => {}))
    ]).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // Solo se borran versiones viejas de ESTE programa.
    const claves = await enTabla('readonly', (t) => t.getAllKeys());
    const viejas = claves.filter((k) => !k.startsWith(VERSION + '|'));
    if (viejas.length) await enTabla('readwrite', (t) => { viejas.forEach((k) => t.delete(k)); });
    await self.clients.claim();
  })());
});

// ── Pedidos ────────────────────────────────────────────────────────────────
async function redPrimero(e) {
  const url = e.request.url;
  try {
    // "no-cache": siempre le pregunta al servidor si cambió (GitHub Pages deja
    // guardar 10 minutos y si no, tarda en llegar lo nuevo).
    const r = await fetch(url, { cache: 'no-cache' });
    if (r.ok) e.waitUntil(guardar(url, r.clone()).catch(() => {}));
    return r;
  } catch (err) {
    const guardada = await copia(url).catch(() => null);
    if (guardada) return guardada;
    if (e.request.mode === 'navigate') {
      const inicio = await copia(new URL('index.html', self.location.href).href).catch(() => null);
      if (inicio) return inicio;
    }
    return Response.error();
  }
}

async function copiaPrimero(e, opciones) {
  const url = e.request.url;
  const guardada = await copia(url).catch(() => null);
  if (guardada) return guardada;
  const r = await fetch(url, opciones);
  if (r.ok) e.waitUntil(guardar(url, r.clone()).catch(() => {}));
  return r;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const propio = url.origin === self.location.origin;
  const sdk = url.href.startsWith('https://www.gstatic.com/firebasejs/');
  const fuente = url.host === 'fonts.googleapis.com' || url.host === 'fonts.gstatic.com';
  if (propio && !url.pathname.includes('/fotos/')) e.respondWith(redPrimero(e));
  else if (propio) e.respondWith(copiaPrimero(e));
  else if (sdk || fuente) e.respondWith(copiaPrimero(e, { mode: 'cors' }));
  // Firestore y Auth van directo
});
