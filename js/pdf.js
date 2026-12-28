// ── PDF mínimo: rectángulos negros y texto en Helvetica negrita ────────────
// Alcanza para los stickers y evita sumar una librería. Las medidas van en
// milímetros, con el origen arriba a la izquierda.

const PT = 72 / 25.4; // puntos por milímetro

// Ancho de cada letra de Helvetica negrita, en milésimos del tamaño (norma Adobe).
const ANCHOS = {};
[[238, "'"], [278, ' ,./\\Iijl·'], [280, '|'], [333, '!()-:;[]`ft'], [389, '*r{}'], [400, '°'], [474, '"'], [500, 'z'],
  [556, '#$0123456789_aceksvxyJ'], [584, '+<=>^~×'], [611, '?FLTZbdghnopqu'], [667, 'EPSVXY'], [722, '&ABCDHKNRU'],
  [778, 'GOQw'], [833, 'M'], [834, '½'], [889, '%m'], [944, 'W'], [975, '@']
].forEach(([ancho, letras]) => { [...letras].forEach((l) => { ANCHOS[l] = ancho; }); });

const base = (l) => l.normalize('NFD')[0]; // á → a, Ñ → N

// Ancho del texto con tamaño 1 (hay que multiplicarlo por el tamaño de letra).
export function anchoTexto(t) {
  return [...String(t)].reduce((s, l) => s + (ANCHOS[l] ?? ANCHOS[base(l)] ?? 611), 0) / 1000;
}

const num = (v) => String(Math.round(v * 10000) / 10000);
// Solo las letras que tiene la fuente (alcanza para castellano, ½ y ×).
const latin = (t) => [...String(t)].map((l) => (l.charCodeAt(0) <= 0xFF ? l : l === '–' || l === '—' ? '-' : '?')).join('');
const cadena = (t) => '(' + latin(t).replace(/[\\()]/g, '\\$&') + ')';

// paginas: [{ rects: [{ x, y, w, h }], textos: [{ t, x, y, tam }] }]
//   textos: x = centro, y = renglón de apoyo, tam = tamaño de letra.
// Devuelve los bytes del PDF.
export function crearPDF(paginas, { ancho, alto, titulo = '' }) {
  const objetos = []; // objetos[i] es el objeto i + 1
  const agregar = (s) => { objetos.push(s); return objetos.length; };
  agregar(''); // 1: catálogo
  agregar(''); // 2: lista de páginas
  const fuente = agregar('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const info = agregar('<< /Title ' + cadena(titulo) + ' /Creator (Cargas QR) >>');
  const caja = '[0 0 ' + num(ancho * PT) + ' ' + num(alto * PT) + ']';
  const hijos = paginas.map((p) => {
    const rects = p.rects.map((r) =>
      [r.x * PT, (alto - r.y - r.h) * PT, r.w * PT, r.h * PT].map(num).join(' ') + ' re').join('\n');
    const textos = p.textos.map((t) => {
      const x = (t.x - anchoTexto(t.t) * t.tam / 2) * PT;
      return 'BT /F1 ' + num(t.tam * PT) + ' Tf ' + num(x) + ' ' + num((alto - t.y) * PT) + ' Td ' + cadena(t.t) + ' Tj ET';
    }).join('\n');
    const dibujo = '0 g\n' + (rects ? rects + '\nf\n' : '') + textos;
    const contenido = agregar('<< /Length ' + dibujo.length + ' >>\nstream\n' + dibujo + '\nendstream');
    return agregar('<< /Type /Page /Parent 2 0 R /MediaBox ' + caja + ' /Contents ' + contenido + ' 0 R' +
      ' /Resources << /Font << /F1 ' + fuente + ' 0 R >> >> >>');
  });
  // PrintScaling None: el visor propone "tamaño real" en vez de ajustar a la hoja.
  objetos[0] = '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>';
  objetos[1] = '<< /Type /Pages /Count ' + hijos.length + ' /Kids [' + hijos.map((h) => h + ' 0 R').join(' ') + '] >>';

  let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const posiciones = objetos.map((o, i) => {
    const aca = pdf.length;
    pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n';
    return aca;
  });
  const indice = pdf.length;
  pdf += 'xref\n0 ' + (objetos.length + 1) + '\n0000000000 65535 f \n' +
    posiciones.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer\n<< /Size ' + (objetos.length + 1) + ' /Root 1 0 R /Info ' + info + ' 0 R >>\nstartxref\n' + indice + '\n%%EOF\n';
  return Uint8Array.from(pdf, (l) => l.charCodeAt(0));
}
