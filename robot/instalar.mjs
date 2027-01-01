// Pide las claves, las prueba, las guarda cifradas en esta PC y deja el robot andando solo.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { Writable } from 'node:stream';
import { CARPETA, guardarClaves } from './claves.mjs';
import { entrarFirebase, Base } from './firestore.mjs';
import { bajarVentas } from './mobility.mjs';
import { COLECCION_CONFIG } from '../js/firebase-config.js';

const TAREA = process.env.CARGASQR_TAREA || 'Cargas QR - robot de Mobility'; // el otro nombre es para probar
const origen = path.resolve(import.meta.dirname, '..');

// Mientras se escribe una clave, lo que se teclea no sale en la pantalla.
let callada = false;
const pantalla = new Writable({ write(texto, _, listo) { if (!callada) process.stdout.write(texto); listo(); } });
const teclado = readline.createInterface({ input: process.stdin, output: pantalla, terminal: true });

async function preguntar(texto, oculto = false) {
  if (oculto) process.stdout.write(texto);
  callada = oculto;
  const r = await teclado.question(oculto ? '' : texto);
  callada = false;
  if (oculto) process.stdout.write('\n');
  return r.trim();
}

async function pedirHasta(prueba) {
  for (;;) {
    try { return await prueba(); } catch (e) { console.log('\n  No anduvo: ' + e.message + '\n  Probá de nuevo (o cerrá la ventana para dejarlo).\n'); }
  }
}

console.log('\nRobot de Mobility - Cargas QR\n\nLas claves se guardan cifradas en esta PC. Al escribirlas no se ven.\n');

const permiso = await pedirHasta(async () => {
  console.log('1) La cuenta con la que entrás a Cargas QR');
  const p = await entrarFirebase(await preguntar('   Email: '), await preguntar('   Clave: ', true));
  await new Base(p).leer(COLECCION_CONFIG, 'general'); // ¿esa cuenta tiene permiso?
  console.log('   Bien.\n');
  return p;
});
const mobility = await pedirHasta(async () => {
  console.log('2) El usuario de Mobility');
  const c = { usuario: await preguntar('   Usuario: '), clave: await preguntar('   Clave: ', true) };
  console.log('   Probando (tarda medio minuto)...');
  const hoy = new Date();
  await bajarVentas({ ...c, fecha: [hoy.getFullYear(), hoy.getMonth() + 1, hoy.getDate()].map((n) => String(n).padStart(2, '0')).join('-') });
  console.log('   Bien.\n');
  return c;
});
teclado.close();
guardarClaves({ ...mobility, permiso });

// El programa se copia a su propia carpeta, así la bajada se puede borrar.
const programa = path.join(CARPETA, 'programa');
fs.rmSync(programa, { recursive: true, force: true });
for (const d of ['js', 'robot', 'package.json']) fs.cpSync(path.join(origen, d), path.join(programa, d), { recursive: true });

// Windows lo prende al rato de iniciar sesión, y si se cae lo vuelve a prender.
const comillas = (s) => "'" + s.replace(/'/g, "''") + "'";
const orden = [
  "$ErrorActionPreference = 'Stop'",
  'try { Stop-ScheduledTask -TaskName ' + comillas(TAREA) + ' } catch { }',
  "$a = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument " + comillas('--headless "' + process.execPath + '" "' + path.join(programa, 'robot', 'robot.mjs') + '"'),
  '$t = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5)',
  '$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)',
  'Register-ScheduledTask -TaskName ' + comillas(TAREA) + ' -Action $a -Trigger $t -Settings $s -Force | Out-Null',
  'Start-ScheduledTask -TaskName ' + comillas(TAREA)
].join('\n');
const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', orden], { encoding: 'utf8' });
if (r.status !== 0) { console.log('No se pudo dejar andando solo:\n' + r.stderr); process.exit(1); }
console.log('Listo: el robot quedó andando y se prende solo con la PC.\nSi cambia alguna clave, volvé a abrir "Instalar robot".\n');
