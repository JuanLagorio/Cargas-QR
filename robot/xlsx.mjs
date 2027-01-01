// Lee la primera hoja de un Excel (.xlsx) y devuelve sus filas como listas de textos.
// Alcanza para lo que exporta Mobility; no hace falta ninguna librería.
import zlib from 'node:zlib';

function abrirZip(b) {
  let fin = b.length - 22;
  while (fin >= 0 && b.readUInt32LE(fin) !== 0x06054b50) fin--;
  if (fin < 0) throw new Error('El archivo no es un Excel');
  const archivos = {};
  let p = b.readUInt32LE(fin + 16);
  for (let i = b.readUInt16LE(fin + 10); i > 0; i--) {
    const metodo = b.readUInt16LE(p + 10);
    const largo = b.readUInt32LE(p + 20);
    const [n, extra, nota] = [28, 30, 32].map((d) => b.readUInt16LE(p + d));
    const local = b.readUInt32LE(p + 42);
    const ini = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const datos = b.subarray(ini, ini + largo);
    archivos[b.toString('utf8', p + 46, p + 46 + n)] = () => (metodo === 8 ? zlib.inflateRawSync(datos) : datos).toString('utf8');
    p += 46 + n + extra + nota;
  }
  return archivos;
}

const SIGNOS = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const limpiar = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (todo, dec, hex, nombre) =>
  (dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : SIGNOS[nombre] ?? todo));
const textos = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => limpiar(m[1])).join('');
const columna = (ref) => [...ref].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;

export function leerXlsx(b) {
  const z = abrirZip(b);
  const comunes = z['xl/sharedStrings.xml'] ? [...z['xl/sharedStrings.xml']().matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textos(m[1])) : [];
  const hoja = Object.keys(z).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()[0];
  if (!hoja) throw new Error('El Excel no tiene ninguna hoja');
  return [...z[hoja]().matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((r) => {
    const fila = [];
    for (const [, attrs, adentro = ''] of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tipo = (attrs.match(/\bt="(\w+)"/) || [])[1];
      const v = (adentro.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      const ref = (attrs.match(/\br="([A-Z]+)/) || [])[1];
      fila[ref ? columna(ref) : fila.length] = tipo === 's' ? comunes[Number(v)] : tipo === 'inlineStr' ? textos(adentro) : limpiar(v || '');
    }
    return Array.from(fila, (x) => x ?? '');
  });
}
