// ── Stickers: códigos, lotes y estados (cuentas, sin guardar nada) ─────────

export const ESTADOS_CODIGO = {
  EN_PLANTA: { label: 'En planta', tono: 'bien',   icono: 'ok' },
  EN_CAMION: { label: 'En camión', tono: 'info',   icono: 'camion' },
  VENDIDO:   { label: 'Vendido',   tono: 'neutro', icono: 'ok' },
  ANULADO:   { label: 'Anulado',   tono: 'mal',    icono: 'cerrar' }
};

// El código de cada bidón: las dos letras de su producto y seis números, que suben de a
// uno por cada sticker con esas letras (HI000001, HI000002… SH000001…). Nunca se repite.
// En modo prueba arrancan en 900001: así un sticker de prueba que termine pegado en un
// bidón nunca se confunde con uno de verdad.
export const PRIMERO_PRUEBA = 900001;
// PR000001 a PR000035 ya están impresos en papel: también son de prueba.
export const LETRAS_PRUEBA = 'PR';
export const PRUEBA_YA_IMPRESOS = 35;
export function esDePrueba(codigo) {
  return codigo.startsWith(LETRAS_PRUEBA) || Number(codigo.slice(2)) >= PRIMERO_PRUEBA;
}

// Cada impresión se guarda entera o no se guarda (una sola operación de Firebase,
// que admite 500 cambios: 2 por sticker). Para más, se sigue con el mismo lote.
export const MAX_POR_VEZ = 200;

export function formatoCodigo(letras, n) {
  return letras + String(n).padStart(6, '0');
}

// Lo que se leyó → 'HI000123', o null si no es un código de sticker. Siempre son seis
// números: un lote (HI125) no se confunde.
export function leerCodigo(texto) {
  const t = String(texto || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z]{2}\d{6}$/.test(t) && Number(t.slice(2)) > 0 ? t : null;
}
// Escrito a mano se pueden saltear los ceros: 'hi 123' → 'HI000123'.
export function completarCodigo(texto) {
  const m = String(texto || '').toUpperCase().replace(/[^A-Z0-9]/g, '').match(/^([A-Z]{2})(\d{1,6})$/);
  return m ? leerCodigo(formatoCodigo(m[1], Number(m[2]))) : null;
}

// Cada producto tiene dos letras, que se eligen la primera vez que se imprime. Van en el
// código y en el lote, que además lleva un número que sube solo con cada tanda: HI1, HI2…
// Sin Ñ: no entra en un QR de este tamaño y hay lectores que no la mandan bien.
// PR son los stickers de prueba ya impresos; DS, los códigos de la primera versión.
export const LETRAS_LOTE = 2;
export const MAX_LOTE = 99999; // cinco números: con seis se confundiría con un código
const RESERVADAS = [LETRAS_PRUEBA, 'DS'];
export function limpiarLetra(texto) {
  return String(texto || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, LETRAS_LOTE);
}
export function letrasReservadas(letra) {
  return RESERVADAS.includes(letra);
}
export function letrasListas(letra) {
  return String(letra || '').length === LETRAS_LOTE && !letrasReservadas(letra);
}

export function nombreLote(letra, numero) {
  return letra + numero;
}

// Lotes que se pueden usar para un producto: el que sigue y el último (para
// imprimir más stickers de la misma tanda). null si todavía no tiene las letras.
export function opcionesLote(l) {
  if (!l || !letrasListas(l.letra)) return null;
  const ultimo = Number(l.ultimo) || 0;
  return {
    nuevo: { letra: l.letra, numero: ultimo + 1, nombre: nombreLote(l.letra, ultimo + 1) },
    seguir: ultimo > 0 ? { letra: l.letra, numero: ultimo, nombre: nombreLote(l.letra, ultimo), elaboracion: l.elaboracion || '' } : null
  };
}

export class ErrorSticker extends Error {
  constructor(code, mensaje) { super(mensaje); this.code = code; }
}

// Arma todo lo que se guarda al imprimir. Se llama ADENTRO de la reserva, con el
// último número de esas letras y el lote recién leídos, para que dos equipos no usen los
// mismos.  ultimoCodigo: 0 o null si esas letras no se usaron nunca.
//  pedido: { id, producto, nombre, letra, numero, continua, elaboracion, cantidad }
export function armarImpresion({ pedido, ultimoCodigo, lote, prueba, usuario, ahora, letras = pedido.letra }) {
  const { producto, letra, numero, cantidad } = pedido;
  if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > MAX_POR_VEZ) {
    throw new ErrorSticker('cantidad', 'La cantidad tiene que ser entre 1 y ' + MAX_POR_VEZ + '.');
  }
  if (!letrasListas(letra) || !Number.isInteger(numero) || numero < 1 || numero > MAX_LOTE) throw new ErrorSticker('lote', 'El lote son dos letras (menos DS y PR) y un número de hasta 5 cifras.');
  const nombre = nombreLote(letra, numero);
  if (opcionesLote(lote)) {
    const ultimo = Number(lote.ultimo) || 0;
    const sigueIgual = lote.letra === letra && numero === (pedido.continua ? ultimo : ultimo + 1);
    if (!sigueIgual) {
      throw new ErrorSticker('lote-cambio', 'El lote de este producto cambió desde otro equipo (ahora va por ' +
        nombreLote(lote.letra, ultimo) + '). Revisalo y volvé a tocar el botón.');
    }
  }
  const previo = ultimoCodigo || (prueba && letras !== LETRAS_PRUEBA ? PRIMERO_PRUEBA - 1 : 0);
  const desde = previo + 1;
  if (previo + cantidad > (prueba ? 999999 : PRIMERO_PRUEBA - 1)) throw new ErrorSticker('contador', 'Se acabaron los números para ' + letras + '. Elegí otras letras para este producto en Lotes.');
  const codigos = Array.from({ length: cantidad }, (_, i) => formatoCodigo(letras, desde + i));
  const comun = { productoId: producto.id, productoCodigo: producto.codigo || '', nombre: pedido.nombre, lote: nombre };
  return {
    ultimoCodigo: previo + cantidad,
    lote: { letra, ultimo: numero, elaboracion: pedido.elaboracion },
    impresion: {
      id: pedido.id, ...comun, elaboracion: pedido.elaboracion, cantidad,
      desde: codigos[0], hasta: codigos[cantidad - 1], cuando: ahora, usuario
    },
    codigos: codigos.map((codigo) => ({
      codigo, ...comun, elaboracion: pedido.elaboracion, impresionId: pedido.id,
      estado: 'EN_PLANTA', cargaId: null, cuando: ahora
    })),
    movimientos: codigos.map((codigo) => movimiento({ codigo, ...comun }, 'impresion', usuario, ahora))
  };
}

// Un renglón del historial. El id fijo evita anotar dos veces lo mismo; reimprimir y
// sacar de un camión sí pueden pasar más de una vez.
export function movimiento(c, tipo, usuario, ahora) {
  return {
    id: c.codigo + '_' + tipo + (['reimpresion', 'sacado'].includes(tipo) ? '_' + Date.parse(ahora).toString(36) : ''),
    codigo: c.codigo, tipo, productoId: c.productoId, lote: c.lote, cargaId: c.cargaId || null, cuando: ahora, usuario
  };
}

// Un bidón leído al cargar el camión. Id fijo por código y carga: leerlo de nuevo, o
// desde otra tablet, no suma otro.
//  paso: 'salida' o 'recarga' · antes: cómo estaba, para poder deshacerlo
export function movimientoCarga({ codigo, c, cargaId, paso, anomalia, usuario, ahora }) {
  return {
    id: codigo + '_carga_' + cargaId, codigo, tipo: 'carga', paso, cargaId, cuando: ahora, usuario,
    productoId: c ? c.productoId : null, nombre: c ? c.nombre : '', lote: c ? c.lote : '',
    antes: comoEstaba(c),
    ...(anomalia ? { anomalia } : {}), ...(c ? {} : { porConfirmar: true })
  };
}

// En planta, cargaId dice de qué camión volvió: para deshacer una lectura no importa.
export function comoEstaba(c) {
  return c ? { estado: c.estado, cargaId: c.estado === 'EN_PLANTA' ? null : c.cargaId || null } : null;
}

// Un bidón leído al volver. También con id fijo.
//  c: lo que se sabe del código, o el movimiento de carga con el que salió
export function movimientoVuelta({ codigo, c, cargaId, anomalia, usuario, ahora }) {
  return {
    id: codigo + '_vuelta_' + cargaId, codigo, tipo: 'vuelta', cargaId, cuando: ahora, usuario,
    productoId: c ? c.productoId : null, nombre: c ? c.nombre : '', lote: c ? c.lote : '',
    antes: c ? (c.estado ? comoEstaba(c) : { estado: 'EN_CAMION', cargaId }) : null,
    ...(anomalia ? { anomalia } : {}), ...(c ? {} : { porConfirmar: true })
  };
}

// Salió y no volvió. m: el movimiento de carga
export function movimientoVenta(m, usuario, ahora) {
  return {
    id: m.codigo + '_venta_' + m.cargaId, codigo: m.codigo, tipo: 'venta', cargaId: m.cargaId, cuando: ahora, usuario,
    productoId: m.productoId, nombre: m.nombre || '', lote: m.lote || ''
  };
}

// Solo se anula lo que está en planta: lo que salió en un camión o se vendió
// tiene que seguir en el control.
export function sePuedeAnular(c) {
  return c.estado === 'EN_PLANTA';
}
