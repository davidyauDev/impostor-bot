// Definición del comando /impostor y sus subcomandos.

const { SlashCommandBuilder } = require('discord.js');
const { categorias } = require('./juego');

const definicion = new SlashCommandBuilder()
  .setName('impostor')
  .setDescription('Juego del Impostor para tu canal de voz')
  .addSubcommand((s) =>
    s
      .setName('iniciar')
      .setDescription('Reparte la palabra secreta a todos los que están en tu canal de voz')
      .addIntegerOption((o) =>
        o.setName('impostores').setDescription('Cuántos impostores (por defecto 1)').setMinValue(1).setMaxValue(5),
      )
      .addStringOption((o) =>
        o
          .setName('categoria')
          .setDescription('Categoría de la palabra (por defecto, al azar)')
          .addChoices(...categorias().map((c) => ({ name: c, value: c }))),
      )
      .addBooleanOption((o) =>
        o.setName('pista').setDescription('¿El impostor recibe la categoría como pista? (por defecto no)'),
      ),
  )
  .addSubcommand((s) => s.setName('terminar').setDescription('Cancela la partida en curso y revela la palabra'))
  .addSubcommand((s) => s.setName('puntos').setDescription('Muestra el marcador del servidor'))
  .addSubcommand((s) => s.setName('reglas').setDescription('Explica cómo se juega'))
  .addSubcommand((s) => s.setName('categorias').setDescription('Lista las categorías de palabras'))
  .addSubcommand((s) => s.setName('reiniciar-puntos').setDescription('Pone el marcador en cero (solo administradores)'));

module.exports = { definicion };
