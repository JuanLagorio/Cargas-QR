// ── Bolsas: se cobran por kilo y salen por paquete ─────────────────────────
// En las planillas y en Mobility la misma bolsa aparece como "11,65" (kilos) o "11650" (gramos,
// porque el casillero del programa actual no acepta comas). Acá todo se pasa a paquetes.

// Lo que pesa un paquete, más o menos: en diciembre de 2026 los grandes (138) pesaron de 9,7 a
// 12,5 kg y los chicos (183) de 4,4 a 5,05.
const KILOS_POR_PAQUETE = { 138: 11.5, 183: 4.7 };
const codigoDeId = (productoId) => String(productoId).replace(/^c/, '');

export const vaPorKilo = (codigo) => codigo in KILOS_POR_PAQUETE;
export const esBolsa = (productoId) => vaPorKilo(codigoDeId(productoId));
export const enKilos = (n) => (n >= 1000 ? n / 1000 : n);

const porPeso = (codigo, kilos) => Math.max(1, Math.round(kilos / KILOS_POR_PAQUETE[codigo]));

// Un peso → cuántos paquetes son: 11,65 kg de las grandes = 1. Los demás productos no se tocan.
// Un entero más chico que un paquete no es un peso: "2" son 2 paquetes.
export function unidadesDe(codigo, n) {
  if (!vaPorKilo(codigo) || !(n > 0)) return n;
  if (n < 1000 && Number.isInteger(n) && n < KILOS_POR_PAQUETE[codigo] * 0.7) return n;
  return porPeso(codigo, enKilos(n));
}

// Lo que se escribe en una planilla de este programa son paquetes, salvo que sea claramente un
// peso: con coma, o de 100 para arriba (gramos).
export function paquetes(productoId, n) {
  if (!esBolsa(productoId) || !(n > 0) || (Number.isInteger(n) && n < 100)) return n;
  return porPeso(codigoDeId(productoId), n >= 100 ? n / 1000 : n);
}

const CANTIDADES = ['pred', 'salida', 'recarga', 'vuelta', 'fact', 'plan', 'aMano', 'aManoRec', 'aManoV'];

// Una planilla recién leída, con las bolsas en paquetes. Las que vienen del programa actual, o
// importadas, tienen siempre el peso. Lo guardado no se cambia.
export function conPaquetes(j) {
  if (!j || !j.items) return j;
  const bolsas = Object.keys(j.items).filter((pid) => esBolsa(pid) && j.items[pid]);
  if (!bolsas.length) return j;
  const pesos = j.traida || j.origen === 'importado';
  const items = { ...j.items };
  bolsas.forEach((pid) => {
    items[pid] = { ...items[pid] };
    CANTIDADES.forEach((k) => {
      const n = items[pid][k];
      if (typeof n === 'number') items[pid][k] = pesos ? unidadesDe(codigoDeId(pid), n) : paquetes(pid, n);
    });
  });
  return { ...j, items };
}
