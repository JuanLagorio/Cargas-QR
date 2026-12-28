// ── Códigos QR ─────────────────────────────────────────────────────────────
import { qrcode } from './qrcode.mjs';

// El QR de la hoja de carga lleva solo letras mayúsculas y números. El lector
// funciona como un teclado, y los signos (- _ :) salen cambiados si la tablet y
// el lector no tienen el mismo idioma de teclado.
//   "CARGA" + AAAAMMDD + id del reparto   →   CARGA20261229R1
const soloLetrasYNumeros = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export function codigoCarga(fecha, repartoId) {
  return 'CARGA' + soloLetrasYNumeros(fecha) + soloLetrasYNumeros(repartoId);
}

// Lo que leyó el lector (o se escribió a mano) → { fecha, repartoId }, o null si
// no es una hoja de carga de uno de estos repartos.
export function leerCodigoCarga(texto, repartos) {
  const m = soloLetrasYNumeros(texto).match(/^CARGA(\d{4})(\d{2})(\d{2})([A-Z0-9]+)$/);
  if (!m) return null;
  const [, a, mes, dia, rep] = m;
  const d = new Date(Number(a), Number(mes) - 1, Number(dia));
  if (d.getMonth() !== Number(mes) - 1 || d.getDate() !== Number(dia)) return null;
  const r = repartos.find((x) => soloLetrasYNumeros(x.id) === rep);
  return r ? { fecha: a + '-' + mes + '-' + dia, repartoId: r.id } : null;
}

// El QR como tramos negros horizontales: { n: cuadraditos por lado, tramos: [{ x, y, largo }] }.
// Corrección 'Q': se lee aunque se ensucie hasta un 25 %; 'H': hasta un 30 %.
export function tramosQR(texto, correccion = 'Q') {
  const qr = qrcode(0, correccion); // tamaño automático
  qr.addData(texto, 'Alphanumeric');
  qr.make();
  const n = qr.getModuleCount();
  const tramos = [];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!qr.isDark(y, x)) continue;
      let largo = 1;
      while (x + largo < n && qr.isDark(y, x + largo)) largo++;
      tramos.push({ x, y, largo });
      x += largo - 1;
    }
  }
  return { n, tramos };
}

// Dibujo del QR en SVG (se imprime nítido a cualquier tamaño), con el borde
// blanco de 4 cuadraditos que necesitan los lectores.
export function qrSVG(texto, clase = 'qr') {
  const { n, tramos } = tramosQR(texto);
  const borde = 4;
  const d = tramos.map((t) => 'M' + (t.x + borde) + ' ' + (t.y + borde) + 'h' + t.largo + 'v1h-' + t.largo + 'z').join('');
  const lado = n + borde * 2;
  return '<svg class="' + clase + '" viewBox="0 0 ' + lado + ' ' + lado + '" shape-rendering="crispEdges" role="img" aria-label="Código QR">' +
    '<rect width="' + lado + '" height="' + lado + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
}
