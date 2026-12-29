// ── Stickers: códigos, lotes y estados (cuentas, sin guardar nada) ─────────

export const ESTADOS_CODIGO = {
  EN_PLANTA: { label: 'En planta', tono: 'bien',   icono: 'ok' },
  EN_CAMION: { label: 'En camión', tono: 'info',   icono: 'camion' },
  VENDIDO:   { label: 'Vendido',   tono: 'neutro', icono: 'ok' },
  ANULADO:   { label: 'Anulado',   tono: 'mal',    icono: 'cerrar' }
};

// DS = stickers de verdad. PR = modo prueba. Nunca se mezclan: cada modo guarda
// en su lugar y solo reconoce los suyos.
export const PREFIJO_REAL = 'DS';
export const PREFIJO_PRUEBA = 'PR';
// PR000001 a PR000035 ya están impresos en papel: en prueba se sigue desde ahí.
export const PRUEBA_YA_IMPRESOS = 35;

// Cada impresión se guarda entera o no se guarda (una sola operación de Firebase,
// que admite 500 cambios: 2 por sticker). Para más, se sigue con el mismo lote.
export const MAX_POR_VEZ = 200;

export function formatoCodigo(prefijo, n) {
  return prefijo + String(n).padStart(6, '0');
}

// Lo que se leyó o se escribió → 'DS000123', o null si no es un código de sticker.
export function leerCodigo(texto) {
  const m = String(texto || '').toUpperCase().replace(/[^A-Z0-9]/g, '').match(/^(DS|PR)(\d{1,9})$/);
  return m && Number(m[2]) > 0 ? formatoCodigo(m[1], Number(m[2])) : null;
}

// El lote son dos letras, que se eligen la primera vez que se imprime el producto, y un
// número que sube solo: HI1, HI2… DS y PR no se pueden usar: se confundirían con un código.
export const LETRAS_LOTE = 2;
export function limpiarLetra(texto) {
  return String(texto || '').toUpperCase().replace(/[^A-ZÑ]/g, '').slice(0, LETRAS_LOTE);
}
export function letrasReservadas(letra) {
  return letra === PREFIJO_REAL || letra === PREFIJO_PRUEBA;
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
// último código y el lote recién leídos, para que dos equipos no usen los mismos.
//  pedido: { id, producto, nombre, letra, numero, continua, elaboracion, cantidad }
export function armarImpresion({ pedido, ultimoCodigo, lote, prefijo, usuario, ahora }) {
  const { producto, letra, numero, cantidad } = pedido;
  if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > MAX_POR_VEZ) {
    throw new ErrorSticker('cantidad', 'La cantidad tiene que ser entre 1 y ' + MAX_POR_VEZ + '.');
  }
  if (!letrasListas(letra) || !Number.isInteger(numero) || numero < 1) throw new ErrorSticker('lote', 'El lote son dos letras (menos DS y PR) y un número.');
  const nombre = nombreLote(letra, numero);
  if (opcionesLote(lote)) {
    const ultimo = Number(lote.ultimo) || 0;
    const sigueIgual = lote.letra === letra && numero === (pedido.continua ? ultimo : ultimo + 1);
    if (!sigueIgual) {
      throw new ErrorSticker('lote-cambio', 'El lote de este producto cambió desde otro equipo (ahora va por ' +
        nombreLote(lote.letra, ultimo) + '). Revisalo y volvé a tocar el botón.');
    }
  }
  const desde = ultimoCodigo + 1;
  const codigos = Array.from({ length: cantidad }, (_, i) => formatoCodigo(prefijo, desde + i));
  const comun = { productoId: producto.id, productoCodigo: producto.codigo || '', nombre: pedido.nombre, lote: nombre };
  return {
    ultimoCodigo: ultimoCodigo + cantidad,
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
    antes: c ? { estado: c.estado, cargaId: c.cargaId || null } : null,
    ...(anomalia ? { anomalia } : {}), ...(c ? {} : { porConfirmar: true })
  };
}

// Solo se anula lo que está en planta: lo que salió en un camión o se vendió
// tiene que seguir en el control.
export function sePuedeAnular(c) {
  return c.estado === 'EN_PLANTA';
}
