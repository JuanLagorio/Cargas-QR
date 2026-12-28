// ── Datos del programa actual (Cargas) ─────────────────────────────────────
// Este es el ÚNICO archivo que nombra las colecciones del programa actual, y
// SOLO LAS LEE (lo controla tests/aislamiento.test.js). Lo que se trae se guarda
// después en las colecciones propias (qr_), desde js/store.js.

import { completarConfig } from './store.js';
import { estado } from './calc.js';

const CONFIG_VIEJA = 'cargas_config';
const JORNADAS_VIEJAS = 'cargas_jornadas';

// Lee del servidor, no de la copia del equipo: así nunca trae datos a medias.
export async function leerProgramaActual(db) {
  const deServidor = { source: 'server' };
  const [cfg, jornadas] = await Promise.all([
    db.collection(CONFIG_VIEJA).doc('general').get(deServidor),
    db.collection(JORNADAS_VIEJAS).get(deServidor)
  ]);
  return {
    config: cfg.exists ? cfg.data() : null,
    jornadas: jornadas.docs.map((d) => ({ ...d.data(), id: d.id }))
  };
}

// Junta dos listas por id. Lo del programa actual manda; lo que solo está en
// este programa se conserva, al final.
function juntar(propios, viejos) {
  const mios = new Map(propios.map((x) => [x.id, x]));
  const suyos = new Set(viejos.map((x) => x.id));
  return [
    ...viejos.map((v) => ({ ...(mios.get(v.id) || {}), ...v })),
    ...propios.filter((x) => !suyos.has(x.id))
  ];
}

export function juntarConfig(propia, vieja) {
  const v = completarConfig(vieja);
  const primeraVez = !propia.traido;
  return {
    ...propia,
    productos: juntar(propia.productos, v.productos),
    repartos: juntar(propia.repartos, v.repartos),
    // La primera vez se copian los ajustes de allá; después se respetan los de acá.
    prediccion: primeraVez ? v.prediccion : propia.prediccion,
    facturacion: primeraVez ? v.facturacion : propia.facturacion
  };
}

// Una planilla de allá, lista para guardar acá.
function copiar(j) {
  const c = { ...j, traida: true };
  delete c.actualizado;    // la fecha de guardado y quién la pone store.js
  delete c.actualizadoPor;
  return c;
}

// Separa lo que se puede traer. Solo van las planillas CERRADAS: las abiertas
// todavía están cambiando en el programa actual y no sirven para predecir.
export function prepararTraida(viejo, idsPropios) {
  const cerradas = viejo.jornadas.filter((j) => j.fecha && j.repartoId && estado(j) === 'cerrada').map(copiar);
  const propios = new Set(idsPropios);
  return {
    nuevas: cerradas.filter((j) => !propios.has(j.id)),
    repetidas: cerradas.filter((j) => propios.has(j.id)),
    sinCerrar: viejo.jornadas.length - cerradas.length
  };
}
