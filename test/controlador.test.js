// Simula Discord (servidor, canal de voz, mensajes privados, botones) para probar partidas completas sin conectarse.

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

process.env.ARCHIVO_PUNTOS = path.join(os.tmpdir(), `impostor-test-${process.pid}.json`);

const test = require('node:test');
const assert = require('node:assert/strict');
const { manejar } = require('../src/controlador');
const { definicion } = require('../src/comandos');

test.after(() => fs.rmSync(process.env.ARCHIVO_PUNTOS, { force: true }));

// ───── utilidades de inspección ─────
const titulo = (p) => p?.embeds?.[0]?.data?.title;
const descripcion = (p) => p?.embeds?.[0]?.data?.description ?? '';
const campos = (p) => (p?.embeds?.[0]?.data?.fields ?? []).map((f) => `${f.name}: ${f.value}`).join('\n');
const botones = (p) => (p?.components ?? []).flatMap((fila) => fila.components.map((b) => b.data.custom_id));
const esEfimero = (p) => p?.flags === 64;

/** Fuerza la validación de los builders de discord.js (largos, campos obligatorios…). */
function validar(p) {
  for (const e of p?.embeds ?? []) if (e.toJSON) e.toJSON();
  for (const c of p?.components ?? []) if (c.toJSON) c.toJSON();
}

let contadorMensajes = 0;
function mensaje(payload) {
  const m = {
    id: `m${++contadorMensajes}`,
    payload,
    ediciones: [],
    async edit(p) {
      validar(p);
      m.ediciones.push(p);
      m.payload = { ...m.payload, ...p };
      return m;
    },
  };
  return m;
}

let contador = 0;
function crearMundo(n, { bloqueados = [] } = {}) {
  const guild = { id: `g${++contador}`, name: 'Servidor de prueba' };
  const voz = { id: 'voz', guild };
  const miembros = new Map();
  for (let k = 1; k <= n; k++) {
    miembros.set(`u${k}`, { id: `u${k}`, displayName: `Jugador ${k}`, user: { bot: false }, voice: { channel: voz } });
  }
  miembros.set('bot', { id: 'bot', displayName: 'Otro bot', user: { bot: true }, voice: { channel: voz } });
  guild.voiceStates = {
    cache: new Map([...miembros.values()].map((m) => [m.id, { id: m.id, channelId: 'voz', member: m }])),
  };
  miembros.set('fuera', { id: 'fuera', displayName: 'Fuera', user: { bot: false }, voice: { channel: null } });
  guild.members = { fetch: async (id) => miembros.get(id) };

  const canalEnviados = [];
  const canal = {
    async send(p) {
      validar(p);
      const m = mensaje(p);
      canalEnviados.push(m);
      return m;
    },
  };
  guild.channels = { cache: new Map([['voz', voz], ['txt', canal]]), fetch: async (id) => guild.channels.cache.get(id) };

  const dms = [];
  guild.client = {
    users: {
      async send(id, p) {
        if (bloqueados.includes(id)) throw new Error('Cannot send messages to this user');
        validar(p);
        dms.push({ id, p });
      },
    },
  };
  return { guild, miembros, dms, canalEnviados };
}

function interaccion(mundo, userId, { tipo, customId, sub, opciones = {}, valor, admin = false, en }) {
  const registro = [];
  const anotar = (t, p) => {
    validar(p);
    const m = mensaje(p);
    registro.push({ tipo: t, p, m });
    return m;
  };
  const i = {
    guild: mundo.guild,
    guildId: mundo.guild.id,
    channelId: 'txt',
    user: { id: userId },
    member: mundo.miembros.get(userId),
    memberPermissions: { has: () => admin },
    commandName: 'impostor',
    customId,
    message: en, // mensaje en el que se pulsó el botón
    replied: false,
    deferred: false,
    registro,
    inGuild: () => true,
    isChatInputCommand: () => tipo === 'comando',
    isButton: () => tipo === 'boton',
    isModalSubmit: () => tipo === 'modal',
    options: {
      getSubcommand: () => sub,
      getInteger: (k) => opciones[k] ?? null,
      getString: (k) => opciones[k] ?? null,
      getBoolean: (k) => opciones[k] ?? null,
    },
    fields: { getTextInputValue: () => valor },
    async reply(p) {
      if (i.replied || i.deferred) throw new Error('Ya se respondió a esta interacción');
      i.replied = true;
      i._ultimo = anotar('reply', p);
    },
    async fetchReply() {
      return i._ultimo;
    },
    async deferReply() {
      i.deferred = true;
      registro.push({ tipo: 'deferReply' });
    },
    async deferUpdate() {
      i.deferred = true;
      registro.push({ tipo: 'deferUpdate' });
    },
    async editReply(p) {
      return anotar('editReply', p);
    },
    async update(p) {
      if (i.replied || i.deferred) throw new Error('Ya se respondió a esta interacción');
      i.replied = true;
      anotar('update', p);
    },
    async followUp(p) {
      return anotar('followUp', p);
    },
    async showModal(modal) {
      modal.toJSON();
      i.replied = true;
      registro.push({ tipo: 'modal', p: modal });
    },
  };
  return i;
}

/** Atajo: ejecuta una interacción y la devuelve. */
async function hacer(mundo, userId, opciones) {
  const i = interaccion(mundo, userId, opciones);
  await manejar(i);
  return i;
}
const comando = (mundo, userId, sub, opciones, extra) => hacer(mundo, userId, { tipo: 'comando', sub, opciones, ...extra });
const pulsar = (mundo, userId, customId, extra) => hacer(mundo, userId, { tipo: 'boton', customId, ...extra });
const efimeros = (i) => i.registro.filter((r) => esEfimero(r.p)).map((r) => r.p.content ?? titulo(r.p));
const publicados = (i) => i.registro.filter((r) => r.p && !esEfimero(r.p) && r.tipo !== 'update');

async function iniciar(mundo, opciones = {}) {
  const ini = await comando(mundo, 'u1', 'iniciar', opciones);
  const registroInicio = ini.registro.find((r) => r.tipo === 'editReply');
  assert.ok(registroInicio, `no se publicó el inicio: ${JSON.stringify(efimeros(ini))}`);
  const inicio = registroInicio.p;
  const pid = botones(inicio)[0].split(':')[1];
  const impostores = mundo.dms.filter((d) => titulo(d.p) === '🔴 ¡ERES EL IMPOSTOR!').map((d) => d.id);
  const inocentes = mundo.dms.filter((d) => !impostores.includes(d.id)).map((d) => d.id);
  return { ini, inicio, msgInicio: registroInicio.m, pid, impostores, inocentes };
}

// ───── pruebas ─────

test('la definición del comando es válida', () => {
  const json = definicion.toJSON();
  assert.equal(json.name, 'impostor');
  assert.equal(json.options.length, 6);
});

test('partida completa: atrapan al impostor, falla y ganan los inocentes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const mundo = crearMundo(4);
  const { inicio, msgInicio, pid, impostores, inocentes } = await iniciar(mundo);

  // Mensajes privados: 4 (el bot que está en el canal no juega), 1 impostor, el resto con la misma palabra.
  assert.equal(mundo.dms.length, 4);
  assert.equal(impostores.length, 1);
  const palabras = new Set(inocentes.map((id) => titulo(mundo.dms.find((d) => d.id === id).p)));
  assert.equal(palabras.size, 1);
  const palabra = [...palabras][0].replace('🟢 Tu palabra es: ', '');
  assert.equal(titulo(inicio), '🕵️ Nueva partida de Impostor');
  assert.deepEqual(botones(inicio).map((b) => b.split(':')[2]), ['turno', 'votar', 'rol', 'revelar', 'cancelar']);

  // Ver mi palabra (efímero)
  const verRol = await pulsar(mundo, inocentes[0], `imp:${pid}:rol`);
  assert.equal(titulo(verRol.registro[0].p), `🟢 Tu palabra es: ${palabra}`);
  assert.ok(esEfimero(verRol.registro[0].p));

  // Alguien que no es el anfitrión no puede abrir la votación
  const intruso = await pulsar(mundo, 'u2', `imp:${pid}:votar`);
  assert.match(efimeros(intruso)[0], /Solo el anfitrión/);

  // Abrir votación
  const abrir = await pulsar(mundo, 'u1', `imp:${pid}:votar`, { en: msgInicio });
  assert.deepEqual(botones(abrir.registro.find((r) => r.tipo === 'update').p).map((b) => b.split(':')[2]), ['rol']);
  const votacion = abrir.registro.find((r) => r.tipo === 'followUp');
  assert.equal(titulo(votacion.p), '🗳️ ¿Quién es el impostor?');
  assert.equal(botones(votacion.p).filter((b) => b.includes(':voto:')).length, 4);

  // No se puede votar a uno mismo
  const auto = await pulsar(mundo, inocentes[0], `imp:${pid}:voto:${inocentes[0]}`);
  assert.match(efimeros(auto)[0], /a ti mismo/);

  // Votan los inocentes al impostor (uno cambia su voto en el camino)
  await pulsar(mundo, inocentes[0], `imp:${pid}:voto:${inocentes[1]}`);
  const cambio = await pulsar(mundo, inocentes[0], `imp:${pid}:voto:${impostores[0]}`);
  assert.match(efimeros(cambio)[0], /Cambiaste tu voto/);
  assert.match(descripcion(cambio.registro.find((r) => r.tipo === 'update').p), /Votos: \*\*1\/4\*\*/);
  await pulsar(mundo, inocentes[1], `imp:${pid}:voto:${impostores[0]}`);
  await pulsar(mundo, inocentes[2], `imp:${pid}:voto:${impostores[0]}`);
  const ultimo = await pulsar(mundo, impostores[0], `imp:${pid}:voto:${inocentes[0]}`);

  // Todos votaron → se cierra sola y el impostor tiene que adivinar
  assert.equal(titulo(votacion.m.ediciones.at(-1)), '🗳️ Votación cerrada');
  assert.match(descripcion(votacion.m.ediciones.at(-1)), new RegExp(`Expulsado: <@${impostores[0]}>`));
  const adiv = publicados(ultimo).find((r) => titulo(r.p) === '🔴 ¡Atraparon a un impostor!');
  assert.ok(adiv);

  const otro = await pulsar(mundo, inocentes[0], `imp:${pid}:adivinar`);
  assert.match(efimeros(otro)[0], /Solo <@/);
  const boton = await pulsar(mundo, impostores[0], `imp:${pid}:adivinar`);
  assert.equal(boton.registro[0].tipo, 'modal');

  const respuesta = await hacer(mundo, impostores[0], { tipo: 'modal', customId: `imp:${pid}:modal`, valor: 'definitivamente-no' });
  const final = publicados(respuesta)[0].p;
  assert.equal(titulo(final), '🟢 ¡Ganan los inocentes!');
  assert.match(campos(final), new RegExp(palabra, 'i'));
  assert.match(campos(final), /\+1/);
  assert.equal(titulo(adiv.m.ediciones.at(-1)), '🔴 ¡Atraparon a un impostor!');
  assert.deepEqual(adiv.m.ediciones.at(-1).components, []);

  // Marcador
  const marcador = await comando(mundo, 'u2', 'puntos');
  for (const id of inocentes) assert.match(descripcion(marcador.registro[0].p), new RegExp(`<@${id}> — \\*\\*1\\*\\* punto`));
  assert.doesNotMatch(descripcion(marcador.registro[0].p), new RegExp(`<@${impostores[0]}>`));

  // Otra ronda: vuelve a repartir
  const otra = await pulsar(mundo, 'u1', botones(final).find((b) => b.endsWith(':otra')));
  const nuevoInicio = publicados(otra).find((r) => titulo(r.p) === '🕵️ Nueva partida de Impostor');
  assert.ok(nuevoInicio, JSON.stringify(efimeros(otra)));
  assert.equal(mundo.dms.length, 8);
  const nuevoPid = botones(nuevoInicio.p)[0].split(':')[1];
  assert.notEqual(nuevoPid, pid);

  // Los botones viejos ya no sirven
  const viejo = await pulsar(mundo, 'u1', `imp:${pid}:votar`);
  assert.match(efimeros(viejo)[0], /ya no está activa/);

  // Terminar desde el comando
  const fin = await comando(mundo, 'u1', 'terminar');
  assert.equal(titulo(fin.registro[0].p), '🛑 Partida cancelada');
});

test('turnos: el bot anuncia a quién le toca y los controles bajan al último mensaje', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const mundo = crearMundo(4);
  const { msgInicio, pid } = await iniciar(mundo);
  const accion = (p, a) => botones(p).find((b) => b.split(':')[2] === a);

  // Solo el anfitrión puede empezar los turnos
  const intruso = await pulsar(mundo, 'u2', `imp:${pid}:turno`, { en: msgInicio });
  assert.match(efimeros(intruso)[0], /Solo el anfitrión puede empezar/);

  let actual = await pulsar(mundo, 'u1', `imp:${pid}:turno`, { en: msgInicio });
  // El mensaje de inicio se queda solo con "Ver mi palabra"
  assert.deepEqual(botones(actual.registro.find((r) => r.tipo === 'update').p).map((b) => b.split(':')[2]), ['rol']);

  const anunciados = [];
  for (let n = 1; n <= 4; n++) {
    const msg = actual.registro.find((r) => r.tipo === 'followUp');
    const match = msg.p.content.match(/Turno (\d)\/4\*\* — <@(\w+)>/);
    assert.ok(match, msg.p.content);
    assert.equal(Number(match[1]), n);
    anunciados.push(match[2]);
    assert.deepEqual(msg.p.allowedMentions, { users: [match[2]] }); // solo menciona a quien le toca

    // Otra persona (que no es el anfitrión) no puede pasar el turno ajeno
    const otro = ['u2', 'u3', 'u4'].find((id) => id !== match[2]);
    const ajeno = await pulsar(mundo, otro, accion(msg.p, 'turno'), { en: msg.m });
    assert.match(efimeros(ajeno)[0], /Ahora está hablando/);

    // Quien habla pasa el turno; su mensaje se queda sin botones
    actual = await pulsar(mundo, match[2], accion(msg.p, 'turno'), { en: msg.m });
    assert.deepEqual(actual.registro.find((r) => r.tipo === 'update').p.components, []);
  }
  assert.equal(new Set(anunciados).size, 4);

  const fin = actual.registro.find((r) => r.tipo === 'followUp');
  assert.match(fin.p.content, /Ya hablaron todos/);
  assert.equal(botones(fin.p).length, 5);
  assert.equal(fin.p.components[0].components[0].data.label, 'Otra vuelta');

  // Se puede abrir la votación desde el último mensaje
  const votar = await pulsar(mundo, 'u1', accion(fin.p, 'votar'), { en: fin.m });
  assert.equal(titulo(votar.registro.find((r) => r.tipo === 'followUp').p), '🗳️ ¿Quién es el impostor?');
  await comando(mundo, 'u1', 'terminar');
});

test('si el impostor adivina la palabra, gana igual (+2)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const mundo = crearMundo(3);
  const { pid, impostores, inocentes } = await iniciar(mundo);
  const palabra = titulo(mundo.dms.find((d) => d.id === inocentes[0]).p).replace('🟢 Tu palabra es: ', '');

  await pulsar(mundo, 'u1', `imp:${pid}:votar`);
  await pulsar(mundo, inocentes[0], `imp:${pid}:voto:${impostores[0]}`);
  await pulsar(mundo, inocentes[1], `imp:${pid}:voto:${impostores[0]}`);
  await pulsar(mundo, impostores[0], `imp:${pid}:voto:${inocentes[0]}`);
  const r = await hacer(mundo, impostores[0], { tipo: 'modal', customId: `imp:${pid}:modal`, valor: ` la ${palabra.toLowerCase()} ` });
  const final = publicados(r)[0].p;
  assert.equal(titulo(final), '🔴 ¡Gana el impostor!');
  assert.match(campos(final), /\*\*\+2\*\*/);
});

test('expulsan a un inocente → gana el impostor', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const mundo = crearMundo(4);
  const { pid, impostores, inocentes } = await iniciar(mundo);
  await pulsar(mundo, 'u1', `imp:${pid}:votar`);
  await pulsar(mundo, impostores[0], `imp:${pid}:voto:${inocentes[0]}`);
  await pulsar(mundo, inocentes[1], `imp:${pid}:voto:${inocentes[0]}`);
  // El anfitrión cierra antes de que voten todos
  const cerrar = await pulsar(mundo, 'u1', `imp:${pid}:cerrar`);
  const final = publicados(cerrar).find((r) => r.p.embeds)?.p;
  assert.equal(titulo(final), '🔴 ¡Gana el impostor!');
  assert.match(campos(final), /era \*\*inocente\*\*/);
});

test('empate → desempate → se acaba el tiempo sin votos', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const mundo = crearMundo(4);
  const { pid, inocentes, impostores } = await iniciar(mundo);
  await pulsar(mundo, 'u1', `imp:${pid}:votar`);
  await pulsar(mundo, inocentes[0], `imp:${pid}:voto:${inocentes[1]}`);
  await pulsar(mundo, inocentes[1], `imp:${pid}:voto:${inocentes[0]}`);
  await pulsar(mundo, inocentes[2], `imp:${pid}:voto:${inocentes[1]}`);
  const ultimo = await pulsar(mundo, impostores[0], `imp:${pid}:voto:${inocentes[0]}`);
  const desempate = publicados(ultimo).find((r) => titulo(r.p) === '⚖️ ¡Empate! Votación de desempate');
  assert.ok(desempate, 'debería abrirse un desempate');
  const candidatos = botones(desempate.p).filter((b) => b.includes(':voto:')).map((b) => b.split(':')[3]);
  assert.deepEqual(new Set(candidatos), new Set([inocentes[0], inocentes[1]]));

  // Pasan 90 segundos sin que nadie vote → lo resuelve el temporizador y publica en el canal
  t.mock.timers.tick(90_000);
  for (let k = 0; k < 10; k++) await new Promise((r) => setImmediate(r));
  const final = mundo.canalEnviados.at(-1)?.payload;
  assert.equal(titulo(final), '🔴 ¡Gana el impostor!');
  assert.match(campos(final), /Nadie votó/);
});

test('se acaba el tiempo para adivinar → ganan los inocentes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const mundo = crearMundo(3);
  const { pid, impostores, inocentes } = await iniciar(mundo);
  await pulsar(mundo, 'u1', `imp:${pid}:votar`);
  await pulsar(mundo, inocentes[0], `imp:${pid}:voto:${impostores[0]}`);
  await pulsar(mundo, inocentes[1], `imp:${pid}:voto:${impostores[0]}`);
  await pulsar(mundo, impostores[0], `imp:${pid}:voto:${inocentes[0]}`);

  t.mock.timers.tick(45_000);
  for (let k = 0; k < 10; k++) await new Promise((r) => setImmediate(r));
  assert.equal(titulo(mundo.canalEnviados.at(-1)?.payload), '🟢 ¡Ganan los inocentes!');
  assert.match(campos(mundo.canalEnviados.at(-1).payload), /no respondió a tiempo/);

  const tarde = await hacer(mundo, impostores[0], { tipo: 'modal', customId: `imp:${pid}:modal`, valor: 'algo' });
  assert.match(efimeros(tarde)[0], /Se acabó el tiempo/);
});

test('con 2 impostores el juego sigue hasta atraparlos a todos', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const mundo = crearMundo(5);
  const { pid, impostores, inocentes } = await iniciar(mundo, { impostores: 2 });
  assert.equal(impostores.length, 2);
  assert.match(descripcion(mundo.dms.find((d) => d.id === impostores[0]).p), /2 impostores/);

  await pulsar(mundo, 'u1', `imp:${pid}:votar`);
  for (const id of [...inocentes, impostores[1]]) await pulsar(mundo, id, `imp:${pid}:voto:${impostores[0]}`);
  await pulsar(mundo, impostores[0], `imp:${pid}:voto:${inocentes[0]}`);
  const fallo = await hacer(mundo, impostores[0], { tipo: 'modal', customId: `imp:${pid}:modal`, valor: 'nop' });
  const sigue = publicados(fallo)[0].p;
  assert.equal(titulo(sigue), '😈 ¡Todavía hay impostores!');
  assert.ok(botones(sigue).some((b) => b.endsWith(':votar')));

  await pulsar(mundo, 'u1', `imp:${pid}:votar`);
  const expulsado = await pulsar(mundo, impostores[0], `imp:${pid}:voto:${impostores[1]}`);
  assert.match(efimeros(expulsado)[0], /Fuiste expulsado/);
  for (const id of inocentes) await pulsar(mundo, id, `imp:${pid}:voto:${impostores[1]}`);
  await pulsar(mundo, impostores[1], `imp:${pid}:voto:${inocentes[0]}`);
  const r = await hacer(mundo, impostores[1], { tipo: 'modal', customId: `imp:${pid}:modal`, valor: 'tampoco' });
  assert.equal(titulo(publicados(r)[0].p), '🟢 ¡Ganan los inocentes!');
});

test('avisa a quien tiene los mensajes privados cerrados y puede ver su palabra con el botón', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const mundo = crearMundo(3, { bloqueados: ['u3'] });
  const { inicio, pid } = await iniciar(mundo);
  assert.match(campos(inicio), /No pude enviarles mensaje privado: <@u3>/);
  const ver = await pulsar(mundo, 'u3', `imp:${pid}:rol`);
  assert.ok(esEfimero(ver.registro[0].p));
  assert.match(titulo(ver.registro[0].p), /Tu palabra es|ERES EL IMPOSTOR/);
  await comando(mundo, 'u1', 'terminar');
});

test('errores al iniciar: fuera de voz, pocos jugadores, partida ya en curso', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fuera = await comando(crearMundo(3), 'fuera', 'iniciar');
  assert.match(efimeros(fuera)[0], /canal de voz/);

  const pocos = await comando(crearMundo(2), 'u1', 'iniciar');
  assert.match(efimeros(pocos)[0], /al menos 3/);

  const demasiados = await comando(crearMundo(4), 'u1', 'iniciar', { impostores: 2 });
  assert.match(efimeros(demasiados)[0], /máximo 1 impostor/);

  const mundo = crearMundo(3);
  await iniciar(mundo);
  const doble = await comando(mundo, 'u2', 'iniciar');
  assert.match(efimeros(doble)[0], /Ya hay una partida/);
  const noAnfitrion = await comando(mundo, 'u2', 'terminar');
  assert.match(efimeros(noAnfitrion)[0], /Solo el anfitrión/);
  const admin = await comando(mundo, 'u2', 'terminar', {}, { admin: true });
  assert.equal(titulo(admin.registro[0].p), '🛑 Partida cancelada');
});

test('revelar, reglas, categorías y reinicio de puntos', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const mundo = crearMundo(3);
  const { pid } = await iniciar(mundo, { categoria: 'Animales', pista: true });
  const imp = mundo.dms.find((d) => titulo(d.p) === '🔴 ¡ERES EL IMPOSTOR!');
  assert.match(descripcion(imp.p), /categoría es \*\*Animales\*\*/);

  const revelar = await pulsar(mundo, 'u1', `imp:${pid}:revelar`);
  const final = publicados(revelar).find((r) => r.p.embeds).p;
  assert.equal(titulo(final), '🎭 Ronda revelada');
  assert.match(campos(final), /\(Animales\)/);

  const fin = await pulsar(mundo, 'u1', botones(final).find((b) => b.endsWith(':fin')));
  assert.match(titulo(publicados(fin).find((r) => r.p.embeds).p), /Marcador final/);

  assert.ok(esEfimero((await comando(mundo, 'u1', 'reglas')).registro[0].p));
  assert.match(descripcion((await comando(mundo, 'u1', 'categorias')).registro[0].p), /Animales/);
  assert.match(efimeros(await comando(mundo, 'u1', 'reiniciar-puntos'))[0], /administrador/);
  assert.match((await comando(mundo, 'u1', 'reiniciar-puntos', {}, { admin: true })).registro[0].p, /reiniciado/);
});
