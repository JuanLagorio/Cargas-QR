// ── Ventas facturadas en Mobility ──────────────────────────────────────────
// Cuentas sobre el reporte "Productos por items" (sin guardar nada). El reporte lo baja el
// robot (carpeta robot/), que usa este mismo archivo: acá está qué suma y qué resta.
import { normalizar } from './util.js';
import { hayFacturacion, tieneMovimiento } from './calc.js';

// Cómo queda anotado en la planilla, en `mobility.estado`:
//   pedido → buscando → listo
//   vacio = Mobility no tiene nada de ese reparto ese día · error = no se pudo, hay que reintentar
//   a-mano = alguien cargó lo facturado a mano: el robot no lo pisa
export const EN_CAMINO = ['pedido', 'buscando'];

// El reparto en Mobility es el "Vendedor": reparto1, reparto2… y estos dos por la zona.
// Si alguno cambia de nombre se corrige en Ajustes → Repartos.
const ZONAS = { reparto4: 'puntadeleste/piriapolis', puntadeleste: 'puntadeleste/piriapolis', reparto5: 'costadeoro' };

export function vendedorDe(reparto) {
  if (!reparto) return '';
  const propio = String(reparto.mobility || '').trim();
  const nombre = normalizar(reparto.nombre);
  return propio || ZONAS[nombre] || nombre;
}

// "4_4" → "4" · "169" → "169" · "N/A" (redondeo) → null
export function codigoDe(texto) {
  const t = String(texto || '').trim();
  if (!t || /^n\/?a$/i.test(t)) return null;
  const m = t.match(/^(.+)_\1$/);
  return m ? m[1] : t;
}

// 1 suma · −1 resta · 0 no mueve productos · null = tipo desconocido
export function signoDe(tipo) {
  const t = normalizar(tipo);
  if (t.startsWith('notadecredito')) return -1;
  if (t.startsWith('notadedebito') || t.startsWith('eremito')) return 0;
  if (t.startsWith('efactura') || t.startsWith('eticket')) return 1;
  return null;
}

// Las bolsas se cobran por kilo pero salen por paquete. Acá va lo que pesa un paquete, más o
// menos: en diciembre de 2026 los grandes pesaron de 9,7 a 12,5 kg y los chicos de 4,4 a 5,05.
const KILOS_POR_PAQUETE = { 138: 11.5, 183: 4.7 };
const enKilos = (n) => (n >= 1000 ? n / 1000 : n); // a veces va en gramos: 11500

// Cantidad facturada → unidades que salieron del camión: 11,65 kg de bolsas grandes = 1 paquete.
export function unidadesDe(codigo, cantidad) {
  const peso = KILOS_POR_PAQUETE[codigo];
  if (!peso) return cantidad;
  const kilos = enKilos(cantidad);
  if (Number.isInteger(kilos) && kilos < peso * 0.7) return kilos; // "2" no son 2 kilos: son 2 paquetes
  return Math.max(1, Math.round(kilos / peso));
}

const redondo = (n) => Math.round(n * 100) / 100;

// Unidades vendidas por producto.
//  filas: [{ tipo, numero, vendedor, codigo, producto, cantidad }]
//  → { unidades: { productoId: n }, otros: [{ codigo, nombre, n }], porKilo: [{ productoId, kilos, n }],
//      documentos, tiposRaros }
//  otros = lo que se facturó y no está en la lista de productos del programa
export function sumarMobility(filas, { vendedor, productos }) {
  const porCodigo = new Map(productos.filter((p) => p.codigo).map((p) => [String(p.codigo), p.id]));
  const v = normalizar(vendedor);
  const unidades = {};
  const otros = new Map();
  const porKilo = new Map();
  const documentos = new Set();
  const tiposRaros = new Set();
  filas.forEach((f) => {
    if (normalizar(f.vendedor) !== v) return; // el filtro de Mobility busca por parte del nombre
    const signo = signoDe(f.tipo);
    if (signo == null) tiposRaros.add(f.tipo);
    documentos.add(f.tipo + '|' + f.numero);
    const codigo = codigoDe(f.codigo);
    const cantidad = Number(String(f.cantidad).replace(',', '.'));
    if (!signo || !codigo || !cantidad) return;
    const n = unidadesDe(codigo, cantidad);
    const pid = porCodigo.get(codigo);
    if (pid) {
      unidades[pid] = redondo((unidades[pid] || 0) + signo * n);
      if (codigo in KILOS_POR_PAQUETE) {
        const k = porKilo.get(pid) || { productoId: pid, kilos: 0 };
        k.kilos = redondo(k.kilos + signo * enKilos(cantidad));
        porKilo.set(pid, k);
      }
      return;
    }
    const o = otros.get(codigo) || { codigo, nombre: f.producto, n: 0 };
    o.n = redondo(o.n + signo * n);
    otros.set(codigo, o);
  });
  return { unidades, otros: [...otros.values()].filter((o) => o.n),
    porKilo: [...porKilo.values()].filter((k) => k.kilos).map((k) => ({ ...k, n: unidades[k.productoId] })), documentos: documentos.size, tiposRaros: [...tiposRaros] };
}

// Lo que hay que anotar en la planilla: lo facturado de cada producto, y 0 en lo que salió
// y no se facturó (o ya tenía un número de antes).
export function facturadoEnPlanilla(j, unidades) {
  const items = {};
  Object.entries((j && j.items) || {}).forEach(([pid, it]) => { if (it && (tieneMovimiento(it) || it.fact != null)) items[pid] = { fact: 0 }; });
  Object.entries(unidades).forEach(([pid, n]) => { items[pid] = { fact: n }; });
  return items;
}

// Pedido para el robot. Una vez que están las ventas no se vuelve a pedir solo.
export const pedido = (ahora) => ({ mobility: { estado: 'pedido', pedido: ahora, error: null } });
export function hayQuePedir(j) {
  const e = j && j.mobility && j.mobility.estado;
  return !hayFacturacion(j) && e !== 'a-mano' && !EN_CAMINO.includes(e);
}

// El robot avisa cada dos minutos que está andando.
export const robotAnda = (visto, ahora = Date.now()) => !!visto && ahora - new Date(visto).getTime() < 6 * 60000;

// Qué decir de las ventas de Mobility: { titulo, detalle, boton, buscando }
//  visto: la última vez que avisó el robot · null = nunca se instaló · undefined = no se sabe
//  cuando: para escribir una fecha y hora
export function situacion(j, { visto, conSenal = true, vendedor = '', cuando = String, ahora = Date.now() } = {}) {
  const m = (j && j.mobility) || {};
  const aMano = 'pegalo desde Excel o anotalo en cada producto.';
  if (EN_CAMINO.includes(m.estado) && visto !== null) {
    if (!conSenal) return { titulo: 'Ventas pendientes.', detalle: 'Sin señal: se buscan en Mobility cuando vuelva internet.' };
    if (visto && !robotAnda(visto, ahora)) {
      return { titulo: 'El robot de Mobility no contesta.', detalle: 'La última vez fue el ' + cuando(visto) + '. Fijate que la PC de administración esté prendida: cuando vuelva, trae las ventas solo. Si no, ' + aMano };
    }
    return { titulo: 'Buscando las ventas en Mobility…', detalle: 'Tarda alrededor de un minuto.', buscando: true };
  }
  if (m.estado === 'error') return { titulo: 'No se pudieron traer las ventas de Mobility.', detalle: (m.error || '') + '.', boton: 'Reintentar' };
  if (m.estado === 'vacio') return { titulo: 'Ventas pendientes.', detalle: 'En Mobility no hay nada facturado por «' + (m.vendedor || vendedor) + '» ese día.', boton: 'Buscar de nuevo' };
  if (m.estado === 'listo') {
    return { titulo: '', detalle: 'Ventas de Mobility traídas el ' + cuando(m.cuando) + ': ' + m.documentos + (m.documentos === 1 ? ' documento.' : ' documentos.'), boton: 'Traer de nuevo' };
  }
  return { titulo: hayFacturacion(j) ? '' : 'Ventas pendientes.', detalle: hayFacturacion(j) ? '' : 'Falta lo facturado en Mobility de este reparto: ' + aMano, boton: visto ? 'Traer de Mobility' : null };
}
