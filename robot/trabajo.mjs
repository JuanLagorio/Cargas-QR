// Qué hace el robot con cada vuelta cerrada: busca las ventas de ese reparto y ese día en
// Mobility y las anota en la planilla.
import { COLECCION_CONFIG, COLECCION_JORNADAS, COLECCION_ROBOT } from '../js/firebase-config.js';
import { EN_CAMINO, vendedorDe, sumarMobility, facturadoEnPlanilla } from '../js/mobility.js';
import { configInicial } from '../js/catalogo.js';

export const VERSION = 1;
const INTENTOS = 3;
const COLGADO = 6 * 60000; // otro robot lo agarró y nunca terminó (se apagó la PC)
const ahora = () => new Date().toISOString();
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// bajar({ fecha, vendedor }) → filas del reporte
export class Robot {
  constructor({ base, bajar, log = () => {}, pausa = 20000 }) { Object.assign(this, { base, bajar, log, pausa }); this.visto = 0; }

  async avisarQueAnda() {
    if (Date.now() - this.visto < 2 * 60000) return;
    await this.base.cambiar(COLECCION_ROBOT, 'estado', { visto: ahora(), version: VERSION });
    this.visto = Date.now();
  }

  // Una pasada: atiende todo lo que esté pedido. Devuelve cuántas vueltas resolvió.
  async pasada() {
    await this.avisarQueAnda();
    const lista = (await this.base.buscar(COLECCION_JORNADAS, 'mobility.estado', EN_CAMINO))
      .filter((j) => j.mobility.estado === 'pedido' || Date.now() - new Date(j.mobility.empezo || 0).getTime() > COLGADO)
      .sort((a, b) => (String(a.mobility.pedido) < String(b.mobility.pedido) ? -1 : 1));
    for (const j of lista) await this.atender(j);
    return lista.length;
  }

  async atender(j) {
    const cfg = (await this.base.leer(COLECCION_CONFIG, 'general')) || configInicial();
    const reparto = (cfg.repartos || []).find((r) => r.id === j.repartoId);
    const vendedor = vendedorDe(reparto);
    // Si otro robot lo agarró recién, o lo sacaron, se deja.
    if (!(await this.base.cambiar(COLECCION_JORNADAS, j.id, { mobility: { estado: 'buscando', empezo: ahora(), vendedor } }, { version: j.version }))) return;
    this.log(j.fecha + ' ' + vendedor + ': buscando');
    let filas = null;
    let error = vendedor ? '' : 'Falta decir cómo se llama ese reparto en Mobility (Ajustes → Repartos)';
    for (let i = 1; !error && !filas; i++) {
      try {
        filas = await this.bajar({ fecha: j.fecha, vendedor });
      } catch (e) {
        this.log(j.fecha + ' ' + vendedor + ': intento ' + i + ', ' + e.message);
        if (i >= INTENTOS || e.final) error = e.message;
        else await dormir(this.pausa * i);
        await this.avisarQueAnda().catch(() => {});
      }
    }
    await this.anotar(j.id, j.mobility.pedido, (planilla) => {
      if (error) return { mobility: { estado: 'error', error, cuando: ahora() } };
      const r = sumarMobility(filas, { vendedor, productos: cfg.productos || [] });
      const m = { cuando: ahora(), documentos: r.documentos, otros: r.otros, porKilo: r.porKilo, tiposRaros: r.tiposRaros, error: null };
      if (!r.documentos) return { mobility: { ...m, estado: 'vacio' } };
      const items = facturadoEnPlanilla(planilla, r.unidades);
      return { ...(Object.keys(items).length ? { items } : {}), sinMobility: false, mobility: { ...m, estado: 'listo' } };
    });
    this.log(j.fecha + ' ' + vendedor + ': ' + (error ? 'no se pudo' : filas.length + ' filas'));
  }

  // Guarda el resultado, salvo que mientras tanto hayan borrado la planilla, pedido de nuevo
  // o cargado lo facturado a mano.
  async anotar(id, pedido, armar) {
    for (let i = 0; i < 8; i++) {
      const j = await this.base.leer(COLECCION_JORNADAS, id);
      if (!j || !j.mobility || j.mobility.estado !== 'buscando' || j.mobility.pedido !== pedido) return false;
      if (await this.base.cambiar(COLECCION_JORNADAS, id, armar(j), { version: j.version })) return true;
    }
    throw new Error('La planilla no deja de cambiar');
  }
}
