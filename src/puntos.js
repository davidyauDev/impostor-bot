// Marcador por servidor, guardado en data/puntos.json para que no se pierda al reiniciar el bot.

const fs = require('node:fs');
const path = require('node:path');

const ARCHIVO = process.env.ARCHIVO_PUNTOS || path.join(__dirname, '..', 'data', 'puntos.json');

let datos = null; // { [guildId]: { [userId]: puntos } }

function cargar() {
  if (datos) return datos;
  try {
    datos = JSON.parse(fs.readFileSync(ARCHIVO, 'utf8'));
  } catch {
    datos = {};
  }
  return datos;
}

function guardar() {
  try {
    fs.mkdirSync(path.dirname(ARCHIVO), { recursive: true });
    fs.writeFileSync(ARCHIVO, JSON.stringify(datos, null, 2));
  } catch (err) {
    console.error('No pude guardar el marcador:', err.message);
  }
}

/** @param {Map<string, number>} puntosGanados */
function sumar(guildId, puntosGanados) {
  if (!puntosGanados || puntosGanados.size === 0) return;
  const d = cargar();
  d[guildId] ??= {};
  for (const [userId, p] of puntosGanados) d[guildId][userId] = (d[guildId][userId] ?? 0) + p;
  guardar();
}

/** @returns {{id: string, puntos: number}[]} de mayor a menor */
function tabla(guildId) {
  const d = cargar();
  return Object.entries(d[guildId] ?? {})
    .map(([id, puntos]) => ({ id, puntos }))
    .sort((a, b) => b.puntos - a.puntos);
}

function reiniciar(guildId) {
  const d = cargar();
  delete d[guildId];
  guardar();
}

module.exports = { sumar, tabla, reiniciar };
