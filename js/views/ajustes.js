// ── Ajustes: repartos, productos, predicción, importar / exportar ──────────
import { esc, normalizar, idAleatorio, hoyISO, fmt, fechaCorta, capitalizar, plural } from '../util.js';
import { CATEGORIAS, llevaSticker } from '../catalogo.js';
import { leerHistorialCSV, aCSV } from '../importar.js';
import { generarDemo } from '../demo.js';
import { prepararTraida } from '../viejo.js';
import { vendedorDe, robotAnda } from '../mobility.js';
import { ico, toast, confirmar, descargar, miniatura, temaActual, ponerTema, LETRAS, letraActual, ponerLetra } from '../ui.js';

const PLANTILLA = 'fecha,reparto,producto,salida,recarga,vuelta,facturado\n' +
  '06/10/2026,Reparto 1,Limpiador Multiuso 5L,12,2,3,11\n' +
  '06/10/2026,Reparto 1,Lavandina 10L,20,0,4,16\n';

// Achica la foto a 160 px (JPEG liviano) para guardarla junto con la configuración.
function achicarFoto(archivo) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.onload = () => {
      const lado = 160;
      const k = Math.min(lado / img.width, lado / img.height, 1);
      const w = Math.round(img.width * k), h = Math.round(img.height * k);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
      g.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('imagen')); };
    img.src = url;
  });
}

const PESTANAS = [['repartos', 'Repartos'], ['productos', 'Productos'], ['sugerencia', 'Sugerencia'], ['datos', 'Datos'], ['equipo', 'Este equipo']];

export async function render({ app, main, params }) {
  let pestana = params.pestana || 'repartos';
  let busqueda = '';
  let cfg = structuredClone(app.config);
  let sucio = false;
  let importacion = null;
  let traida = null; // { viejo, plan }: lo leído del programa actual, sin guardar todavía

  const catOpts = (sel) => CATEGORIAS.map((c) => '<option value="' + c.id + '"' + (c.id === sel ? ' selected' : '') + '>' + esc(c.nombre) + '</option>').join('');

  function htmlRepartos() {
    return cfg.repartos.map((r, i) =>
      '<div class="fila-ajuste" data-rep="' + i + '">' +
        '<input type="text" value="' + esc(r.nombre) + '" data-campo="nombre" aria-label="Nombre del reparto" />' +
        '<label class="en-mobility"><span>En Mobility</span><input type="text" value="' + esc(r.mobility || '') + '" placeholder="' + esc(vendedorDe({ nombre: r.nombre })) + '" data-campo="mobility" autocapitalize="off" autocomplete="off" /></label>' +
        '<label class="interruptor"><input type="checkbox" data-campo="activo"' + (r.activo !== false ? ' checked' : '') + '><span>Activo</span></label>' +
      '</div>').join('');
  }

  const seVe = (p) => !busqueda || normalizar((p.codigo || '') + p.nombre + (p.medida || '')).includes(busqueda);
  function htmlProductos() {
    const sinFoto = cfg.productos.filter((p) => !p.foto).length;
    return (sinFoto ? '<p class="aviso">' + ico('info') + '<span><b>' + plural(sinFoto, 'producto no tiene', 'productos no tienen') + ' foto.</b> ' +
        'Tocá el cuadradito de la foto para sacarle una con la tablet o elegir una imagen.</span></p>' : '') +
      '<div class="tabla-scroll"><table class="tabla tabla-ajustes tabla-fichas"><thead><tr><th scope="col">Foto</th><th scope="col">Activo</th><th scope="col">Sticker</th><th scope="col">Código</th><th scope="col">Nombre</th><th scope="col">Medida</th><th scope="col">Categoría</th></tr></thead><tbody>' +
      cfg.productos.map((p, i) =>
        '<tr data-prod="' + i + '"' + (seVe(p) ? '' : ' hidden') + '>' +
          '<td data-t="Foto"><label class="foto-editar' + (p.foto ? '' : ' sin-foto') + '" title="' + (p.foto ? 'Cambiar la foto' : 'Ponerle foto') + '">' +
            miniatura(p) + (p.foto ? '' : '<span class="foto-mas">' + ico('mas') + '</span>') +
            '<input type="file" accept="image/*" capture="environment" data-foto="' + i + '" class="sr" aria-label="' + (p.foto ? 'Cambiar la foto de ' : 'Ponerle foto a ') + esc(p.nombre) + '" />' +
          '</label>' +
          (p.foto ? '<button type="button" class="btn-link chico" data-quitar-foto="' + i + '">Quitar</button>' : '') + '</td>' +
          '<td data-t="Activo"><input type="checkbox" data-campo="activo"' + (p.activo !== false ? ' checked' : '') + ' aria-label="Activo: ' + esc(p.nombre) + '" /></td>' +
          '<td data-t="Sticker"><input type="checkbox" data-campo="sticker"' + (llevaSticker(p) ? ' checked' : '') + ' aria-label="Lleva sticker: ' + esc(p.nombre) + '" /></td>' +
          '<td class="num sutil" data-t="Código">' + esc(p.codigo || '') + '</td>' +
          '<td data-t="Nombre"><input type="text" data-campo="nombre" value="' + esc(p.nombre) + '" aria-label="Nombre" /></td>' +
          '<td data-t="Medida"><input type="text" data-campo="medida" value="' + esc(p.medida || '') + '" class="corto" aria-label="Medida" /></td>' +
          '<td data-t="Categoría"><select data-campo="cat" aria-label="Categoría">' + catOpts(p.cat) + '</select></td>' +
        '</tr>').join('') +
      '</tbody></table></div>';
  }

  // ── Traer los datos del programa actual ────────────────────────────────
  function htmlTraida() {
    if (!traida) return '';
    const { nuevas, repetidas, sinCerrar } = traida.plan;
    const fechas = nuevas.map((j) => j.fecha).sort();
    const dia = (f) => capitalizar(fechaCorta(f)) + '/' + f.slice(0, 4);
    return '<div class="aviso"><div>' +
      '<p>' + (nuevas.length
        ? '<b>' + plural(nuevas.length, 'planilla cerrada', 'planillas cerradas') + '</b> para traer (del ' + dia(fechas[0]) + ' al ' + dia(fechas[fechas.length - 1]) + ').'
        : 'No hay planillas nuevas para traer.') + ' También se ponen al día los productos y los repartos.</p>' +
      (sinCerrar ? '<p class="sutil">' + (sinCerrar === 1 ? 'Hay 1 sin cerrar: no se trae.' : 'Hay ' + sinCerrar + ' sin cerrar: no se traen.') + '</p>' : '') +
      (repetidas.length
        ? '<label class="interruptor"><input type="checkbox" id="traer-repetidas"><span>Reemplazar también ' +
          (repetidas.length === 1 ? 'la que ya está' : 'las ' + repetidas.length + ' que ya están') + ' acá con los números del programa actual</span></label>'
        : '') +
      '<p><button class="btn btn-primario btn-chico" id="btn-traer-ok">' + ico('bajar') + 'Traer los datos</button></p>' +
    '</div></div>';
  }

  function htmlDatosActual() {
    const intro = '<section class="bloque" id="datos-actual"><h2>Datos del programa actual</h2>';
    if (app.store.modo === 'prueba') {
      return intro + '<p class="sutil">Los datos reales se traen entrando con tu cuenta. Acá estás en modo prueba, con datos de ejemplo.</p></section>';
    }
    return intro +
      '<p class="sutil">Copia los productos, los repartos y las planillas cerradas, para que la sugerencia tenga con qué calcular. ' +
        'El programa actual <b>no cambia</b>: solo se lee. Se puede repetir cuando quieras.</p>' +
      '<p>' + (app.config.traido ? 'Última vez: <b>' + new Date(app.config.traido).toLocaleString('es-UY', { dateStyle: 'short', timeStyle: 'short' }) + '</b>' : '<b>Todavía no se trajeron.</b>') + '</p>' +
      '<button class="btn ' + (app.config.traido ? 'btn-sec' : 'btn-primario') + ' btn-chico" id="btn-traer">' + ico('buscar') + 'Ver qué hay para traer</button>' +
      '<div id="res-traida">' + htmlTraida() + '</div></section>';
  }

  function htmlImportacion() {
    if (!importacion) return '';
    const { jornadas, repartosNuevos, errores } = importacion;
    const fechas = jornadas.map((j) => j.fecha).sort();
    const existentes = jornadas.filter((j) => app.cache.has(j.id)).length;
    return '<div class="aviso ' + (errores.length ? 'aviso-mal' : '') + '">' +
      '<div><p><b>' + plural(jornadas.length, 'planilla lista', 'planillas listas').replace(/ (lista|listas)$/, '</b> $1') + ' para importar' +
        (fechas.length ? ' (del ' + capitalizar(fechaCorta(fechas[0])) + ' al ' + capitalizar(fechaCorta(fechas[fechas.length - 1])) + ')' : '') + '.</p>' +
        (repartosNuevos.length ? '<p>Repartos nuevos que se van a crear: <b>' + repartosNuevos.map((r) => esc(r.nombre)).join(', ') + '</b></p>' : '') +
        (existentes ? '<p>' + ico('alerta') + ' ' + (existentes === 1 ? '1 ya existe y se va a <b>reemplazar</b>.' : existentes + ' ya existen y se van a <b>reemplazar</b>.') + '</p>' : '') +
        (errores.length ? '<p><b>' + plural(errores.length, 'fila con problemas', 'filas con problemas') + '</b> (no se importan):</p><ul class="lista-errores">' +
          errores.slice(0, 15).map((e) => '<li>' + esc(e) + '</li>').join('') + (errores.length > 15 ? '<li>…y ' + (errores.length - 15) + ' más</li>' : '') + '</ul>' : '') +
        (jornadas.length ? '<button class="btn btn-primario btn-chico" id="btn-importar-ok">Importar ' + plural(jornadas.length, 'planilla', 'planillas') + '</button>' : '') +
      '</div></div>';
  }

  // Contenedor fijo: se redibuja por dentro y los eventos quedan enganchados.
  main.innerHTML = '<div class="vista ajustes"></div>';
  const raiz = main.firstElementChild;

  // Todas las pestañas están armadas y se ve una: cambiar de pestaña no pierde lo escrito.
  let textoBuscado = '';
  const abre = (id) => '<div data-seccion="' + id + '"' + (id === pestana ? '' : ' hidden') + '>';
  const pasa = (id) => '</div>' + abre(id);
  function irA(id) {
    pestana = id;
    history.replaceState(null, '', '#/ajustes' + (id === 'repartos' ? '' : '/' + id));
    raiz.querySelectorAll('[data-seccion]').forEach((x) => { x.hidden = x.dataset.seccion !== id; });
    raiz.querySelectorAll('[data-pestana]').forEach((x) => { const si = x.dataset.pestana === id; x.classList.toggle('activo', si); x.setAttribute('aria-pressed', String(si)); });
    window.scrollTo({ top: 0 });
  }

  function pintar() {
    const p = cfg.prediccion;
    raiz.innerHTML =
      '<div class="encabezado"><h1>Ajustes</h1></div>' +
      '<div class="pestanas" role="group" aria-label="Ajustes">' + PESTANAS.map(([id, t]) =>
        '<button type="button" class="' + (id === pestana ? 'activo' : '') + '" aria-pressed="' + (id === pestana) + '" data-pestana="' + id + '">' + t + '</button>').join('') + '</div>' +

      abre('repartos') + '<section class="bloque"><h2>Repartos</h2>' +
        '<p class="sutil">Cada reparto tiene su propia planilla diaria y su propio historial para predecir. <b>En Mobility</b>: cómo figura en la columna Vendedor; si el que aparece en gris está bien, dejalo vacío.</p>' +
        '<div id="lista-repartos">' + htmlRepartos() + '</div>' +
        '<button class="btn btn-sec btn-chico" id="btn-add-rep">' + ico('mas') + 'Agregar reparto</button>' +
      '</section>' +

      (app.store.modo === 'prueba' ? '' : '<section class="bloque"><h2>Robot de Mobility</h2><div id="robot-estado"><p class="sutil">Buscando…</p></div></section>') +

      pasa('sugerencia') + '<section class="bloque"><h2>Carga sugerida</h2>' +
        '<div class="form-linea">' +
          '<label class="campo"><span>Mirar hacia atrás</span><select id="cfg-semanas">' +
            [4, 6, 8, 12, 16].map((n) => '<option value="' + n + '"' + (p.semanas === n ? ' selected' : '') + '>' + n + ' semanas' + (n === 8 ? ' (recomendado)' : '') + '</option>').join('') + '</select></label>' +
          '<label class="campo"><span>Margen de seguridad</span><select id="cfg-margen">' +
            [0, 5, 10, 15, 20, 30].map((n) => '<option value="' + n + '"' + (p.margen === n ? ' selected' : '') + '>' + n + ' %' + (n === 5 ? ' (recomendado)' : '') + '</option>').join('') + '</select></label>' +
        '</div>' +
        '<p class="sutil">La sugerencia es el promedio de lo vendido los mismos días de la semana (los 6 más recientes, y los últimos pesan más), más el margen. ' +
          'Con 8 semanas alcanza para tener 6 días iguales aunque se saltee alguna semana por feriado; mirar más atrás casi no cambia nada. ' +
          'Si sobra mucha mercadería, bajá el margen; si hay muchas recargas, subilo.</p>' +
        '<p class="sutil"><b>Temporada:</b> se aprende sola. Desde que haya un año de planillas, cada producto se ajusta según cómo se vendió ' +
          'en esas mismas fechas el año pasado (por ejemplo, diciembre contra noviembre).</p>' +
      '</section>' +

      pasa('productos') + '<section class="bloque"><h2>Productos</h2>' +
        '<p class="sutil">Desactivá los que no salen en reparto (no se borran: el historial queda). Con <b>Sticker</b> marcado, el producto aparece para imprimirle QR. Conviene que los nombres sean como en la planilla de papel, así se importa el historial sin problemas.</p>' +
        '<div class="buscador">' + ico('buscar') + '<input type="search" id="aj-buscar" placeholder="Nombre o código" aria-label="Buscar producto" autocomplete="off" value="' + esc(textoBuscado) + '" /></div>' +
        '<div id="lista-productos">' + htmlProductos() + '</div>' +
        '<div class="form-linea agregar-prod">' +
          '<label class="campo"><span>Nombre</span><input type="text" id="np-nombre" placeholder="Ej.: Lavandina" /></label>' +
          '<label class="campo"><span>Medida</span><input type="text" id="np-medida" placeholder="Ej.: 5L" class="corto" /></label>' +
          '<label class="campo"><span>Categoría</span><select id="np-cat">' + catOpts('limpieza') + '</select></label>' +
          '<button class="btn btn-sec btn-chico" id="btn-add-prod">' + ico('mas') + 'Agregar producto</button>' +
        '</div>' +
      '</section>' +

      pasa('datos') + htmlDatosActual() +
      '<section class="bloque"><h2>Importar planillas anteriores</h2>' +
        '<p class="sutil">Para cargar el historial (por ejemplo, las planillas escaneadas ya pasadas a Excel). ' +
          'Una fila por producto y día con las columnas <b>fecha, reparto, producto, salida, recarga, vuelta, facturado</b>.</p>' +
        '<div class="form-linea">' +
          '<label class="btn btn-sec btn-chico btn-archivo">' + ico('subir') + 'Elegir archivo CSV<input type="file" id="archivo-csv" accept=".csv,.txt,text/csv" hidden /></label>' +
          '<button class="btn btn-link" id="btn-plantilla">' + ico('bajar') + 'Descargar plantilla de ejemplo</button>' +
        '</div>' +
        '<label class="campo"><span>O pegá acá las filas copiadas de Excel</span><textarea id="txt-import" rows="4" class="area" placeholder="fecha&#9;reparto&#9;producto&#9;salida&#9;recarga&#9;vuelta&#9;facturado"></textarea></label>' +
        '<button class="btn btn-sec btn-chico" id="btn-revisar">Revisar antes de importar</button>' +
        '<div id="res-import">' + htmlImportacion() + '</div>' +
      '</section>' +

      '<section class="bloque"><h2>Exportar</h2>' +
        '<p class="sutil">Todas las planillas en un archivo que abre Excel, o una copia de seguridad completa.</p>' +
        '<div class="form-linea">' +
          '<button class="btn btn-sec btn-chico" id="btn-csv">' + ico('bajar') + 'Planillas en Excel (CSV)</button>' +
          '<button class="btn btn-sec btn-chico" id="btn-json">' + ico('bajar') + 'Copia de seguridad</button>' +
        '</div>' +
      '</section>' +

      pasa('equipo') + '<section class="bloque"><h2>Pantalla</h2>' +
        '<p class="sutil">Lo que elijas acá vale solo para este equipo y se guarda solo.</p>' +
        '<div class="opcion-equipo"><h3 id="et-tema">Color</h3><div class="segmentado" role="group" aria-labelledby="et-tema">' + [['light', 'Clara'], ['dark', 'Oscura']].map(([v, t]) =>
          '<button type="button" class="' + (temaActual() === v ? 'activo' : '') + '" aria-pressed="' + (temaActual() === v) + '" data-tema="' + v + '">' + t + '</button>').join('') + '</div></div>' +
        '<div class="opcion-equipo"><h3 id="et-letra">Tamaño de letra</h3><div class="segmentado" role="group" aria-labelledby="et-letra">' + LETRAS.map(([v, t]) =>
          '<button type="button" class="' + (letraActual() === v ? 'activo' : '') + '" aria-pressed="' + (letraActual() === v) + '" data-letra="' + v + '">' + t + '</button>').join('') + '</div></div>' +
      '</section>' +

      '<section class="bloque"><h2>Cuenta</h2>' +
        (app.store.modo === 'prueba'
          ? '<p>Estás en <b>modo prueba</b>: los datos son inventados y quedan solo en este navegador.</p>' +
            '<div class="form-linea"><button class="btn btn-sec btn-chico" id="btn-regenerar">Volver a generar datos de ejemplo</button>' +
            '<button class="btn btn-primario btn-chico" id="btn-salir">Salir del modo prueba</button></div>'
          : '<p>Conectado como <b>' + esc(app.store.usuario) + '</b>. Los datos se comparten entre todos los equipos con esta cuenta.</p>' +
            '<button class="btn btn-sec btn-chico" id="btn-salir">Cerrar sesión</button>') +
      '</section></div>' +

      '<div class="pie-fijo" id="pie-guardar" ' + (sucio ? '' : 'hidden') + '><div class="pie-in">' +
        '<div class="pie-texto">Hay cambios sin guardar</div><div class="pie-botones">' +
        '<button class="btn btn-sec" id="btn-descartar">Descartar</button>' +
        '<button class="btn btn-primario" id="btn-guardar">' + ico('ok') + 'Guardar cambios</button></div></div></div>';
  }

  function repintarProductos() {
    const cont = raiz.querySelector('#lista-productos');
    const scroll = cont.querySelector('.tabla-scroll');
    const y = scroll ? scroll.scrollTop : 0;
    cont.innerHTML = htmlProductos();
    const nuevo = cont.querySelector('.tabla-scroll');
    if (nuevo) nuevo.scrollTop = y;
  }

  const marcarElegido = (sel, b) => raiz.querySelectorAll(sel).forEach((x) => { x.classList.toggle('activo', x === b); x.setAttribute('aria-pressed', String(x === b)); });

  function marcarSucio() {
    sucio = true;
    const pie = main.querySelector('#pie-guardar');
    if (pie) pie.hidden = false;
  }

  function revisar(texto) {
    importacion = leerHistorialCSV(texto, cfg);
    main.querySelector('#res-import').innerHTML = htmlImportacion();
  }

  pintar();

  raiz.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'aj-buscar') {
      textoBuscado = t.value;
      busqueda = normalizar(t.value);
      raiz.querySelectorAll('tr[data-prod]').forEach((tr) => { tr.hidden = !seVe(cfg.productos[tr.dataset.prod]); });
      return;
    }
    const rep = t.closest('[data-rep]');
    const prod = t.closest('[data-prod]');
    if (rep && t.dataset.campo === 'nombre') { cfg.repartos[rep.dataset.rep].nombre = t.value; marcarSucio(); }
    if (rep && t.dataset.campo === 'mobility') { cfg.repartos[rep.dataset.rep].mobility = t.value.trim(); marcarSucio(); }
    if (prod && (t.dataset.campo === 'nombre' || t.dataset.campo === 'medida')) { cfg.productos[prod.dataset.prod][t.dataset.campo] = t.value; marcarSucio(); }
  });

  raiz.addEventListener('change', (e) => {
    const t = e.target;
    const rep = t.closest('[data-rep]');
    const prod = t.closest('[data-prod]');
    if (rep && t.dataset.campo === 'activo') { cfg.repartos[rep.dataset.rep].activo = t.checked; marcarSucio(); }
    if (prod && t.dataset.campo === 'activo') { cfg.productos[prod.dataset.prod].activo = t.checked; marcarSucio(); }
    if (prod && t.dataset.campo === 'sticker') { cfg.productos[prod.dataset.prod].sticker = t.checked; marcarSucio(); }
    if (prod && t.dataset.campo === 'cat') { cfg.productos[prod.dataset.prod].cat = t.value; marcarSucio(); }
    if (t.id === 'cfg-semanas') { cfg.prediccion.semanas = Number(t.value); marcarSucio(); }
    if (t.id === 'cfg-margen') { cfg.prediccion.margen = Number(t.value); marcarSucio(); }
    if (t.dataset.foto != null && t.files[0]) {
      const i = Number(t.dataset.foto);
      achicarFoto(t.files[0]).then((dataUrl) => {
        cfg.productos[i].foto = dataUrl;
        delete cfg.productos[i].sinFoto;
        marcarSucio();
        repintarProductos();
        toast('Foto lista. Guardá los cambios.');
      }).catch(() => toast('No se pudo leer esa imagen', 'mal'));
      return;
    }
    if (t.id === 'archivo-csv' && t.files[0]) {
      t.files[0].text().then((txt) => {
        main.querySelector('#txt-import').value = '';
        revisar(txt);
      });
    }
  });

  raiz.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.quitarFoto != null) {
      cfg.productos[Number(b.dataset.quitarFoto)].foto = '';
      cfg.productos[Number(b.dataset.quitarFoto)].sinFoto = true;
      marcarSucio();
      repintarProductos();
      return;
    }
    if (b.dataset.tema) {
      ponerTema(b.dataset.tema);
      marcarElegido('[data-tema]', b);
      return;
    }
    if (b.dataset.letra) { ponerLetra(b.dataset.letra); marcarElegido('[data-letra]', b); return; }
    if (b.dataset.pestana) { irA(b.dataset.pestana); return; }
    switch (b.id) {
      case 'btn-add-rep': {
        cfg.repartos.push({ id: idAleatorio('r'), nombre: 'Reparto ' + (cfg.repartos.length + 1), activo: true });
        main.querySelector('#lista-repartos').innerHTML = htmlRepartos();
        marcarSucio();
        const inputs = main.querySelectorAll('#lista-repartos input[type=text]');
        inputs[inputs.length - 1].select();
        break;
      }
      case 'btn-add-prod': {
        const nombre = main.querySelector('#np-nombre').value.trim();
        const medida = main.querySelector('#np-medida').value.trim();
        if (!nombre) { toast('Escribí el nombre del producto'); return; }
        let id = normalizar(nombre) + (medida ? '_' + normalizar(medida) : '');
        while (cfg.productos.some((p) => p.id === id)) id += 'x';
        cfg.productos.push({ id, base: normalizar(nombre), nombre, medida, cat: main.querySelector('#np-cat').value, foto: '', activo: true, orden: cfg.productos.length });
        marcarSucio();
        const y = window.scrollY;
        pintar();
        window.scrollTo({ top: y });
        toast('Producto agregado. Guardá los cambios.');
        break;
      }
      case 'btn-guardar':
        try {
          await app.guardarConfig(cfg);
          cfg = structuredClone(app.config);
          sucio = false;
          main.querySelector('#pie-guardar').hidden = true;
          toast('Cambios guardados', 'bien');
        } catch (err) { /* el toast ya avisó */ }
        break;
      case 'btn-descartar':
        cfg = structuredClone(app.config);
        sucio = false;
        pintar();
        break;
      case 'btn-plantilla':
        descargar('plantilla-planillas.csv', PLANTILLA);
        break;
      case 'btn-revisar': {
        const txt = main.querySelector('#txt-import').value;
        if (!txt.trim()) { toast('Pegá las filas o elegí un archivo'); return; }
        revisar(txt);
        break;
      }
      case 'btn-importar-ok': {
        if (!importacion || !importacion.jornadas.length) return;
        b.disabled = true;
        b.textContent = 'Importando…';
        try {
          if (importacion.repartosNuevos.length) {
            cfg.repartos.push(...importacion.repartosNuevos);
            await app.guardarConfig(cfg);
            cfg = structuredClone(app.config);
          }
          await app.importar(importacion.jornadas);
          toast(plural(importacion.jornadas.length, 'planilla importada', 'planillas importadas'), 'bien');
          importacion = null;
          main.querySelector('#txt-import').value = '';
          main.querySelector('#res-import').innerHTML = '';
          main.querySelector('#lista-repartos').innerHTML = htmlRepartos();
        } catch (err) {
          console.error(err);
          toast('No se pudo importar. Revisá la conexión y los permisos.', 'mal');
          b.disabled = false;
        }
        break;
      }
      case 'btn-traer': {
        if (sucio) { toast('Primero guardá o descartá los cambios de Ajustes'); return; }
        b.disabled = true;
        try {
          const viejo = await app.leerProgramaActual();
          if (!viejo.config) throw new Error('sin configuración');
          const propias = await app.store.getJornadas('2000-01-01', '2100-12-31');
          traida = { viejo, plan: prepararTraida(viejo, propias.map((j) => j.id)) };
          main.querySelector('#res-traida').innerHTML = htmlTraida();
        } catch (err) {
          console.error(err);
          toast(err && err.code === 'unavailable' ? 'Para traer los datos hace falta internet' : 'No se pudieron leer los datos del programa actual', 'mal');
        }
        b.disabled = false;
        break;
      }
      case 'btn-traer-ok': {
        if (!traida) return;
        if (sucio) { toast('Primero guardá o descartá los cambios de Ajustes'); return; }
        const rep = main.querySelector('#traer-repetidas');
        const lista = [...traida.plan.nuevas, ...(rep && rep.checked ? traida.plan.repetidas : [])];
        b.disabled = true;
        b.textContent = 'Trayendo…';
        try {
          await app.traer(traida.viejo, lista);
          traida = null;
          cfg = structuredClone(app.config);
          pintar();
          toast(lista.length ? plural(lista.length, 'planilla traída', 'planillas traídas') : 'Productos y repartos al día', 'bien');
        } catch (err) {
          console.error(err);
          toast('Se cortó antes de terminar. Volvé a tocar el botón: no se repite nada.', 'mal');
          b.disabled = false;
          b.textContent = 'Traer los datos';
        }
        break;
      }
      case 'btn-csv':
      case 'btn-json': {
        const todas = await app.store.getJornadas('2000-01-01', '2100-12-31');
        const fecha = hoyISO();
        if (b.id === 'btn-csv') descargar('planillas-donasol-' + fecha + '.csv', aCSV(todas, app.config));
        else descargar('copia-cargas-qr-' + fecha + '.json', JSON.stringify({ config: app.config, jornadas: todas }, null, 1), 'application/json');
        toast(plural(todas.length, 'planilla exportada', 'planillas exportadas'));
        break;
      }
      case 'btn-regenerar': {
        const ok = await confirmar('Datos de ejemplo', 'Se borran los datos de prueba de este equipo y se generan de nuevo.', 'Regenerar');
        if (!ok) return;
        await app.store.borrarTodo();
        app.config = await app.store.getConfig();
        await app.store.importarJornadas(generarDemo(app.config));
        location.hash = '#/';
        location.reload();
        break;
      }
      case 'btn-salir': {
        if (sucio) {
          const ok = await confirmar('Hay cambios sin guardar', 'Si salís ahora se pierden.', 'Salir igual');
          if (!ok) return;
        }
        app.salir();
        break;
      }
      default:
    }
  });

  const dejarRobot = app.store.escucharRobot((visto) => {
    const el = raiz.querySelector('#robot-estado');
    if (!el) return;
    const dia = visto && new Date(visto).toLocaleString('es-UY', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', ' a las');
    el.innerHTML = robotAnda(visto) ? '<p>' + ico('ok') + ' <b>Andando.</b> Al cerrar cada vuelta trae lo facturado.</p>'
      : visto ? '<p>' + ico('alerta') + ' <b>No contesta</b> desde el ' + dia + '. Fijate que la PC de administración esté prendida.</p>'
        : '<p><b>Sin instalar.</b> Mientras tanto, lo facturado se pega desde Excel en cada control.</p>';
  });

  return () => {
    dejarRobot();
    if (sucio) toast('Los cambios de Ajustes no se guardaron');
  };
}
