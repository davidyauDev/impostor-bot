// Arranque del bot del Impostor.

const { Client, Events, GatewayIntentBits, OAuth2Scopes, PermissionFlagsBits } = require('discord.js');
const { definicion } = require('./comandos');
const controlador = require('./controlador');

const token = process.env.DISCORD_TOKEN?.trim();
if (!token) {
  console.error('❌ Falta el token del bot.');
  console.error('   Abre el archivo .env y pega tu token después de DISCORD_TOKEN=');
  process.exit(1);
}

const client = new Client({
  // Guilds: servidores y canales · GuildVoiceStates: saber quién está en cada canal de voz.
  // Ninguno es "privilegiado", así que no hay que activar nada extra en el portal de Discord.
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
});

async function registrarComandos(guild) {
  try {
    await guild.commands.set([definicion.toJSON()]);
    console.log(`   • /impostor listo en "${guild.name}"`);
  } catch (err) {
    console.error(`   • No pude registrar /impostor en "${guild.name}": ${err.message}`);
  }
}

client.once(Events.ClientReady, async (c) => {
  console.log(`✅ Bot conectado como ${c.user.tag}`);
  const invitacion = c.generateInvite({
    scopes: [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands],
    permissions: [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.EmbedLinks,
      PermissionFlagsBits.ReadMessageHistory,
    ],
  });
  console.log(`🔗 Enlace para invitar el bot a tu servidor:\n   ${invitacion}`);

  if (c.guilds.cache.size === 0) {
    console.log('⚠️  El bot todavía no está en ningún servidor: abre el enlace de arriba para invitarlo.');
  }
  for (const guild of c.guilds.cache.values()) await registrarComandos(guild);
  console.log('🎮 Listo. En Discord, entra a un canal de voz y escribe /impostor iniciar');
});

client.on(Events.GuildCreate, (guild) => {
  console.log(`➕ Me invitaron a "${guild.name}"`);
  registrarComandos(guild);
});

client.on(Events.InteractionCreate, (i) => controlador.manejar(i));

process.on('unhandledRejection', (err) => console.error('Error no manejado:', err));

client.login(token).catch((err) => {
  console.error('❌ No pude conectarme a Discord:', err.message);
  if (/token/i.test(err.message)) console.error('   Revisa que el token del archivo .env esté bien copiado (o genera uno nuevo).');
  process.exit(1);
});
