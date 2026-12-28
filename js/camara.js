// ── Leer con la cámara (sin lector) ────────────────────────────────────────
// En Android usa el lector del propio navegador; donde no hay (iPhone, muchas PC), jsQR.

async function lectorDeImagen() {
  if ('BarcodeDetector' in window) {
    try {
      if ((await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
        const d = new window.BarcodeDetector({ formats: ['qr_code'] });
        return async (video) => (await d.detect(video)).map((x) => x.rawValue);
      }
    } catch (e) { /* sigue con jsQR */ }
  }
  const { default: jsQR } = await import('./jsqr.mjs');
  const lienzo = document.createElement('canvas');
  const g = lienzo.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    const k = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight));
    lienzo.width = Math.round(video.videoWidth * k);
    lienzo.height = Math.round(video.videoHeight * k);
    g.drawImage(video, 0, 0, lienzo.width, lienzo.height);
    const r = jsQR(g.getImageData(0, 0, lienzo.width, lienzo.height).data, lienzo.width, lienzo.height, { inversionAttempts: 'dontInvert' });
    return r && r.data ? [r.data] : [];
  };
}

export function errorCamara(e) {
  if (e && e.name === 'NotAllowedError') return 'Falta darle permiso a la cámara: tocá el candado al lado de la dirección y permitila.';
  if (e && e.name === 'NotFoundError') return 'Este equipo no tiene cámara.';
  return 'No se pudo abrir la cámara. Cerrá otros programas que la estén usando y probá de nuevo.';
}

// Muestra la cámara en `video` y avisa cada código. Mientras el mismo QR sigue adelante
// de la cámara cuenta como una sola lectura. Devuelve la función para apagarla.
export async function abrirCamara(video, alLeer) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('sin cámara');
  const flujo = await navigator.mediaDevices.getUserMedia({
    audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
  });
  let seguir = true;
  const apagar = () => { seguir = false; flujo.getTracks().forEach((t) => t.stop()); video.srcObject = null; };
  try {
    video.srcObject = flujo;
    await video.play();
    const leer = await lectorDeImagen();
    const vistos = new Map(); // código → última vez que se vio
    (async () => {
      while (seguir) {
        try {
          if (video.readyState >= 2 && document.visibilityState === 'visible') {
            const ahora = Date.now();
            (await leer(video)).forEach((x) => {
              const nuevo = !(ahora - (vistos.get(x) || 0) < 1500);
              vistos.set(x, ahora);
              if (nuevo && seguir) alLeer(x);
            });
          }
        } catch (e) { /* un cuadro que no se pudo leer */ }
        await new Promise((ok) => setTimeout(ok, 110));
      }
    })();
  } catch (e) { apagar(); throw e; }
  return apagar;
}
