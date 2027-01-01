// ── Lo que volvió y lo que hay en planta (para programar la carga) ─────────
// Cuentas, sin guardar nada. La cantidad sugerida no cambia: esto solo dice qué usar
// primero, para que no quede producto viejo dando vueltas.
import { vueltaContada } from './calc.js';
import { sumarDias, diasEntre, fechaCorta } from './util.js';

const n0 = (v) => Number(v) || 0;
const DIAS_ATRAS = 7;

const salio = (j) => !!(j.pasos && (j.pasos.salida || j.pasos.vuelta || j.pasos.cierre));

// Lo que volvió el último día que salieron camiones antes del día que se programa.
//  camiones: los que salieron · contados: los que ya tienen la vuelta contada
//  porProducto: todo lo que volvió · aMano: la parte contada sin leer el QR
export function loQueVolvio(jornadas, fecha, hoy) {
  const desde = sumarDias(fecha, -DIAS_ATRAS);
  const previas = jornadas.filter((j) => j.fecha < fecha && j.fecha <= hoy && j.fecha >= desde && salio(j));
  if (!previas.length) return null;
  const dia = previas.map((j) => j.fecha).sort().pop();
  const delDia = previas.filter((j) => j.fecha === dia);
  const contadas = delDia.filter(vueltaContada);
  const porProducto = {}, aMano = {};
  contadas.forEach((j) => Object.entries(j.items || {}).forEach(([pid, it]) => {
    const v = n0(it && it.vuelta);
    if (!v) return;
    porProducto[pid] = (porProducto[pid] || 0) + v;
    const mano = Math.max(0, v - n0(it.volQR));
    if (mano) aMano[pid] = (aMano[pid] || 0) + mano;
  }));
  return { dia, camiones: delDia.length, contados: contadas.length, porProducto, aMano, total: Object.values(porProducto).reduce((a, n) => a + n, 0) };
}

// Los bidones que están en planta según los QR: { productoId: { total, vueltos } }
//  vueltos = bajaron de un camión y todavía no volvieron a salir
export function contarPlanta(codigos) {
  const n = {};
  codigos.forEach((c) => {
    if (c.estado !== 'EN_PLANTA') return;
    const x = n[c.productoId] = n[c.productoId] || { total: 0, vueltos: 0 };
    x.total++;
    if (c.cargaId) x.vueltos++;
  });
  return n;
}

// "hoy", "ayer" o "el jue 31/12"
export function cuandoVolvio(dia, hoy) {
  const d = diasEntre(dia, hoy);
  return d === 0 ? 'hoy' : d === 1 ? 'ayer' : 'el ' + fechaCorta(dia);
}

// Junta las dos cosas para mostrarlas por producto.
//  stock: lo de contarPlanta, o null si no se pudo saber
export function resumenPlanta(volvio, stock) {
  const conQR = !!stock && Object.keys(stock).length > 0;
  return {
    volvio,
    conQR, // ¿hay stickers en uso? Si no, no se sabe cuánto hay en planta
    hay: !!(volvio && volvio.total) || (conQR && Object.values(stock).some((x) => x.vueltos)),
    de(pid) {
      const enPlanta = conQR && stock[pid] ? stock[pid].total : null;
      const vueltos = conQR && stock[pid] ? stock[pid].vueltos : 0;
      return {
        volvio: volvio && volvio.contados ? volvio.porProducto[pid] || 0 : null,
        enPlanta,
        // los que tienen sticker se siguen uno por uno; del resto se sabe lo que se contó
        primero: conQR ? vueltos + ((volvio && volvio.aMano[pid]) || 0) : (volvio && volvio.porProducto[pid]) || 0
      };
    }
  };
}

// Qué hacer con los que volvieron sin vender, o que con esos alcanza. '' = no hay nada que avisar.
export function textoPrimero(primero, cargar) {
  if (!(primero > 0) || !(cargar > 0)) return '';
  const volvio = primero === 1 ? 'Volvió 1 sin vender: ' : 'Volvieron ' + primero + ' sin vender: ';
  if (primero >= cargar) return volvio + (primero === 1 ? 'usá ese' : 'alcanza con esos');
  return volvio + (primero === 1 ? 'cargalo primero' : 'cargalos primero');
}

// Lo mismo para la pantalla: con poco lugar, "sin vender" no se muestra (lo dice el aviso de arriba).
export function htmlPrimero(primero, cargar) {
  const t = textoPrimero(primero, cargar);
  return t && '<span>' + t.replace(' sin vender', '<span class="si-entra"> sin vender</span>') + '</span>';
}
