// Las claves quedan en esta PC, cifradas por Windows: solo las puede leer el mismo usuario
// de Windows en la misma PC. Nunca van al programa ni a GitHub.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// La copia instalada está en {carpeta}/programa/robot; si no, la carpeta de siempre.
const instalado = path.resolve(import.meta.dirname, '../..');
export const CARPETA = process.env.CARGASQR_CARPETA ||
  (fs.existsSync(path.join(instalado, 'claves.dat')) ? instalado : path.join(process.env.LOCALAPPDATA || '.', 'CargasQR-robot'));
const ARCHIVO = path.join(CARPETA, 'claves.dat');

function windows(orden, entrada) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', orden], { input: entrada, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0 || !r.stdout.trim()) throw new Error('Windows no pudo cifrar las claves');
  return r.stdout.trim();
}

// claves: { usuario, clave, permiso }   permiso = el que da Firebase al entrar (no es la clave)
export function guardarClaves(claves) {
  const t = Buffer.from(JSON.stringify(claves), 'utf8').toString('base64');
  fs.mkdirSync(CARPETA, { recursive: true });
  fs.writeFileSync(ARCHIVO, windows('ConvertFrom-SecureString (ConvertTo-SecureString ([Console]::In.ReadToEnd().Trim()) -AsPlainText -Force)', t));
}

export function leerClaves() {
  if (!fs.existsSync(ARCHIVO)) return null;
  const t = windows("(New-Object Net.NetworkCredential('', (ConvertTo-SecureString ([Console]::In.ReadToEnd().Trim())))).Password", fs.readFileSync(ARCHIVO, 'utf8'));
  return JSON.parse(Buffer.from(t, 'base64').toString('utf8'));
}
