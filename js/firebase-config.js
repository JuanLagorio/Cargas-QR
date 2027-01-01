// Mismo proyecto de Firebase que el sitio de Doña Sol (donasol-9255f), pero
// este programa SOLO ESCRIBE en colecciones que empiezan con "qr_". Las del
// programa actual (Cargas) se leen únicamente desde js/viejo.js.
export const firebaseConfig = {
  apiKey:            'AIzaSyB7vslGtZ0p36LNiczI2UBgS5E3cByeQIw',
  authDomain:        'donasol-9255f.firebaseapp.com',
  projectId:         'donasol-9255f',
  storageBucket:     'donasol-9255f.firebasestorage.app',
  messagingSenderId: '432744152923',
  appId:             '1:432744152923:web:15a269af35fd4674d4e47e'
};

// IMPORTANTE: el nombre propio separa la sesión y los datos sin conexión de los
// del programa actual. Las dos páginas están en el mismo dominio
// (juanlagorio.github.io): sin esto, entrar o salir acá cambiaría la sesión allá.
export const NOMBRE_APP = 'qr';

export const COLECCION_CONFIG = 'qr_config';
export const COLECCION_JORNADAS = 'qr_cargas';
export const COLECCION_CODIGOS = 'qr_codigos';         // un documento por sticker
export const COLECCION_MOVIMIENTOS = 'qr_movimientos'; // el historial de cada sticker
export const COLECCION_IMPRESIONES = 'qr_impresiones'; // cada tanda impresa
export const COLECCION_LOTES = 'qr_lotes';             // letra y último número de cada producto
export const COLECCION_CONTADORES = 'qr_contadores';   // último código usado
export const COLECCION_ROBOT = 'qr_robot';             // cuándo se vio andando al robot de Mobility
