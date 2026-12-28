const { error } = require('../src/utils/v2');
const op = require('../src/op');
const { guard } = require('../src/guard');

module.exports = {
  name: 'messageCreate',
  async execute(message, client) {
    if (!message.inGuild() || message.author.bot) return;
    if (await op.handleMessage(message)) return;
    if (!client.db) return;

    if (client.db[message.author.id]) {
      const member = message.member || await message.guild.members.fetch(message.author.id).catch(() => null);
      if (member) await guard(client, member, 'message');
      return;
    }

    const { prefix, owners } = client.config;
    if (!message.content.startsWith(prefix)) return;

    const args = message.content.slice(prefix.length).trim().split(/ +/);
    const commandName = args.shift().toLowerCase();
    const command = client.commands.get(commandName) || client.commands.find(c => c.aliases && c.aliases.includes(commandName));
    if (!command || !command.execute) return;

    // Accès donné depuis Gestion : les contrôles du bot sont déjà passés.
    const granted = Boolean(client.commandGranted?.(message, command.name));
    if (!granted && command.botOwnerOnly && !owners.includes(message.author.id)) return;
    if (!granted && command.guildOwnerOnly && message.guild.ownerId != message.author.id && !owners.includes(message.author.id)) return;

    if (!granted && command.permissions?.length) {
      const perms = message.channel.permissionsFor(message.author) || message.member.permissions;
      if (!perms.has(command.permissions) && !owners.includes(message.author.id)) {
        return message.reply(error("Vous n'avez pas les permissions nécessaires pour exécuter cette commande.")).catch(() => {});
      }
    }
    if (typeof client.commandGate === 'function' && !(await client.commandGate(message, command.name))) return;
    if (typeof client.supportNotice === 'function') await client.supportNotice(message.author, message.channel);
    try { await command.execute(client, message, args); } catch (e) { console.error(e); }
  },
};
