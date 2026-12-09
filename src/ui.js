// Todo lo que se ve en Discord: mensajes, embeds, botones y el formulario para adivinar.

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  escapeMarkdown,
} = require('discord.js');
const { PALABRAS, PUNTOS } = require('./juego');

const COLOR = {
  info: 0x9b59b6,
  voto: 0x3498db,
  inocente: 0x2ecc71,
  impostor: 0xe74c3c,
  aviso: 0xe67e22,
  neutro: 0x95a5a6,
  oro: 0xf1c40f,
};

const SIN_MENCIONES = { parse: [] };

const mencion = (id) => `<@${id}>`;
const lista = (ids) => (ids.length ? ids.map(mencion).join(', ') : '—');
const recortar = (texto, max) => (texto.length > max ? texto.slice(0, max - 1) + '…' : texto);
const textoUsuario = (texto) => escapeMarkdown(recortar(String(texto ?? ''), 60));

/** customId de los botones: imp:<idPartida>:<accion>[:<argumento>] */
const cid = (partida, accion, arg) => ['imp', partida.id, accion, arg].filter(Boolean).join(':');

function boton(partida, accion, label, estilo, emoji, arg) {
  return new ButtonBuilder().setCustomId(cid(partida, accion, arg)).setLabel(label).setStyle(estilo).setEmoji(emoji);
}

function enFilas(botones) {
  const filas = [];
  for (let i = 0; i < botones.length; i += 5) filas.push(new ActionRowBuilder().addComponents(botones.slice(i, i + 5)));
  return filas;
}

function efimero(contenido) {
  return typeof contenido === 'string'
    ? { content: contenido, flags: MessageFlags.Ephemeral }
    : { ...contenido, flags: MessageFlags.Ephemeral };
}

function controlesPistas(partida) {
  let textoTurno = 'Siguiente turno';
  if (partida.turno < 0) textoTurno = 'Empezar turnos';
  else if (partida.turno >= partida.orden.length) textoTurno = 'Otra vuelta';
  return enFilas([
    boton(partida, 'turno', textoTurno, ButtonStyle.Success, '🎤'),
    boton(partida, 'votar', 'Abrir votación', ButtonStyle.Primary, '🗳️'),
    boton(partida, 'rol', 'Ver mi palabra', ButtonStyle.Secondary, '📩'),
    boton(partida, 'revelar', 'Revelar', ButtonStyle.Secondary, '🎭'),
    boton(partida, 'cancelar', 'Cancelar', ButtonStyle.Danger, '🛑'),
  ]);
}

/** Durante la votación el mensaje de inicio solo conserva "Ver mi palabra". */
function soloVerRol(partida) {
  return enFilas([boton(partida, 'rol', 'Ver mi palabra', ButtonStyle.Secondary, '📩')]);
}

const listaOrden = (orden) => orden.map((id, i) => `${i + 1}. ${mencion(id)}`).join('\n');

// ───────────────────────── Inicio de ronda ─────────────────────────

function inicio(partida, { sinMD = [] } = {}) {
  const ids = [...partida.jugadores.keys()];
  const embed = new EmbedBuilder()
    .setColor(COLOR.info)
    .setTitle('🕵️ Nueva partida de Impostor')
    .setDescription(
      '📩 **Revisen sus mensajes privados**: ahí está su palabra… o el aviso de que son el impostor.\n\n' +
        '1️⃣ El anfitrión pulsa **🎤 Empezar turnos** y el bot va anunciando a quién le toca.\n' +
        '2️⃣ En su turno, cada uno dice **una sola palabra** relacionada y pulsa **🎤 Siguiente turno**.\n' +
        '3️⃣ Debatan quién parece no conocer la palabra y el anfitrión abre la votación.',
    )
    .addFields(
      { name: `👥 Jugadores (${ids.length})`, value: lista(ids) },
      { name: '🎤 Orden para hablar', value: listaOrden(partida.orden) },
      { name: '🔴 Impostores', value: String(partida.impostores.size), inline: true },
      { name: '🗂️ Categoría', value: partida.opciones.categoria ?? 'Sorpresa 🎲', inline: true },
      { name: '💡 Pista al impostor', value: partida.opciones.pista ? 'Sí' : 'No', inline: true },
    )
    .setFooter({ text: `Anfitrión: ${partida.jugadores.get(partida.anfitrionId) ?? 'quien inició la partida'}` });

  if (sinMD.length) {
    embed.addFields({
      name: '⚠️ No pude enviarles mensaje privado',
      value: `${lista(sinMD)}\nPulsen **📩 Ver mi palabra**: se la muestro aquí y solo la ven ustedes.`,
    });
  }

  return {
    content: `📢 ${lista(ids)} ¡a jugar!`,
    embeds: [embed],
    components: controlesPistas(partida),
    allowedMentions: { users: ids },
  };
}

/** Mensaje privado con el rol (también sirve para el botón "Ver mi palabra"). */
function rol(partida, userId, nombreServidor) {
  const r = partida.rol(userId);
  if (!r) return { content: 'No estás jugando en esta ronda.' };

  let embed;
  if (r.impostor) {
    let texto =
      'No conoces la palabra secreta. 🤫\n' +
      'Escucha las pistas de los demás y finge que la sabes.\n\n' +
      'Si te descubren, tendrás **una última oportunidad** para adivinar la palabra y ganar igual.';
    if (partida.opciones.pista) texto += `\n\n💡 **Pista:** la categoría es **${r.categoria}**.`;
    if (partida.impostores.size > 1) texto += `\n\n👥 En esta ronda hay **${partida.impostores.size} impostores**.`;
    embed = new EmbedBuilder().setColor(COLOR.impostor).setTitle('🔴 ¡ERES EL IMPOSTOR!').setDescription(texto);
  } else {
    embed = new EmbedBuilder()
      .setColor(COLOR.inocente)
      .setTitle(`🟢 Tu palabra es: ${r.palabra.toUpperCase()}`)
      .setDescription(
        `🗂️ Categoría: **${r.categoria}**\n\n` +
          'No la digas en voz alta. 🤫\n' +
          'Cuando sea tu turno, di **una palabra** relacionada: ni muy obvia (el impostor la adivinaría) ' +
          'ni muy rara (sospecharán de ti).',
      );
  }
  if (nombreServidor) embed.setFooter({ text: `Servidor: ${nombreServidor}` });
  return { embeds: [embed] };
}

// ───────────────────────── Turnos para dar pistas ─────────────────────────

function turno(partida, t) {
  const vuelta = t.vuelta > 1 ? ` · vuelta ${t.vuelta}` : '';
  if (t.fin) {
    return {
      content:
        `✅ **¡Ya hablaron todos${vuelta}!** Debatan quién parece no conocer la palabra.\n` +
        'Cuando estén listos, el anfitrión abre la votación (o pulsa 🎤 **Otra vuelta** para más pistas).',
      components: controlesPistas(partida),
      allowedMentions: SIN_MENCIONES,
    };
  }
  return {
    content:
      `🎤 **Turno ${t.numero}/${t.total}${vuelta}** — ${mencion(t.id)}, di **una palabra** relacionada con la secreta.\n` +
      (t.siguienteId ? `⏭️ Después: ${mencion(t.siguienteId)}` : '⏭️ Eres el último en hablar.') +
      '\n*Cuando termines, pulsa 🎤 Siguiente turno.*',
    components: controlesPistas(partida),
    allowedMentions: { users: [t.id] },
  };
}

// ───────────────────────── Votación ─────────────────────────

function votacion(partida, cierraEn) {
  const embed = new EmbedBuilder()
    .setColor(COLOR.voto)
    .setTitle(partida.desempate ? '⚖️ ¡Empate! Votación de desempate' : '🗳️ ¿Quién es el impostor?')
    .setDescription(
      (partida.desempate ? `Solo se puede votar entre: ${lista(partida.candidatos)}\n\n` : '') +
        'Toca el nombre de quien creas que es el impostor. Tu voto es **secreto** y puedes cambiarlo hasta que cierre.\n\n' +
        `🧮 Votos: **${partida.votos.size}/${partida.vivos.size}**\n` +
        `⏱️ Cierra <t:${Math.floor(cierraEn / 1000)}:R>`,
    );

  const botones = partida.candidatos.map((id) =>
    boton(partida, 'voto', recortar(partida.jugadores.get(id) ?? 'Jugador', 80), ButtonStyle.Secondary, '👤', id),
  );
  const filas = enFilas(botones);
  filas.push(enFilas([boton(partida, 'cerrar', 'Cerrar votación', ButtonStyle.Danger, '⏹️')])[0]);

  return { embeds: [embed], components: filas, allowedMentions: SIN_MENCIONES };
}

function resultadoVotacion(partida, res, { desempate }) {
  const lineas = res.conteo.map(
    ({ id, votos }) => `${mencion(id)} — **${votos}** voto${votos === 1 ? '' : 's'} ${'🟥'.repeat(Math.min(votos, 15))}`,
  );
  let final;
  if (res.tipo === 'empate') final = `⚖️ Empate entre ${lista(res.empatados)}. ¡Hay que desempatar!`;
  else if (res.id) final = `🚪 Expulsado: ${mencion(res.id)}`;
  else if (res.empatados) final = '⚖️ Empate otra vez: nadie es expulsado.';
  else final = '🦗 Nadie votó.';

  const embed = new EmbedBuilder()
    .setColor(COLOR.neutro)
    .setTitle(desempate ? '⚖️ Desempate cerrado' : '🗳️ Votación cerrada')
    .setDescription(`${lineas.join('\n')}\n\n${final}`);
  return { embeds: [embed], components: [], allowedMentions: SIN_MENCIONES };
}

// ───────────────────────── Adivinanza del impostor ─────────────────────────

function adivinanza(partida, impostorId, cierraEn) {
  const embed = new EmbedBuilder()
    .setColor(COLOR.impostor)
    .setTitle('🔴 ¡Atraparon a un impostor!')
    .setDescription(
      `${mencion(impostorId)} **era impostor**.\n\n` +
        `Pero todavía puede ganar: tiene hasta <t:${Math.floor(cierraEn / 1000)}:R> para adivinar la palabra secreta. 🎯`,
    );
  return {
    content: `${mencion(impostorId)} ¡es tu última oportunidad!`,
    embeds: [embed],
    components: enFilas([boton(partida, 'adivinar', 'Adivinar la palabra', ButtonStyle.Primary, '🎯')]),
    allowedMentions: { users: [impostorId] },
  };
}

function adivinanzaCerrada(partida, impostorId, { expiro }) {
  const embed = new EmbedBuilder()
    .setColor(COLOR.neutro)
    .setTitle('🔴 ¡Atraparon a un impostor!')
    .setDescription(
      `${mencion(impostorId)} **era impostor**.\n\n` + (expiro ? '⏰ Se le acabó el tiempo para adivinar.' : '✍️ Ya respondió.'),
    );
  return { content: '', embeds: [embed], components: [], allowedMentions: SIN_MENCIONES };
}

function modalAdivinanza(partida) {
  return new ModalBuilder()
    .setCustomId(cid(partida, 'modal'))
    .setTitle('🎯 ¿Cuál es la palabra secreta?')
    .addLabelComponents(
      new LabelBuilder()
        .setLabel('Escribe la palabra')
        .setDescription('No importan las mayúsculas ni las tildes.')
        .setTextInputComponent(
          new TextInputBuilder()
            .setCustomId('palabra')
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(60)
            .setPlaceholder('Ej: playa'),
        ),
    );
}

/** El impostor falló pero quedan más impostores: otra ronda de pistas. */
function sigueJuego(partida, { impostorId, intento, quedan }) {
  const dijo = intento == null ? `${mencion(impostorId)} no respondió a tiempo.` : `${mencion(impostorId)} dijo **"${textoUsuario(intento)}"**… y no es la palabra. ❌`;
  const embed = new EmbedBuilder()
    .setColor(COLOR.aviso)
    .setTitle('😈 ¡Todavía hay impostores!')
    .setDescription(
      `${dijo}\n\n` +
        `🔴 Pero aún queda${quedan > 1 ? 'n' : ''} **${quedan} impostor${quedan > 1 ? 'es' : ''}** entre ustedes.\n\n` +
        `Hagan otra ronda de pistas en este orden:\n${listaOrden(partida.orden)}`,
    );
  return { embeds: [embed], components: controlesPistas(partida), allowedMentions: SIN_MENCIONES };
}

// ───────────────────────── Final de ronda ─────────────────────────

function textoMotivo(partida) {
  const r = partida.resultado;
  const varios = partida.impostores.size > 1;
  const intento = partida.ultimoIntento;
  switch (r.motivo) {
    case 'inocente_expulsado':
      return `Expulsaron a ${mencion(r.expulsadoId)}, que era **inocente**. 😬`;
    case 'empate':
      return 'Hubo empate otra vez y nadie fue expulsado.';
    case 'sin_votos':
      return 'Nadie votó a tiempo. 🦗';
    case 'adivino':
      return `${mencion(r.adivinoId)} fue descubierto, pero **adivinó la palabra** ("${textoUsuario(intento?.intento)}"). 🧠`;
    case 'descubiertos': {
      const detalle = intento?.intento == null ? 'no respondió a tiempo' : `dijo "${textoUsuario(intento.intento)}"`;
      return varios
        ? `¡Descubrieron a todos los impostores! El último ${detalle}.`
        : `¡Descubrieron al impostor! Intentó adivinar y ${detalle}. ❌`;
    }
    case 'revelada':
      return 'El anfitrión reveló la ronda sin votar. Nadie suma puntos.';
    case 'cancelada':
      return 'La partida se canceló. Nadie suma puntos.';
    default:
      return '—';
  }
}

function final(partida) {
  const r = partida.resultado;
  const impostores = [...partida.impostores];
  const varios = impostores.length > 1;

  let titulo;
  let color;
  if (r.ganador === 'inocentes') {
    titulo = '🟢 ¡Ganan los inocentes!';
    color = COLOR.inocente;
  } else if (r.ganador === 'impostores') {
    titulo = varios ? '🔴 ¡Ganan los impostores!' : '🔴 ¡Gana el impostor!';
    color = COLOR.impostor;
  } else if (r.motivo === 'cancelada') {
    titulo = '🛑 Partida cancelada';
    color = COLOR.neutro;
  } else {
    titulo = '🎭 Ronda revelada';
    color = COLOR.neutro;
  }

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(titulo)
    .addFields(
      { name: '🔤 La palabra era', value: `**${partida.palabra}** (${partida.categoria})`, inline: true },
      { name: varios ? '🔴 Los impostores eran' : '🔴 El impostor era', value: lista(impostores), inline: true },
      { name: '📖 Qué pasó', value: textoMotivo(partida) },
    );

  if (r.puntos.size) {
    const porValor = new Map();
    for (const [id, p] of r.puntos) porValor.set(p, [...(porValor.get(p) ?? []), id]);
    const lineas = [...porValor.entries()].map(([p, ids]) => `**+${p}** → ${lista(ids)}`);
    embed.addFields({ name: '⭐ Puntos', value: lineas.join('\n') });
  }

  const components =
    r.motivo === 'cancelada'
      ? []
      : enFilas([
          boton(partida, 'otra', 'Otra ronda', ButtonStyle.Success, '🔁'),
          boton(partida, 'marcador', 'Marcador', ButtonStyle.Secondary, '🏆'),
          boton(partida, 'fin', 'Terminar', ButtonStyle.Danger, '🏁'),
        ]);

  return { content: '', embeds: [embed], components, allowedMentions: SIN_MENCIONES };
}

// ───────────────────────── Otros ─────────────────────────

function marcador(tabla, titulo = '🏆 Marcador') {
  const medallas = ['🥇', '🥈', '🥉'];
  const lineas = tabla
    .slice(0, 20)
    .map(({ id, puntos }, i) => `${medallas[i] ?? `**${i + 1}.**`} ${mencion(id)} — **${puntos}** punto${puntos === 1 ? '' : 's'}`);
  const embed = new EmbedBuilder()
    .setColor(COLOR.oro)
    .setTitle(titulo)
    .setDescription(lineas.length ? lineas.join('\n') : 'Todavía nadie tiene puntos. ¡A jugar! 🎮')
    .setFooter({
      text: `Inocentes ganan: +${PUNTOS.inocentes} c/u · Impostor no descubierto: +${PUNTOS.impostorGana} · Impostor que adivina: +${PUNTOS.impostorAdivina}`,
    });
  return { embeds: [embed], allowedMentions: SIN_MENCIONES };
}

function reglas() {
  const embed = new EmbedBuilder()
    .setColor(COLOR.info)
    .setTitle('📖 Cómo se juega al Impostor')
    .setDescription(
      'Todos reciben por mensaje privado **la misma palabra secreta**… menos el **impostor**, que no la conoce.\n\n' +
        '**1.** Entren a un canal de voz y alguien usa `/impostor iniciar`.\n' +
        '**2.** Con **🎤 Siguiente turno** el bot anuncia a quién le toca: cada uno dice **una palabra** relacionada con la secreta.\n' +
        '**3.** Debaten y el anfitrión abre la **votación**.\n' +
        '**4.** Si expulsan a un **inocente** (o hay empate dos veces) → gana el impostor.\n' +
        '**5.** Si expulsan al **impostor**, tiene una última oportunidad: si **adivina la palabra** gana igual; si no, ganan los inocentes.\n\n' +
        'Con varios impostores, hay que atraparlos a todos (cada uno puede intentar adivinar).',
    )
    .addFields({
      name: '⭐ Puntos',
      value:
        `Inocentes ganan: **+${PUNTOS.inocentes}** cada uno\n` +
        `Impostor no descubierto: **+${PUNTOS.impostorGana}**\n` +
        `Impostor descubierto que adivina: **+${PUNTOS.impostorAdivina}**`,
    });
  return { embeds: [embed] };
}

function listaCategorias() {
  const lineas = Object.entries(PALABRAS).map(([cat, palabras]) => `• **${cat}** — ${palabras.length} palabras`);
  const embed = new EmbedBuilder()
    .setColor(COLOR.info)
    .setTitle('🗂️ Categorías')
    .setDescription(lineas.join('\n'))
    .setFooter({ text: 'Puedes agregar palabras editando src/palabras.json' });
  return { embeds: [embed] };
}

module.exports = {
  efimero,
  soloVerRol,
  inicio,
  rol,
  turno,
  votacion,
  resultadoVotacion,
  adivinanza,
  adivinanzaCerrada,
  modalAdivinanza,
  sigueJuego,
  final,
  marcador,
  reglas,
  listaCategorias,
};
