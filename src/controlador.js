// Une la lógica del juego con Discord: comandos, botones, votación, adivinanza y temporizadores.

const { PermissionFlagsBits } = require('discord.js');
const { Partida, ErrorJuego, maxImpostores } = require('./juego');
const ui = require('./ui');
const puntos = require('./puntos');

const SEGUNDOS_VOTACION = Number(process.env.SEGUNDOS_VOTACION) || 90;
const SEGUNDOS_ADIVINANZA = Number(process.env.SEGUNDOS_ADIVINANZA) || 45;
// PORCENTAJE_IMPOSTOR_PRIMERO=0 → nunca empieza un impostor; vacío → el valor por defecto del juego (10 %).
const porcentajePrimero = Number.parseFloat(process.env.PORCENTAJE_IMPOSTOR_PRIMERO);
const AJUSTES_PARTIDA = Number.isFinite(porcentajePrimero)
  ? { probImpostorPrimero: Math.min(Math.max(porcentajePrimero, 0), 100) / 100 }
  : {};

/** Una sala (partida activa) por servidor. */
const salas = new Map();
/** Palabras usadas recientemente por servidor, para no repetir. */
const usadasPorServidor = new Map();

function usadasDe(guildId) {
  if (!usadasPorServidor.has(guildId)) usadasPorServidor.set(guildId, new Set());
  return usadasPorServidor.get(guildId);
}

// ───────────────────────── Utilidades ─────────────────────────

async function jugadoresEnVoz(canalVoz) {
  const guild = canalVoz.guild;
  const jugadores = [];
  for (const estado of guild.voiceStates.cache.values()) {
    if (estado.channelId !== canalVoz.id) continue;
    const miembro = estado.member ?? (await guild.members.fetch(estado.id).catch(() => null));
    if (!miembro || miembro.user.bot) continue;
    jugadores.push({ id: miembro.id, nombre: miembro.displayName });
  }
  return jugadores;
}

function puedeControlar(i, sala) {
  return i.user.id === sala.anfitrionId || Boolean(i.memberPermissions?.has(PermissionFlagsBits.ManageGuild));
}

function requerirAnfitrion(i, sala) {
  if (!puedeControlar(i, sala)) {
    throw new ErrorJuego(`Solo el anfitrión (<@${sala.anfitrionId}>) o un administrador puede hacer eso.`);
  }
}

function limpiarTimer(sala) {
  if (sala.timer) clearTimeout(sala.timer);
  sala.timer = null;
}

/** Ejecuta fn dentro de N segundos, solo si la partida sigue siendo la misma. */
function programar(sala, segundos, fn) {
  limpiarTimer(sala);
  const partida = sala.partida;
  sala.timer = setTimeout(() => {
    sala.timer = null;
    if (salas.get(sala.guild.id) !== sala || sala.partida !== partida) return;
    fn().catch((err) => console.error('Error en temporizador:', err));
  }, segundos * 1000);
}

async function obtenerCanal(sala) {
  return sala.guild.channels.cache.get(sala.canalId) ?? sala.guild.channels.fetch(sala.canalId);
}

/** Publica un mensaje nuevo: como respuesta a la interacción si la hay, o en el canal de la partida. */
async function publicar(sala, payload, i) {
  if (i) {
    if (i.replied || i.deferred) return i.followUp(payload);
    await i.reply(payload);
    return i.fetchReply();
  }
  const canal = await obtenerCanal(sala);
  return canal.send(payload);
}

/** Al pasar los controles a un mensaje nuevo: el de inicio conserva "Ver mi palabra", los demás se quedan sin botones. */
function botonesQueQuedan(i, sala) {
  return i.message?.id && i.message.id === sala.msgInicioId ? ui.soloVerRol(sala.partida) : [];
}

async function quitarBotones(mensaje) {
  if (!mensaje) return;
  await mensaje.edit({ components: [] }).catch(() => {});
}

/** Manda a cada jugador su rol por mensaje privado. Devuelve los ids a los que no se pudo escribir. */
async function repartirRoles(sala) {
  const p = sala.partida;
  const ids = [...p.jugadores.keys()];
  const resultados = await Promise.allSettled(
    ids.map((id) => sala.guild.client.users.send(id, ui.rol(p, id, sala.guild.name))),
  );
  return ids.filter((_, n) => resultados[n].status === 'rejected');
}

// ───────────────────────── Flujo de la partida ─────────────────────────

async function abrirVotacion(sala, i) {
  const cierraEn = Date.now() + SEGUNDOS_VOTACION * 1000;
  sala.cierraVotacion = cierraEn;
  sala.msgVotacion = await publicar(sala, ui.votacion(sala.partida, cierraEn), i);
  programar(sala, SEGUNDOS_VOTACION, () => cerrarVotacion(sala));
}

async function cerrarVotacion(sala, i) {
  const p = sala.partida;
  if (p.fase !== 'votacion') return;
  limpiarTimer(sala);
  const eraDesempate = p.desempate;
  const res = p.cerrarVotacion();
  await sala.msgVotacion?.edit(ui.resultadoVotacion(p, res, { desempate: eraDesempate })).catch((e) => console.error(e));

  if (res.tipo === 'empate') return abrirVotacion(sala, i);
  if (res.tipo === 'impostor') return abrirAdivinanza(sala, res.id, i);
  return terminarRonda(sala, i);
}

async function abrirAdivinanza(sala, impostorId, i) {
  const cierraEn = Date.now() + SEGUNDOS_ADIVINANZA * 1000;
  sala.msgAdivinanza = await publicar(sala, ui.adivinanza(sala.partida, impostorId, cierraEn), i);
  programar(sala, SEGUNDOS_ADIVINANZA, () => resolverAdivinanza(sala, impostorId, null));
}

async function resolverAdivinanza(sala, impostorId, intento, i) {
  const p = sala.partida;
  if (p.fase !== 'adivinanza' || p.adivinador !== impostorId) return;
  limpiarTimer(sala);
  const res = p.adivinar(impostorId, intento);
  await sala.msgAdivinanza?.edit(ui.adivinanzaCerrada(p, impostorId, { expiro: intento == null })).catch(() => {});
  sala.msgAdivinanza = null;

  if (res.fin) return terminarRonda(sala, i);
  return publicar(sala, ui.sigueJuego(p, { impostorId, intento, quedan: res.quedan }), i);
}

async function terminarRonda(sala, i) {
  const p = sala.partida;
  puntos.sumar(sala.guild.id, p.resultado.puntos);
  await publicar(sala, ui.final(p), i);
  if (p.resultado.motivo === 'cancelada') salas.delete(sala.guild.id);
}

/** Cancela lo que esté abierto (votación o adivinanza) y revela la palabra. */
async function cancelarPartida(sala) {
  limpiarTimer(sala);
  sala.partida.cancelar();
  await quitarBotones(sala.msgVotacion);
  await quitarBotones(sala.msgAdivinanza);
  salas.delete(sala.guild.id);
}

// ───────────────────────── Comandos /impostor ─────────────────────────

async function comandoIniciar(i) {
  const voz = i.member?.voice?.channel;
  if (!voz) throw new ErrorJuego('🎧 Tienes que estar dentro de un canal de voz para iniciar la partida.');

  const actual = salas.get(i.guildId);
  if (actual && actual.partida.fase !== 'terminada') {
    throw new ErrorJuego('Ya hay una partida en curso. Termínala con `/impostor terminar` o con sus botones.');
  }

  const opciones = {
    impostores: i.options.getInteger('impostores') ?? 1,
    categoria: i.options.getString('categoria'),
    pista: i.options.getBoolean('pista') ?? false,
  };
  const usadas = usadasDe(i.guildId);
  const jugadores = await jugadoresEnVoz(voz);
  const partida = new Partida({ jugadores, anfitrionId: i.user.id, usadas, ...opciones, ...AJUSTES_PARTIDA }); // lanza ErrorJuego si algo no cuadra

  await i.deferReply();
  const sala = {
    guild: i.guild,
    anfitrionId: i.user.id,
    canalId: i.channelId,
    vozId: voz.id,
    opciones,
    usadas,
    partida,
    timer: null,
    msgVotacion: null,
    msgAdivinanza: null,
  };
  salas.set(i.guildId, sala);
  if (actual) limpiarTimer(actual);

  const sinMD = await repartirRoles(sala);
  const mensajeInicio = await i.editReply(ui.inicio(partida, { sinMD }));
  sala.msgInicioId = mensajeInicio?.id;
}

async function comandoTerminar(i) {
  const sala = salas.get(i.guildId);
  if (!sala) throw new ErrorJuego('No hay ninguna partida activa.');
  requerirAnfitrion(i, sala);

  if (sala.partida.fase === 'terminada') {
    limpiarTimer(sala);
    salas.delete(i.guildId);
    return i.reply(ui.marcador(puntos.tabla(i.guildId), '🏁 Fin de la partida — Marcador final'));
  }
  await cancelarPartida(sala);
  return i.reply(ui.final(sala.partida));
}

async function comando(i) {
  switch (i.options.getSubcommand()) {
    case 'iniciar':
      return comandoIniciar(i);
    case 'terminar':
      return comandoTerminar(i);
    case 'puntos':
      return i.reply(ui.marcador(puntos.tabla(i.guildId)));
    case 'reglas':
      return i.reply(ui.efimero(ui.reglas()));
    case 'categorias':
      return i.reply(ui.efimero(ui.listaCategorias()));
    case 'reiniciar-puntos':
      if (!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        throw new ErrorJuego('Solo un administrador (permiso "Gestionar servidor") puede reiniciar el marcador.');
      }
      puntos.reiniciar(i.guildId);
      return i.reply('🧹 Marcador reiniciado. ¡Todos empiezan de cero!');
    default:
      throw new ErrorJuego('Comando desconocido.');
  }
}

// ───────────────────────── Botones y formulario ─────────────────────────

async function botonOtraRonda(i, sala) {
  requerirAnfitrion(i, sala);
  const anterior = sala.partida;
  if (anterior.fase !== 'terminada') throw new ErrorJuego('La ronda actual todavía no terminó.');
  await i.deferUpdate();

  // Usa el canal de voz donde esté ahora el anfitrión (o el de la ronda anterior).
  const anfitrion = await i.guild.members.fetch(sala.anfitrionId).catch(() => null);
  const voz = anfitrion?.voice?.channel ?? i.guild.channels.cache.get(sala.vozId);
  if (!voz) throw new ErrorJuego('No encuentro el canal de voz. Usa `/impostor iniciar` de nuevo.');

  const jugadores = await jugadoresEnVoz(voz);
  const impostores = Math.min(sala.opciones.impostores, maxImpostores(jugadores.length));
  const nueva = new Partida({
    ...sala.opciones,
    ...AJUSTES_PARTIDA,
    impostores,
    jugadores,
    anfitrionId: sala.anfitrionId,
    usadas: sala.usadas,
  });
  if (sala.partida !== anterior) return; // alguien ya empezó otra ronda

  limpiarTimer(sala);
  Object.assign(sala, { partida: nueva, vozId: voz.id, msgVotacion: null, msgAdivinanza: null });
  await i.editReply({ components: [] });
  const sinMD = await repartirRoles(sala);
  const mensajeInicio = await publicar(sala, ui.inicio(nueva, { sinMD }), i);
  sala.msgInicioId = mensajeInicio?.id;
}

async function componente(i) {
  const [, partidaId, accion, arg] = i.customId.split(':');

  if (accion === 'marcador') return i.reply(ui.marcador(puntos.tabla(i.guildId)));

  const sala = salas.get(i.guildId);
  if (!sala || sala.partida.id !== partidaId) throw new ErrorJuego('⌛ Esa partida ya no está activa.');
  const p = sala.partida;

  switch (accion) {
    case 'rol':
      return i.reply(ui.efimero(ui.rol(p, i.user.id)));

    case 'turno': {
      const hablando = p.turnoActual();
      if (!puedeControlar(i, sala) && i.user.id !== hablando) {
        throw new ErrorJuego(
          hablando
            ? `Ahora está hablando <@${hablando}>: solo esa persona o el anfitrión pueden pasar el turno.`
            : 'Solo el anfitrión puede empezar los turnos.',
        );
      }
      const t = p.siguienteTurno();
      await i.update({ components: botonesQueQuedan(i, sala) });
      return publicar(sala, ui.turno(p, t), i);
    }

    case 'votar': {
      requerirAnfitrion(i, sala);
      p.iniciarVotacion();
      await i.update({ components: botonesQueQuedan(i, sala) });
      return abrirVotacion(sala, i);
    }

    case 'voto': {
      const { cambio, todosVotaron } = p.votar(i.user.id, arg);
      await i.update(ui.votacion(p, sala.cierraVotacion));
      const nombre = p.jugadores.get(arg);
      await i.followUp(ui.efimero(`✅ ${cambio ? 'Cambiaste tu voto a' : 'Votaste por'} **${nombre}**. Nadie más lo ve.`));
      if (todosVotaron) return cerrarVotacion(sala, i);
      return;
    }

    case 'cerrar': {
      requerirAnfitrion(i, sala);
      if (p.fase !== 'votacion') throw new ErrorJuego('La votación ya está cerrada.');
      await i.deferUpdate();
      return cerrarVotacion(sala, i);
    }

    case 'adivinar': {
      if (p.fase !== 'adivinanza') throw new ErrorJuego('Ya no es momento de adivinar.');
      if (i.user.id !== p.adivinador) throw new ErrorJuego(`Solo <@${p.adivinador}> puede adivinar la palabra. 👀`);
      return i.showModal(ui.modalAdivinanza(p));
    }

    case 'modal': {
      if (p.fase !== 'adivinanza' || p.adivinador !== i.user.id) {
        throw new ErrorJuego('⌛ Se acabó el tiempo para adivinar.');
      }
      return resolverAdivinanza(sala, i.user.id, i.fields.getTextInputValue('palabra'), i);
    }

    case 'revelar': {
      requerirAnfitrion(i, sala);
      if (p.fase !== 'pistas') throw new ErrorJuego('Solo se puede revelar antes de abrir la votación.');
      limpiarTimer(sala);
      p.revelar();
      await i.update({ components: [] });
      return terminarRonda(sala, i);
    }

    case 'cancelar': {
      requerirAnfitrion(i, sala);
      await cancelarPartida(sala);
      await i.update({ components: [] });
      return publicar(sala, ui.final(p), i);
    }

    case 'otra':
      return botonOtraRonda(i, sala);

    case 'fin': {
      requerirAnfitrion(i, sala);
      limpiarTimer(sala);
      salas.delete(i.guildId);
      await i.update({ components: [] });
      return publicar(sala, ui.marcador(puntos.tabla(i.guildId), '🏁 Fin de la partida — Marcador final'), i);
    }

    default:
      throw new ErrorJuego('Botón desconocido.');
  }
}

// ───────────────────────── Entrada ─────────────────────────

async function manejar(i) {
  try {
    if (!i.inGuild()) return;
    if (i.isChatInputCommand() && i.commandName === 'impostor') return await comando(i);
    if ((i.isButton() || i.isModalSubmit()) && i.customId.startsWith('imp:')) return await componente(i);
  } catch (err) {
    const esDelJuego = err instanceof ErrorJuego;
    if (!esDelJuego) console.error('Error manejando interacción:', err);
    const aviso = ui.efimero(esDelJuego ? `❌ ${err.message}` : '😵 Algo salió mal. Mira la consola del bot para más detalles.');
    try {
      if (i.replied || i.deferred) await i.followUp(aviso);
      else await i.reply(aviso);
    } catch {
      /* la interacción ya expiró */
    }
  }
}

module.exports = { manejar };
