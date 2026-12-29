// ── Stickers: imprimir, ver los impresos, lotes y medida ───────────────────
import { hoyISO, esc, normalizar, plural, fechaCorta, capitalizar, aISO } from '../util.js';
import { ico, toast, confirmar, miniatura, nombreProducto, pildora } from '../ui.js';
import { ordenarProductos, llevaSticker } from '../catalogo.js';
import { ESTADOS_CODIGO, MAX_POR_VEZ, PRIMERO_PRUEBA, opcionesLote, limpiarLetra, letrasReservadas, letrasListas, nombreLote, leerCodigo, sePuedeAnular, formatoCodigo } from '../codigos.js';
import { stickerSVG, pdfStickers, pdfHojaComun, pdfPrueba, STICKER_PRUEBA } from '../sticker.js';

const PESTANAS = [['imprimir', 'Imprimir', '#/stickers'], ['impresos', 'Impresos', '#/stickers/impresos'],
  ['lotes', 'Lotes', '#/stickers/lotes'], ['medida', 'Medida', '#/stickers/medida']];

const fechaPapel = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
const cuandoTexto = (iso) => {
  const d = new Date(iso);
  return capitalizar(fechaCorta(aISO(d))) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
};
const idImpresion = () => 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function mensajeError(e) {
  const c = String((e && e.code) || '');
  if (['cantidad', 'lote', 'lote-cambio', 'contador'].includes(c)) return e.message;
  if (c.includes('permission')) return 'Firebase no da permiso. Revisá que estén publicadas las reglas de las colecciones qr_.';
  if (!navigator.onLine || c.includes('unavailable')) return 'Para esto hace falta internet. Cuando vuelva la señal, tocá de nuevo.';
  return 'No se pudo. Probá de nuevo.';
}

export async function render({ app, main, params, sigueVigente }) {
  const pestana = params.pestana || 'imprimir';
  const datos = app.store.stickers;
  const prueba = app.store.modo === 'prueba';
  let alSalir = null;
  const urls = []; // PDF abiertos: se sueltan al salir de la pantalla
  main.innerHTML = '<div class="vacio sutil">Cargando…</div>';

  let lotes = {};
  let impresiones = [];
  try {
    lotes = await datos.getLotes();
    if (pestana === 'impresos') impresiones = await datos.getImpresiones();
  } catch (e) {
    console.error(e);
    if (sigueVigente()) main.innerHTML = '<div class="vacio">' + ico('alerta') + '<p>' + esc(mensajeError(e)) + '</p></div>';
    return null;
  }
  if (!sigueVigente()) return null;

  const productos = ordenarProductos(app.productosActivos().filter(llevaSticker));
  const nombreCompleto = (p) => p.nombre + (p.medida ? ' ' + p.medida : '');
  const nombreSticker = (p) => ((lotes[p.id] || {}).corto || '').trim() || nombreCompleto(p);

  // Dos PDF: el de la impresora de stickers y uno en hoja A4, para probar sin ella.
  function linkPDF(codigos, titulo, texto) {
    const enlace = (hacer, t, clase) => {
      const url = URL.createObjectURL(new Blob([hacer(codigos, app.config.etiqueta, titulo)], { type: 'application/pdf' }));
      urls.push(url);
      return '<a class="btn ' + clase + '" href="' + url + '" target="_blank" rel="noopener">' + ico('imprimir') + esc(t) + '</a>';
    };
    return '<div class="form-linea">' + enlace(pdfStickers, texto, 'btn-primario') + enlace(pdfHojaComun, 'En hoja común (A4)', 'btn-sec') + '</div>';
  }
  const comoImprimir = () => '<p class="sutil">Al imprimir elegí la impresora de stickers, papel de ' + app.config.etiqueta.diametro + ' × ' + app.config.etiqueta.diametro +
    ' mm, <b>escala 100 %</b> y sin márgenes.</p>';

  main.innerHTML = '<div class="vista stickers">' +
    '<div class="encabezado"><div><p class="antetitulo">Stickers</p><h1>' +
      { imprimir: 'Imprimir stickers', impresos: 'Stickers impresos', lotes: 'Lotes por producto', medida: 'Medida del sticker' }[pestana] + '</h1></div>' +
      '<nav class="segmentado" aria-label="Stickers">' + PESTANAS.map(([id, t, href]) =>
        '<a class="' + (id === pestana ? 'activo' : '') + '"' + (id === pestana ? ' aria-current="page"' : '') + ' href="' + href + '">' + t + '</a>').join('') + '</nav></div>' +
    '<div id="cuerpo"></div></div>';
  const cuerpo = main.querySelector('#cuerpo');
  const $ = (s) => cuerpo.querySelector(s);

  ({ imprimir: vistaImprimir, impresos: vistaImpresos, lotes: vistaLotes, medida: vistaMedida })[pestana]();

  // ── Imprimir ───────────────────────────────────────────────────────────
  function vistaImprimir() {
    let f = null;      // lo elegido para el producto
    let hecho = null;  // lo que se acaba de crear
    let creando = false;

    const elegir = (p) => {
      const op = opcionesLote(lotes[p.id]);
      f = { p, op, continua: false, letra: '', numero: '1', elaboracion: hoyISO(), cantidad: 1, id: idImpresion() };
    };
    const lote = () => {
      if (f.op) return f.continua ? f.op.seguir : f.op.nuevo;
      const numero = Number(f.numero);
      return letrasListas(f.letra) && Number.isInteger(numero) && numero > 0 ? { letra: f.letra, numero, nombre: nombreLote(f.letra, numero) } : null;
    };

    function htmlLista(filtro = '') {
      const q = normalizar(filtro);
      const lista = productos.filter((p) => !q || normalizar((p.codigo || '') + nombreCompleto(p)).includes(q));
      return lista.length
        ? lista.map((p) => '<button type="button" class="opcion-prod" data-producto="' + esc(p.id) + '">' + miniatura(p) + '<span>' + nombreProducto(p) + '</span></button>').join('')
        : '<p class="sutil">No hay productos con ese nombre.</p>';
    }

    function htmlLote() {
      if (f.op) {
        const opcion = (valor, titulo, sub) => '<label class="hoja-opcion"><input type="radio" name="lote" value="' + valor + '"' + (f.continua === (valor === 'seguir') ? ' checked' : '') + '>' +
          '<span><b>' + titulo + '</b><span class="sutil">' + sub + '</span></span></label>';
        return '<div class="hojas-repartos">' +
          opcion('nuevo', 'Lote nuevo: ' + esc(f.op.nuevo.nombre), 'Es una tanda nueva') +
          (f.op.seguir ? opcion('seguir', 'Seguir con ' + esc(f.op.seguir.nombre), 'Más stickers de la última tanda' + (f.op.seguir.elaboracion ? ' (' + fechaPapel(f.op.seguir.elaboracion) + ')' : '')) : '') + '</div>';
      }
      return '<div class="aviso">' + ico('info') + '<p>Es la primera vez con este producto: elegí sus <b>dos letras</b>. Van en el lote y en el código de cada bidón. El número de lote arranca en 1 y después sube solo. Si ya venías numerando, poné el que toca.</p></div>' +
        '<div class="form-linea"><label class="campo"><span>Dos letras</span><input type="text" id="st-letra" class="corto" maxlength="2" autocomplete="off" autocapitalize="characters" value="' + esc(f.letra) + '" /></label>' +
        '<label class="campo"><span>Número</span><input type="text" id="st-numero" class="corto" inputmode="numeric" maxlength="5" autocomplete="off" value="' + esc(f.numero) + '" /></label></div><p class="sutil" id="st-aviso-letra" role="status"></p>';
    }
    function avisoLetras() {
      if (letrasReservadas(f.letra)) return 'DS y PR no se pueden usar: elegí otras.';
      const otros = letrasListas(f.letra) ? productos.filter((p) => p.id !== f.p.id && (lotes[p.id] || {}).letra === f.letra) : [];
      return otros.length ? f.letra + ' ya la usa ' + otros.map(nombreCompleto).join(', ') + '. Se puede, pero va a haber dos lotes con el mismo nombre.' : '';
    }

    // La muestra y el botón: se actualizan solos, sin redibujar lo que se está escribiendo.
    function refrescar() {
      const l = lote();
      $('#st-muestra').innerHTML = stickerSVG({
        codigo: formatoCodigo(l ? l.letra : 'XX', 0), nombre: nombreSticker(f.p), lote: l ? l.nombre : '—', elaboracion: f.elaboracion
      }, app.config.etiqueta);
      if ($('#st-aviso-letra')) $('#st-aviso-letra').textContent = avisoLetras();
      const b = $('#st-crear');
      const ok = l && f.elaboracion && f.cantidad >= 1 && f.cantidad <= MAX_POR_VEZ;
      b.disabled = creando || !ok;
      b.innerHTML = creando ? 'Creando…' : ico('qr') + (ok ? 'Crear ' + plural(f.cantidad, 'sticker', 'stickers') + ' · lote ' + esc(l.nombre) : 'Crear stickers');
      $('#st-aviso-cant').textContent = f.cantidad > MAX_POR_VEZ ? 'Hasta ' + MAX_POR_VEZ + ' por vez. Para más, después seguí con el mismo lote.' : '';
    }

    function pintar() {
      if (hecho) {
        cuerpo.innerHTML = '<section class="bloque st-hecho">' +
          '<h2>' + ico('ok') + plural(hecho.cantidad, 'sticker listo', 'stickers listos') + '</h2>' +
          '<p><b>' + esc(hecho.nombre) + '</b> · lote <b>' + esc(hecho.lote) + '</b><br>' + (hecho.cantidad > 1 ? 'Códigos ' : 'Código ') + esc(hecho.desde) + (hecho.cantidad > 1 ? ' a ' + esc(hecho.hasta) : '') + '</p>' +
          '<div class="form-linea">' + linkPDF(hecho.codigos, 'Stickers ' + hecho.nombre + ' ' + hecho.lote, 'Abrir el PDF para imprimir') +
          '<button type="button" class="btn btn-sec" data-accion="otro">Hacer otros</button></div>' + comoImprimir() +
          '<p class="sutil">Si se cierra el PDF o sale mal, está en <a class="enlace" href="#/stickers/impresos">Impresos</a>: se imprime de nuevo con los mismos códigos.</p></section>';
        return;
      }
      if (!f) {
        cuerpo.innerHTML = (prueba ? '<div class="aviso">' + ico('info') + '<p>Modo prueba: los números de los códigos arrancan en <b>' + PRIMERO_PRUEBA + '</b>, así nunca se confunden con los de verdad.</p></div>' : '') +
          '<section class="bloque"><h2>¿Qué producto?</h2><div class="buscador">' + ico('buscar') +
          '<input type="search" id="st-buscar" placeholder="Nombre o código" aria-label="Buscar producto" autocomplete="off" /></div>' +
          '<div class="opciones-prod" id="st-lista">' + htmlLista() + '</div></section>';
        return;
      }
      cuerpo.innerHTML = '<section class="bloque st-form"><div class="st-campos">' +
          '<div class="st-elegido">' + miniatura(f.p) + '<span class="fila-nombre">' + nombreProducto(f.p) + '</span><button type="button" class="btn btn-sec btn-chico" data-accion="cambiar">Cambiar</button></div>' +
          '<h2>Lote</h2><div id="st-lote">' + htmlLote() + '</div>' +
          '<div class="form-linea">' +
            '<label class="campo"><span>Fecha de elaboración</span><input type="date" id="st-elab" value="' + f.elaboracion + '" /></label>' +
            '<div class="campo"><span id="st-cant-et">Cantidad</span><div class="stepper">' +
              '<button type="button" class="paso-btn" data-mas="-1" aria-label="Uno menos">' + ico('menos') + '</button>' +
              '<input type="text" inputmode="numeric" id="st-cant" maxlength="3" aria-labelledby="st-cant-et" value="' + f.cantidad + '" />' +
              '<button type="button" class="paso-btn" data-mas="1" aria-label="Uno más">' + ico('mas') + '</button>' +
              '<button type="button" class="paso-btn paso-rapido" data-mas="10" aria-label="Diez más">+10</button></div></div>' +
          '</div><p class="st-error" id="st-aviso-cant" role="alert"></p>' +
          '<button type="button" class="btn btn-primario btn-ancho" id="st-crear"></button>' +
        '</div><figure class="st-muestra"><div id="st-muestra"></div><figcaption class="sutil">Muestra. El código lo pone el programa y es distinto en cada sticker.</figcaption></figure></section>';
      refrescar();
    }
    pintar();

    cuerpo.addEventListener('input', (e) => {
      const t = e.target;
      if (t.id === 'st-buscar') { $('#st-lista').innerHTML = htmlLista(t.value); return; }
      if (!f || creando) return;
      if (t.id === 'st-letra') { f.letra = limpiarLetra(t.value); if (t.value !== f.letra) t.value = f.letra; }
      else if (t.id === 'st-numero') { f.numero = t.value.replace(/\D/g, ''); if (t.value !== f.numero) t.value = f.numero; }
      else if (t.id === 'st-elab') f.elaboracion = t.value;
      else if (t.id === 'st-cant') { const v = t.value.replace(/\D/g, ''); if (t.value !== v) t.value = v; f.cantidad = Number(v) || 0; }
      else if (t.name === 'lote') {
        f.continua = t.value === 'seguir';
        f.elaboracion = (f.continua && f.op.seguir.elaboracion) || hoyISO();
        $('#st-elab').value = f.elaboracion;
      } else return;
      refrescar();
    });

    cuerpo.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b || creando) return;
      if (b.dataset.producto) { elegir(productos.find((p) => p.id === b.dataset.producto)); pintar(); window.scrollTo({ top: 0 }); return; }
      if (b.dataset.accion) { f = null; hecho = null; pintar(); return; }
      if (b.dataset.mas) {
        f.cantidad = Math.min(MAX_POR_VEZ, Math.max(1, f.cantidad === 1 && b.dataset.mas === '10' ? 10 : f.cantidad + Number(b.dataset.mas)));
        $('#st-cant').value = f.cantidad;
        refrescar();
        return;
      }
      if (b.id !== 'st-crear') return;
      const l = lote();
      creando = true;
      refrescar();
      try {
        const imp = await datos.crear({
          id: f.id, producto: { id: f.p.id, codigo: f.p.codigo || '' }, nombre: nombreSticker(f.p),
          letra: l.letra, numero: l.numero, continua: !!f.op && f.continua, elaboracion: f.elaboracion, cantidad: f.cantidad
        });
        const n0 = Number(imp.desde.slice(2));
        const codigos = Array.from({ length: imp.cantidad }, (_, i) => ({ ...imp, codigo: formatoCodigo(imp.desde.slice(0, 2), n0 + i) }));
        lotes[f.p.id] = { ...(lotes[f.p.id] || {}), letra: l.letra, ultimo: l.numero, elaboracion: f.elaboracion };
        if (!sigueVigente()) return;
        hecho = { ...imp, codigos };
        creando = false;
        pintar();
      } catch (err) {
        console.error(err);
        creando = false;
        if (!sigueVigente()) return;
        toast(mensajeError(err), 'mal');
        if (err.code === 'lote-cambio') {
          lotes = await datos.getLotes().catch(() => lotes);
          f.op = opcionesLote(lotes[f.p.id]);
          f.continua = false;
          pintar();
        } else refrescar();
      }
    });
  }

  // ── Impresos: volver a imprimir y anular ───────────────────────────────
  function vistaImpresos() {
    let lista = null;   // códigos en pantalla
    let titulo = '';
    let recargar = null; // cómo volver a pedir los mismos

    cuerpo.innerHTML =
      '<section class="bloque"><h2>Buscar un código o un lote</h2><form class="form-linea" id="im-form">' +
        '<div class="buscador">' + ico('buscar') + '<input type="search" id="im-texto" placeholder="SH000040 o SH12" aria-label="Código o lote" autocomplete="off" autocapitalize="characters" /></div>' +
        '<button class="btn btn-sec">Buscar</button></form></section>' +
      '<div id="im-codigos"></div>' +
      '<section class="bloque"><h2>Últimas impresiones</h2>' + (impresiones.length
        ? '<div class="tabla-scroll"><table class="tabla"><thead><tr><th scope="col">Cuándo</th><th scope="col">Producto</th><th scope="col">Lote</th><th scope="col">Códigos</th><th scope="col" class="num">Cantidad</th><th scope="col"><span class="sr">Ver</span></th></tr></thead><tbody>' +
          impresiones.map((i) => '<tr><td>' + esc(cuandoTexto(i.cuando)) + '</td><td>' + esc(i.nombre) + '</td><td><b>' + esc(i.lote) + '</b></td>' +
            '<td>' + esc(i.desde) + (i.cantidad > 1 ? ' a ' + esc(i.hasta) : '') + '</td><td class="num">' + i.cantidad + '</td>' +
            '<td><button type="button" class="btn btn-sec btn-chico" data-ver="' + esc(i.id) + '">Ver</button></td></tr>').join('') + '</tbody></table></div>'
        : '<p class="sutil">Todavía no se imprimió ninguno.</p>') + '</section>';

    const elegidos = () => [...cuerpo.querySelectorAll('[data-codigo]:checked')].map((x) => lista.find((c) => c.codigo === x.dataset.codigo));

    function pintarBotones() {
      const e = elegidos();
      const imprimibles = e.filter((c) => c.estado !== 'ANULADO').length;
      const anulables = e.filter(sePuedeAnular).length;
      $('#im-reimprimir').disabled = !imprimibles;
      $('#im-reimprimir').innerHTML = ico('imprimir') + 'Imprimir de nuevo' + (imprimibles ? ' (' + imprimibles + ')' : '');
      $('#im-anular').disabled = !anulables;
      $('#im-anular').innerHTML = ico('borrar') + 'Anular' + (anulables ? ' (' + anulables + ')' : '');
      $('#im-todos').checked = lista.length > 0 && e.length === lista.length;
      $('#im-pdf').innerHTML = '';
    }

    function pintarCodigos() {
      const cont = $('#im-codigos');
      if (!lista) { cont.innerHTML = ''; return; }
      cont.innerHTML = '<section class="bloque"><h2>' + esc(titulo) + '</h2>' + (lista.length
        ? '<div class="form-linea"><label class="interruptor"><input type="checkbox" id="im-todos"><span>Elegir todos</span></label>' +
            '<button type="button" class="btn btn-sec btn-chico" id="im-reimprimir"></button><button type="button" class="btn btn-sec btn-chico btn-borrar" id="im-anular"></button></div>' +
          '<div id="im-pdf"></div>' +
          '<div class="lista-codigos">' + lista.map((c) => {
            const e = ESTADOS_CODIGO[c.estado];
            return '<label class="hoja-opcion"><input type="checkbox" data-codigo="' + esc(c.codigo) + '"><span><b>' + esc(c.codigo) + '</b>' +
              '<span class="sutil">' + esc(c.nombre) + ' · ' + esc(c.lote) + ' · ' + fechaPapel(c.elaboracion) + '</span></span>' + pildora(e.label, e.tono, e.icono) + '</label>';
          }).join('') + '</div>'
        : '<p class="sutil">No hay ningún sticker con ese código o lote.</p>') + '</section>';
      if (lista.length) pintarBotones();
    }

    async function mostrar(pedir, t) {
      try {
        const l = await pedir();
        if (!sigueVigente()) return;
        recargar = pedir; titulo = t; lista = l;
        pintarCodigos();
        $('#im-codigos').scrollIntoView({ block: 'start', behavior: 'smooth' });
      } catch (err) { console.error(err); toast(mensajeError(err), 'mal'); }
    }

    $('#im-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const texto = $('#im-texto').value;
      const codigo = leerCodigo(texto);
      const lote = texto.toUpperCase().replace(/[^A-ZÑ0-9]/g, '');
      if (!lote) return;
      if (codigo) mostrar(() => datos.getCodigos({ codigo }), 'Código ' + codigo);
      else mostrar(() => datos.getCodigos({ lote }), 'Lote ' + lote);
    });

    cuerpo.addEventListener('change', (e) => {
      if (e.target.id === 'im-todos') cuerpo.querySelectorAll('[data-codigo]').forEach((x) => { x.checked = e.target.checked; });
      if (e.target.id === 'im-todos' || e.target.dataset.codigo) pintarBotones();
    });

    cuerpo.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.ver) {
        const i = impresiones.find((x) => x.id === b.dataset.ver);
        mostrar(() => datos.getCodigos({ impresionId: i.id }), i.nombre + ' · lote ' + i.lote);
      } else if (b.id === 'im-reimprimir') {
        const cs = elegidos().filter((c) => c.estado !== 'ANULADO');
        $('#im-pdf').innerHTML = '<div class="aviso"><div><p>Son los mismos códigos: tirá los stickers que salieron mal, para que no haya dos bidones con el mismo número.</p>' +
          linkPDF(cs, 'Stickers de nuevo', 'Abrir el PDF (' + cs.length + ')') + comoImprimir() + '</div></div>';
        datos.anotarReimpresion(cs).catch((err) => { console.error(err); toast('El PDF está listo, pero no se pudo anotar en el historial.', 'mal'); });
      } else if (b.id === 'im-anular') {
        const cs = elegidos().filter(sePuedeAnular).map((c) => c.codigo);
        const ok = await confirmar('Anular ' + plural(cs.length, 'sticker', 'stickers'),
          'Es para stickers que salieron mal o sobraron. No se cuentan más y si alguien los lee, avisa. <b>No se puede deshacer.</b>', 'Anular');
        if (!ok) return;
        b.disabled = true;
        try {
          const hechos = await datos.anular(cs);
          toast(hechos.length === cs.length ? plural(hechos.length, 'sticker anulado', 'stickers anulados')
            : 'Se anularon ' + hechos.length + ' de ' + cs.length + ': los otros ya no estaban en planta.', hechos.length === cs.length ? 'bien' : 'mal');
          lista = await recargar();
          if (sigueVigente()) pintarCodigos();
        } catch (err) { console.error(err); toast(mensajeError(err), 'mal'); b.disabled = false; }
      }
    });
  }

  // ── Lotes: letras y último número de cada producto ──────────────────────
  function vistaLotes() {
    let cambios = {};
    const valor = (p, k) => (cambios[p.id] && k in cambios[p.id] ? cambios[p.id][k] : (lotes[p.id] || {})[k] ?? '');

    function htmlProximo(p) {
      const op = opcionesLote({ letra: valor(p, 'letra'), ultimo: valor(p, 'ultimo') });
      return op ? '<b>' + esc(op.nuevo.nombre) + '</b>' : '<span class="sutil">' + (letrasReservadas(valor(p, 'letra')) ? 'DS y PR no se pueden' : 'faltan las dos letras') + '</span>';
    }
    function htmlRepetidas() {
      const porLetra = {};
      productos.forEach((p) => { const l = valor(p, 'letra'); if (l) (porLetra[l] = porLetra[l] || []).push(nombreCompleto(p)); });
      const rep = Object.entries(porLetra).filter(([, ps]) => ps.length > 1);
      return rep.length ? '<div class="aviso">' + ico('info') + '<p>Comparten letras: ' + rep.map(([l, ps]) => '<b>' + esc(l) + '</b> (' + ps.map(esc).join(', ') + ')').join('; ') +
        '. Cada producto lleva su propio número, así que puede haber dos lotes con el mismo nombre.</p></div>' : '';
    }

    cuerpo.innerHTML = '<p class="sutil">No hace falta llenar esto: las dos letras se eligen la primera vez que imprimís cada producto (van en el lote y en el código) y el número de lote sube solo. Acá se pueden ver y corregir. ' +
        'El nombre del sticker se puede acortar para que salga más grande.</p>' +
      '<div class="buscador st-filtro">' + ico('buscar') + '<input type="search" id="lo-buscar" placeholder="Nombre o código" aria-label="Buscar producto" autocomplete="off" /></div>' +
      '<div id="lo-repetidas">' + htmlRepetidas() + '</div>' +
      '<div class="tabla-scroll"><table class="tabla tabla-ajustes tabla-lotes"><thead><tr><th scope="col">Producto</th><th scope="col">Letras</th><th scope="col">Último número</th><th scope="col">Próximo lote</th><th scope="col">Nombre en el sticker</th></tr></thead><tbody>' +
      productos.map((p) => '<tr data-id="' + esc(p.id) + '" data-buscar="' + esc(normalizar((p.codigo || '') + nombreCompleto(p))) + '"><th scope="row">' + nombreProducto(p) + '</th>' +
        '<td><input type="text" class="corto" data-campo="letra" maxlength="2" autocomplete="off" autocapitalize="characters" aria-label="Letras" value="' + esc(valor(p, 'letra')) + '" /></td>' +
        '<td><input type="text" class="corto" data-campo="ultimo" maxlength="5" inputmode="numeric" autocomplete="off" aria-label="Último número" value="' + esc(valor(p, 'ultimo')) + '" /></td>' +
        '<td data-proximo>' + htmlProximo(p) + '</td>' +
        '<td><input type="text" data-campo="corto" maxlength="40" autocomplete="off" aria-label="Nombre en el sticker" placeholder="' + esc(nombreCompleto(p)) + '" value="' + esc(valor(p, 'corto')) + '" /></td></tr>').join('') +
      '</tbody></table></div>' +
      '<div class="pie-fijo" id="lo-pie" hidden><div class="pie-in"><div class="pie-texto">Hay cambios sin guardar</div>' +
        '<button type="button" class="btn btn-primario" id="lo-guardar">' + ico('ok') + 'Guardar cambios</button></div></div>';

    cuerpo.addEventListener('input', (e) => {
      const t = e.target;
      if (t.id === 'lo-buscar') {
        const q = normalizar(t.value);
        cuerpo.querySelectorAll('tr[data-id]').forEach((tr) => { tr.hidden = !!q && !tr.dataset.buscar.includes(q); });
        return;
      }
      const tr = t.closest('tr[data-id]');
      if (!tr) return;
      let v = t.value;
      if (t.dataset.campo === 'letra') v = limpiarLetra(v);
      if (t.dataset.campo === 'ultimo') v = v.replace(/\D/g, '');
      if (v !== t.value) t.value = v;
      (cambios[tr.dataset.id] = cambios[tr.dataset.id] || {})[t.dataset.campo] = t.dataset.campo === 'ultimo' ? Number(v) || 0 : v;
      tr.querySelector('[data-proximo]').innerHTML = htmlProximo(productos.find((p) => p.id === tr.dataset.id));
      $('#lo-repetidas').innerHTML = htmlRepetidas();
      $('#lo-pie').hidden = false;
    });
    $('#lo-guardar').addEventListener('click', async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      const guardando = cambios;
      try {
        await datos.guardarLotes(guardando);
        Object.entries(guardando).forEach(([id, c]) => { lotes[id] = { ...(lotes[id] || {}), ...c }; });
        cambios = {};
        toast('Lotes guardados', 'bien');
        if (sigueVigente()) $('#lo-pie').hidden = true;
      } catch (err) { console.error(err); toast(mensajeError(err), 'mal'); }
      b.disabled = false;
    });
    alSalir = () => { if (Object.keys(cambios).length) toast('Los cambios de Lotes no se guardaron'); };
  }

  // ── Medida ─────────────────────────────────────────────────────────────
  function vistaMedida() {
    const et = { ...app.config.etiqueta };
    const leer = (id, min, max) => {
      const v = Number(String($(id).value).replace(',', '.'));
      return Number.isFinite(v) && v >= min && v <= max ? v : null;
    };
    cuerpo.innerHTML = '<section class="bloque st-form"><div class="st-campos">' +
      '<div class="form-linea"><label class="campo"><span>Diámetro (mm)</span><input type="text" id="me-d" class="corto" inputmode="decimal" value="' + et.diametro + '" /></label>' +
        '<label class="campo"><span>Correr a la derecha (mm)</span><input type="text" id="me-x" class="corto" value="' + et.dx + '" /></label>' +
        '<label class="campo"><span>Correr hacia abajo (mm)</span><input type="text" id="me-y" class="corto" value="' + et.dy + '" /></label></div>' +
      '<p class="sutil">Para correr a la izquierda o hacia arriba, poné el número con menos (por ejemplo, −0,5).</p>' +
      '<p class="st-error" id="me-error" role="alert"></p>' +
      '<div class="form-linea"><button type="button" class="btn btn-primario" id="me-guardar">' + ico('ok') + 'Guardar</button><span id="me-prueba"></span></div>' +
      '<p class="sutil">El sticker de prueba no gasta códigos. Trae una línea a 1 mm del borde: si se ve entera y pareja, está centrado.</p></div>' +
      '<figure class="st-muestra"><div id="me-muestra"></div><figcaption class="sutil">Muestra, no a tamaño real.</figcaption></figure></section>';

    function refrescar() {
      const d = leer('#me-d', 20, 100);
      const menos = (id) => { $(id).value = $(id).value.replace('−', '-'); return leer(id, -10, 10); };
      const dx = menos('#me-x'), dy = menos('#me-y');
      const ok = d != null && dx != null && dy != null;
      $('#me-error').textContent = ok ? '' : 'El diámetro va de 20 a 100 mm, y lo que se corre, hasta 10 mm.';
      $('#me-guardar').disabled = !ok;
      if (!ok) { $('#me-prueba').innerHTML = ''; return; }
      Object.assign(et, { diametro: d, dx, dy });
      $('#me-muestra').innerHTML = stickerSVG({ ...STICKER_PRUEBA, elaboracion: hoyISO() }, et);
      const url = URL.createObjectURL(new Blob([pdfPrueba(et)], { type: 'application/pdf' }));
      urls.push(url);
      $('#me-prueba').innerHTML = '<a class="btn btn-sec" href="' + url + '" target="_blank" rel="noopener">' + ico('imprimir') + 'Sticker de prueba</a>';
    }
    refrescar();
    cuerpo.addEventListener('input', refrescar);
    $('#me-guardar').addEventListener('click', async () => {
      try { await app.guardarConfig({ ...app.config, etiqueta: { ...et } }); toast('Medida guardada', 'bien'); } catch (e) { /* el toast ya avisó */ }
    });
  }

  return () => {
    if (alSalir) alSalir();
    // se espera un rato: puede haber un PDF recién abierto que todavía está cargando
    setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 60000);
  };
}
