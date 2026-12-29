// ── Dibujo del sticker redondo ─────────────────────────────────────────────
// Una sola cuenta de dónde va cada cosa, para la muestra en pantalla y el PDF.
//
//            Hipoclorito
//               10L
//      Código  ▓▓▓▓▓   Elab.
//        HI    ▓▓▓▓▓   28/12
//      000123  ▓▓▓▓▓   2026
//            Lote HI25
//
// El lote es lo que mira la gente: va grande. El código es distinto en cada bidón y lo
// lee el lector: va chico, por si un día hay que escribirlo.
import { tramosQR } from './qr.js';
import { crearPDF, anchoTexto } from './pdf.js';
import { esc } from './util.js';

const PUNTO = 25.4 / 203.2;  // la TSC TE200 imprime 203 puntos por pulgada: 8 por mm
const ALTO_LETRA = 0.72;     // alto de una mayúscula, sobre el tamaño de letra
const aPunto = (v) => Math.round(v / PUNTO) * PUNTO;

// Mayor tamaño (hasta `max`) con el que el texto entra en el círculo, apoyado en `y`.
function tamanoEnCirculo(t, y, max, centro, radio) {
  const medio = anchoTexto(t) / 2;
  for (let tam = max; tam > 0.5; tam -= 0.05) {
    const lejos = Math.max(Math.abs(y - ALTO_LETRA * tam - centro), Math.abs(y - centro));
    if (lejos < radio && medio * tam <= Math.sqrt(radio * radio - lejos * lejos)) return tam;
  }
  return 0.5;
}

// El nombre en uno o dos renglones: gana la forma que permite la letra más grande.
function acomodarNombre(nombre, k, centro, radio) {
  const palabras = String(nombre).trim().split(/\s+/);
  const y1 = 7.6 * k;
  let mejor = { tam: tamanoEnCirculo(palabras.join(' '), y1, 3.4 * k, centro, radio), renglones: [[palabras.join(' '), y1]] };
  for (let i = 1; i < palabras.length; i++) {
    const arriba = palabras.slice(0, i).join(' '), abajo = palabras.slice(i).join(' ');
    const yb = 8.1 * k;
    // el renglón de arriba depende del tamaño: se prueba de mayor a menor
    for (let tam = 3 * k; tam > mejor.tam; tam -= 0.05) {
      const ya = yb - tam * 1.05;
      if (tamanoEnCirculo(abajo, yb, tam, centro, radio) >= tam - 0.001 && tamanoEnCirculo(arriba, ya, tam, centro, radio) >= tam - 0.001) {
        mejor = { tam, renglones: [[arriba, ya], [abajo, yb]] };
        break;
      }
    }
  }
  return mejor.renglones.map(([t, y]) => ({ t, x: centro, y, tam: mejor.tam }));
}

// c: { codigo, nombre, lote, elaboracion 'AAAA-MM-DD' }   et: { diametro, dx, dy } en mm
export function disponerSticker(c, et) {
  const D = et.diametro;
  const k = D / 35;                 // todo está pensado para 35 mm y se escala
  const centro = D / 2;
  const radio = centro - 1.2 * k;   // aire hasta el borde: el papel nunca cae perfecto
  const qr = tramosQR(c.codigo, 'H');
  // Cada cuadradito ocupa una cantidad justa de puntos de la impresora: así salen
  // todos iguales y el lector no duda.
  const modulo = Math.max(2, Math.floor((13.2 * k / qr.n) / PUNTO + 1e-6)) * PUNTO;
  const lado = modulo * qr.n;
  const x0 = aPunto(centro - lado / 2), y0 = aPunto(centro - lado / 2);
  const rects = qr.tramos.map((t) => ({ x: x0 + t.x * modulo, y: y0 + t.y * modulo, w: t.largo * modulo, h: modulo }));

  // Costados: entre el borde blanco del QR (4 cuadraditos) y el borde del círculo
  const libre = lado / 2 + 4 * modulo;
  const orilla = Math.sqrt(radio * radio - Math.pow(4 * k, 2));
  const anchoLado = orilla - libre;
  const xLado = libre + anchoLado / 2;
  const entra = (t, max) => Math.min(max, anchoLado / anchoTexto(t));
  const [a, m, d] = String(c.elaboracion || '').split('-');
  const izq = centro - xLado, der = centro + xLado;
  const partes = c.codigo.match(/^[A-Z]{2}(?=\d)|.+$/g); // HI y 000123, en dos renglones
  const textos = [
    ...acomodarNombre(c.nombre, k, centro, radio),
    { t: 'Código', x: izq, y: centro - 2 * k, tam: entra('Código', 2 * k) },
    ...partes.map((t, i) => ({ t, x: izq, y: centro + (0.6 + 2.4 * i) * k, tam: entra(t, 2.4 * k) }))
  ];
  if (d) {
    textos.push(
      { t: 'Elab.', x: der, y: centro - 2 * k, tam: entra('Elab.', 2 * k) },
      { t: d + '/' + m, x: der, y: centro + 0.8 * k, tam: entra(d + '/' + m, 2.8 * k) },
      { t: a, x: der, y: centro + 3.4 * k, tam: entra(a, 2.8 * k) });
  }
  const yLote = 29.1 * k, lote = 'Lote ' + c.lote;
  textos.push({ t: lote, x: centro, y: yLote, tam: tamanoEnCirculo(lote, yLote, 4 * k, centro, radio) });

  const dx = Number(et.dx) || 0, dy = Number(et.dy) || 0;
  return {
    lado: D,
    radio,
    rects: rects.map((r) => ({ ...r, x: r.x + dx, y: r.y + dy })),
    textos: textos.map((t) => ({ ...t, x: t.x + dx, y: t.y + dy }))
  };
}

// Muestra en pantalla.
export function stickerSVG(c, et) {
  const s = disponerSticker(c, { ...et, dx: 0, dy: 0 });
  const f = (v) => Math.round(v * 1000) / 1000;
  return '<svg class="sticker" viewBox="0 0 ' + s.lado + ' ' + s.lado + '" role="img" aria-label="Muestra del sticker">' +
    '<circle cx="' + s.lado / 2 + '" cy="' + s.lado / 2 + '" r="' + s.lado / 2 + '" fill="#fff"/>' +
    '<path shape-rendering="crispEdges" fill="#000" d="' +
      s.rects.map((r) => 'M' + f(r.x) + ' ' + f(r.y) + 'h' + f(r.w) + 'v' + f(r.h) + 'h-' + f(r.w) + 'z').join('') + '"/>' +
    s.textos.map((t) => '<text x="' + f(t.x) + '" y="' + f(t.y) + '" font-size="' + f(t.tam) + '" text-anchor="middle" fill="#000" ' +
      'font-family="Helvetica, Arial, sans-serif" font-weight="700" textLength="' + f(anchoTexto(t.t) * t.tam) + '">' + esc(t.t) + '</text>').join('') +
    '</svg>';
}

// Un sticker por página, del tamaño exacto.
export function pdfStickers(codigos, et, titulo) {
  return crearPDF(codigos.map((c) => disponerSticker(c, et)), { ancho: et.diametro, alto: et.diametro, titulo });
}

// Varios stickers por hoja A4, para probar con una impresora común.
export function pdfHojaComun(codigos, et, titulo) {
  const ancho = 210, alto = 297, celda = et.diametro + 3;
  const cols = Math.floor((ancho - 16) / celda), filas = Math.floor((alto - 16) / celda);
  const paginas = [];
  codigos.forEach((c, i) => {
    const n = i % (cols * filas);
    if (n === 0) paginas.push({ rects: [], textos: [] });
    const x = (ancho - cols * celda) / 2 + (n % cols) * celda + 1.5, y = (alto - filas * celda) / 2 + Math.floor(n / cols) * celda + 1.5;
    const s = disponerSticker(c, { ...et, dx: 0, dy: 0 });
    const p = paginas[paginas.length - 1];
    s.rects.forEach((r) => p.rects.push({ ...r, x: r.x + x, y: r.y + y }));
    s.textos.forEach((t) => p.textos.push({ ...t, x: t.x + x, y: t.y + y }));
    anillo(et.diametro / 2, 90, 0.18).forEach((r) => p.rects.push({ ...r, x: r.x + x + et.diametro / 2, y: r.y + y + et.diametro / 2 }));
  });
  return crearPDF(paginas, { ancho, alto, titulo });
}

// Un círculo de puntitos, para cortar o para ver si está centrado.
function anillo(radio, n, lado) {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI;
    return { x: radio * Math.cos(a) - lado / 2, y: radio * Math.sin(a) - lado / 2, w: lado, h: lado };
  });
}

// Para calibrar la impresora sin gastar códigos: el QR no dice un código válido.
export const STICKER_PRUEBA = { codigo: 'PRUEBA', nombre: 'Prueba de medida', lote: 'XX1', elaboracion: '' };

// Con una línea finita a 1 mm del borde: si se ve entera, está bien centrado.
export function pdfPrueba(et) {
  const s = disponerSticker(STICKER_PRUEBA, et);
  const cx = et.diametro / 2 + (Number(et.dx) || 0), cy = et.diametro / 2 + (Number(et.dy) || 0);
  anillo(et.diametro / 2 - 1, 180, PUNTO * 2).forEach((r) => s.rects.push({ ...r, x: r.x + cx, y: r.y + cy }));
  return crearPDF([s], { ancho: et.diametro, alto: et.diametro, titulo: 'Sticker de prueba' });
}
