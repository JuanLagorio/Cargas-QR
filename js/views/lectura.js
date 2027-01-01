// ── Piezas comunes de las pantallas donde se leen bidones (salida y vuelta) ─
// El cartel grande, la cámara, escribir un código a mano, el lector siempre atento y la
// pantalla que no se apaga. Qué hacer con cada lectura lo decide cada pantalla.
import { esc } from '../util.js';
import { cargaAbierta } from '../carga.js';
import { llevaSticker } from '../catalogo.js';
import { completarCodigo } from '../codigos.js';
import { escucharLector, sonar } from '../lector.js';
import { abrirCamara, errorCamara } from '../camara.js';
import { ico, toast, dialogo, pildora, miniatura } from '../ui.js';
import { plural } from '../util.js';

const dos = (n) => String(n).padStart(2, '0');
export const hora = (iso) => { const d = new Date(iso); return dos(d.getHours()) + ':' + dos(d.getMinutes()); };
export const diaMes = (iso) => { const d = new Date(iso); return dos(d.getDate()) + '/' + dos(d.getMonth() + 1); };
export const nombreDe = (p) => p.nombre + (p.medida ? ' ' + p.medida : '');

// "Reparto 2 (camión 3) del 29/12"
export function quien(app, cargaId) {
  const x = app.cache.get(cargaId);
  const camion = x && x.datos && x.datos.camion;
  return app.reparto(x ? x.repartoId : String(cargaId).slice(11)).nombre + (camion ? ' (camión ' + camion + ')' : '') +
    ' del ' + String(cargaId).slice(8, 10) + '/' + String(cargaId).slice(5, 7);
}

// La planilla de otra carga. La pudo abrir o cerrar otra tablet recién, así que se
// pregunta. undefined: no se pudo saber.
export async function planillaDe(app, cargaId) {
  const local = app.cache.get(cargaId);
  if (local && !cargaAbierta(local)) return local;
  const tarde = new Promise((ok) => setTimeout(() => ok(local), navigator.onLine ? 2500 : 600));
  const fresca = await Promise.race([app.store.getJornada(cargaId).catch(() => local), tarde]);
  if (fresca) app.cache.set(cargaId, fresca);
  return fresca;
}

export function marco(fecha) {
  return '<div class="vista salida">' +
    '<div class="encabezado"><div>' +
      '<a class="volver" href="#/hoy/' + fecha + '">' + ico('atras') + 'Repartos del día</a>' +
      '<h1 id="sa-titulo"></h1><p class="sub" id="sa-sub"></p></div></div>' +
    '<div id="sa-avisos"></div>' +
    // el cartel queda siempre a la vista: arriba en la tablet, al costado en la PC
    '<div class="sa-marco"><div class="sa-cuerpo"><div class="sa-fijo"><div class="sa-video" id="sa-video" hidden><video playsinline muted></video></div>' +
      '<div class="sa-ultimo" id="sa-ultimo" role="status" aria-live="assertive"></div>' +
      '<div class="sa-avance" id="sa-avance" role="progressbar" aria-valuemin="0" aria-valuemax="100" hidden><span></span></div>' +
      '<div class="sa-herr"><button type="button" class="btn btn-sec btn-chico" id="sa-camara">' + ico('camara') + '<span>Usar la cámara</span></button>' +
        '<button type="button" class="btn btn-sec btn-chico" id="sa-escribir">' + ico('editar') + '<span>Escribir código</span></button></div></div>' +
    '<div class="sa-detalle"><div id="sa-alertas"></div><div id="sa-lista"></div>' +
      '<details class="bloque sa-leidos" id="sa-leidos"><summary><h2 id="sa-leidos-t"></h2></summary><div id="sa-leidos-l"></div></details></div></div></div>' +
    '<div class="pie-fijo"><div class="pie-in pie-dos" id="sa-pie"></div></div></div>';
}

export const avisoSinCopia = (app) => (app.store.sinCopia
  ? '<div class="aviso aviso-mal">' + ico('alerta') + '<p><b>Este navegador no guarda sin señal.</b> Cerrá otras ventanas del programa y volvé a abrirlo antes de leer bidones.</p></div>' : '');

// Lo leído sin señal: lo que no sirve y lo que falta confirmar.
export function avisosConfirmar(movs) {
  const rechazados = movs.filter((m) => m.rechazado);
  const porConfirmar = movs.filter((m) => m.porConfirmar);
  return (rechazados.length ? '<div class="aviso aviso-mal">' + ico('alerta') + '<p><b>Leídos sin señal que no sirven:</b> ' + rechazados.map((m) => esc(m.codigo) + (m.rechazado === 'anulado' ? ' (anulado)' : ' (no existe)')).join(', ') +
      '. No se cuentan: ponerles sticker nuevo y leerlos.</p></div>' : '') +
    (porConfirmar.length ? '<div class="aviso aviso-sug">' + ico('sin-nube') + '<p><b>' + plural(porConfirmar.length, 'código a confirmar', 'códigos a confirmar') + '</b> (' + porConfirmar.map((m) => esc(m.codigo)).join(', ') +
      '). Se revisan solos cuando vuelva internet y ahí se suman.</p></div>' : '');
}

export function htmlAlertas(titulo, alertas) {
  return alertas.length ? '<details class="bloque sa-revisar"><summary><h2>' + ico('alerta') + titulo + ' (' + alertas.length + ')</h2></summary><ul class="sa-codigos">' + alertas.map((a) =>
    '<li><span><b>' + esc(a.codigo) + '</b> ' + esc(a.nombre || '') + ' · ' + esc(a.titulo) + '</span>' +
    (a.accion ? '<button type="button" class="btn btn-sec btn-chico" data-forzar="' + esc(a.codigo) + '">' + esc(a.accion) + '</button>' : '') + '</li>').join('') + '</ul></details>' : '';
}

export function pildoraEnvio(prueba, pendientes) {
  return prueba ? '' : pendientes ? pildora(plural(pendientes, 'pendiente de enviar', 'pendientes de enviar'), 'aviso', 'sin-nube') : pildora('Todo enviado', 'bien', 'nube');
}

export function filaMano(nombre, { faltan = 0, todos = '' } = {}) {
  const boton = (d, t, et) => '<button type="button" class="paso-btn' + (d > 1 ? ' paso-rapido' : '') + '" data-mano="' + d + '" aria-label="' + et + ' – ' + esc(nombre) + '">' + t + '</button>';
  return '<div class="sa-mano">' + boton(-1, ico('menos'), 'Uno menos a mano') + boton(1, ico('mas'), 'Uno más a mano') + boton(10, '+10', 'Diez más a mano') +
    (faltan > 0 ? '<button type="button" class="btn btn-sec btn-chico" data-todo>' + todos + '</button>' : '') + '</div>';
}

// La lista de productos. Todos se pueden leer con el QR o contar a mano, haya o no
// stickers impresos; aparte van solo los que en Ajustes no llevan sticker.
export function gruposLista(productos, leidos, fila) {
  const conQR = (p) => llevaSticker(p) || leidos(p) > 0;
  const grupo = (titulo, ps, qr) => (ps.length ? '<h2 class="sa-grupo">' + titulo + '</h2><div class="grupo">' + ps.map((p) => fila(p, qr)).join('') + '</div>' : '');
  return grupo('Leé el QR o contalos a mano', productos.filter(conQR), true) + grupo('No llevan sticker: contalos a mano', productos.filter((p) => !conQR(p)), false);
}

export async function elegirProducto(productos) {
  const r = await dialogo({
    titulo: 'Sumar a mano otro producto',
    html: '<label class="campo"><span>Producto</span><select id="sa-sel">' + productos.map((p) => '<option value="' + esc(p.id) + '">' + esc((p.codigo ? p.codigo + ' · ' : '') + nombreDe(p)) + '</option>').join('') + '</select></label>',
    botones: [{ texto: 'Cancelar', valor: null, clase: 'btn-sec' }, { texto: 'Sumar', valor: 'si', clase: 'btn-primario' }]
  });
  return r === 'si' ? document.getElementById('sa-sel').value : null;
}

// alLeer(texto) se llama con cada lectura, venga de donde venga.
export function crearLectura({ raiz, codigos, alLeer, sigueVigente }) {
  const $ = (s) => raiz.querySelector(s);
  let anterior = { texto: '', cuando: 0 };
  let camara = null;

  const L = {
    // Algunos lectores mandan dos veces lo mismo de un solo gatillazo
    repetida(texto) {
      const ahora = Date.now();
      const si = texto === anterior.texto && ahora - anterior.cuando < 700;
      anterior = { texto, cuando: ahora };
      return si;
    },
    olvidar() { anterior = { texto: '', cuando: 0 }; }, // si lo vuelven a leer enseguida, cuenta

    // u: { tono: ok | repetido | alerta | espera, titulo, nombre, codigo, producto, detalle, cuenta, accion }
    mostrar(u, suena = true) {
      if (suena) sonar(u.tono);
      const el = $('#sa-ultimo');
      el.className = 'sa-ultimo sa-' + u.tono;
      el.innerHTML = ico({ ok: 'ok', repetido: 'info', alerta: 'alerta', espera: 'buscar' }[u.tono]) + (u.producto ? miniatura(u.producto) : '') +
        '<div class="sa-texto"><b class="sa-tit">' + esc(u.titulo || u.nombre || '') + '</b>' +
          '<span>' + [u.titulo && u.nombre ? esc(u.nombre) : '', u.codigo ? '<b>' + esc(u.codigo) + '</b>' : '', u.detalle ? esc(u.detalle) : ''].filter(Boolean).join(' · ') + '</span></div>' +
        (u.cuenta ? '<b class="sa-cuenta">' + esc(u.cuenta) + '</b>' : '') +
        (u.accion ? '<button type="button" class="btn btn-sec" data-forzar="' + esc(u.codigo) + '">' + esc(u.accion) + '</button>' : '');
      // vuelve a destellar aunque el color sea el mismo que antes
      el.classList.remove('sa-destello'); void el.offsetWidth; el.classList.add('sa-destello');
    },

    esperando(titulo, detalle) {
      $('#sa-ultimo').className = 'sa-ultimo sa-espera';
      $('#sa-ultimo').innerHTML = ico('qr') + '<div class="sa-texto"><b class="sa-tit">' + titulo + '</b><span>' + detalle + '</span></div>';
    },

    // Cuánto va, de un vistazo. Con meta 0 no hay contra qué comparar.
    avance(n, meta, texto) {
      const el = $('#sa-avance');
      const k = meta > 0 ? Math.min(1, n / meta) : 0;
      el.hidden = !(meta > 0);
      el.classList.toggle('lleno', meta > 0 && n === meta);
      el.firstElementChild.style.transform = 'scaleX(' + k + ')';
      el.setAttribute('aria-valuenow', String(Math.round(k * 100)));
      el.setAttribute('aria-label', texto);
    },

    async escribir() {
      const espera = dialogo({
        titulo: 'Escribir un código',
        html: '<label class="campo"><span>El que está al costado del QR</span><input type="text" id="sa-codigo" autofocus autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="SH000123" /></label>',
        botones: [{ texto: 'Cancelar', valor: null, clase: 'btn-sec' }, { texto: 'Sumar', valor: 'si', clase: 'btn-primario' }]
      });
      const inp = document.getElementById('sa-codigo');
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); document.getElementById('dialogo').close('1'); } });
      if (await espera !== 'si') return;
      // Se pueden saltear los ceros, y las letras si hay un solo bidón con ese número.
      const v = inp.value.trim();
      if (!v) return;
      const iguales = /^\d{1,6}$/.test(v) ? codigos.conNumero(Number(v)) : null;
      if (iguales && iguales.length !== 1) {
        L.mostrar({ tono: 'alerta', titulo: 'Faltan las dos letras', detalle: iguales.length ? 'Con ese número hay ' + iguales.slice(0, 4).join(', ') + '.' : 'Escribí el código entero, como está en el sticker.' });
        return;
      }
      alLeer(iguales ? iguales[0] : completarCodigo(v) || v);
    },

    async cambiarCamara() {
      const caja = $('#sa-video');
      const b = $('#sa-camara');
      if (camara) { camara(); camara = null; caja.hidden = true; b.querySelector('span').textContent = 'Usar la cámara'; return; }
      b.disabled = true;
      caja.hidden = false;
      try {
        const apagar = await abrirCamara(caja.querySelector('video'), (x) => alLeer(x));
        if (!sigueVigente()) { apagar(); return; }
        camara = apagar;
        b.querySelector('span').textContent = 'Apagar la cámara';
      } catch (e) { console.warn(e); caja.hidden = true; toast(errorCamara(e), 'mal'); }
      b.disabled = false;
    }
  };

  // Enciende el lector y evita que la tablet apague la pantalla en el medio del conteo.
  // Se llama al final, con la pantalla ya armada. Devuelve cómo apagar todo.
  L.encender = () => {
    const apagarLector = escucharLector((x) => alLeer(x));
    let despierta = null;
    const mantener = async () => { try { if (navigator.wakeLock && document.visibilityState === 'visible') despierta = await navigator.wakeLock.request('screen'); } catch (e) { /* nada */ } };
    mantener();
    document.addEventListener('visibilitychange', mantener);
    return () => {
      apagarLector();
      if (camara) camara();
      document.removeEventListener('visibilitychange', mantener);
      if (despierta) despierta.release().catch(() => {});
    };
  };
  return L;
}
