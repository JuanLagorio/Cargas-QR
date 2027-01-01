// ── Lector de códigos (funciona como un teclado) y sonidos ─────────────────

const COMPLETO = /^\s*([A-Z]{2}\d{6}|CARGA\d{8}[A-Z0-9]+)\s*$/i;

// Quien maneja el programa con el teclado (Tab) no pierde el lugar donde está parado: el
// lector anda igual, porque su primera letra trae el foco.
let conTeclado = false;
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (e) => { if (e.key === 'Tab' && !(e.target.matches && e.target.matches('.campo-lector'))) conTeclado = true; }, true);
  document.addEventListener('pointerdown', () => { conTeclado = false; }, true);
}

// Un campo invisible que siempre tiene el foco: lo que "escribe" el lector cae ahí, sin
// que aparezca el teclado de la tablet. Devuelve la función para apagarlo.
export function escucharLector(alLeer) {
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.className = 'campo-lector';
  inp.inputMode = 'none';
  inp.autocomplete = 'off';
  inp.spellcheck = false;
  inp.tabIndex = -1;
  inp.setAttribute('autocapitalize', 'off');
  inp.setAttribute('autocorrect', 'off');
  inp.setAttribute('aria-label', 'Lector de códigos');
  document.body.appendChild(inp);

  const hayDialogo = () => !!document.querySelector('dialog[open]');
  const seEscribe = (el) => el && el !== inp && el.matches &&
    el.matches('input:not([type=checkbox]):not([type=radio]):not([type=button]), textarea, select');
  const enfocar = () => { if (!conTeclado && !hayDialogo() && !seEscribe(document.activeElement)) inp.focus({ preventScroll: true }); };
  const enfocarLuego = () => setTimeout(enfocar, 0);

  let espera;
  const procesar = () => {
    clearTimeout(espera);
    const texto = inp.value;
    inp.value = '';
    texto.split(/[\s;,]+/).forEach((x) => { if (x) alLeer(x); });
  };
  inp.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && !(e.key === 'Tab' && inp.value)) return;
    e.preventDefault();
    procesar();
  });
  // Por si el lector no está configurado para mandar Enter: un código completo y una pausa.
  inp.addEventListener('input', () => {
    clearTimeout(espera);
    if (COMPLETO.test(inp.value)) espera = setTimeout(procesar, 300);
  });
  // Si el foco se fue (se tocó un botón), la primera letra lo trae de vuelta.
  const tecla = (e) => {
    if (e.target === inp || seEscribe(e.target) || hayDialogo() || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key.length === 1 && e.key !== ' ') inp.focus({ preventScroll: true });
    else if (e.key === 'Enter' && inp.value) { e.preventDefault(); procesar(); }
  };
  document.addEventListener('keydown', tecla, true);
  document.addEventListener('click', enfocarLuego);
  document.addEventListener('close', enfocarLuego, true); // al cerrar un diálogo
  document.addEventListener('visibilitychange', enfocarLuego);
  window.addEventListener('focus', enfocarLuego);
  enfocar();

  return () => {
    clearTimeout(espera);
    document.removeEventListener('keydown', tecla, true);
    document.removeEventListener('click', enfocarLuego);
    document.removeEventListener('close', enfocarLuego, true);
    document.removeEventListener('visibilitychange', enfocarLuego);
    window.removeEventListener('focus', enfocarLuego);
    inp.remove();
  };
}

// ── Sonidos ────────────────────────────────────────────────────────────────
// ok: un pitido agudo · repetido: dos cortos · alerta: tres graves y vibra.
const TONOS = {
  ok: [[1250, 0, 0.09]],
  repetido: [[700, 0, 0.07], [700, 0.12, 0.07]],
  alerta: [[230, 0, 0.18], [230, 0.24, 0.18], [230, 0.48, 0.28]]
};
let audio = null;
export function prepararSonido() { // el navegador solo deja sonar después de un toque o una tecla
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
  } catch (e) { /* sin sonido */ }
}
export function sonar(tipo) {
  prepararSonido();
  if (navigator.vibrate) { try { navigator.vibrate(tipo === 'alerta' ? [200, 80, 200] : 40); } catch (e) { /* nada */ } }
  if (!audio) return;
  TONOS[tipo].forEach(([frecuencia, desde, dura]) => {
    const o = audio.createOscillator(), g = audio.createGain();
    const t = audio.currentTime + desde;
    o.type = tipo === 'alerta' ? 'square' : 'sine';
    o.frequency.value = frecuencia;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(tipo === 'alerta' ? 0.35 : 0.6, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dura);
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + dura + 0.02);
  });
}
