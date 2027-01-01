const { msg, fail } = require('../src/lib/v2');
const op = require('../src/op');
const wl = require('../src/lib/wl');

module.exports = {
  name: 'messageCreate',
  async execute(message, client) {
    if (!message.inGuild() || message.author.bot) return;
    if (await op.handleMessage(message)) return;
    if (!client.config || !client.commands) return;
    const { prefix, owners } = client.config;
    if (!message.content.startsWith(prefix)) return;

    const args = message.content.slice(prefix.length).trim().split(/ +/);
    const commandName = args.shift().toLowerCase();
    const command = client.commands.get(commandName) || client.commands.find(c => c.aliases && c.aliases.includes(commandName));
    if (!command || !command.execute) return;

    // Accès donné depuis Gestion : les contrôles du bot sont déjà passés.
    const granted = Boolean(client.commandGranted?.(message, command.name));
    const listed = !command.noWhitelist && wl.has(message.guild.id, message.author.id);
    if (!granted && command.botOwnerOnly && !listed && !owners.includes(message.author.id)) return;
    if (!granted && command.guildOwnerOnly && message.guild.ownerId != message.author.id && !owners.includes(message.author.id)) return;

    if (!granted && command.permissions?.length) {
      const perms = message.channel.permissionsFor(message.author) || message.member.permissions;
      if (!perms.has(command.permissions) && !owners.includes(message.author.id)) {
        return message.reply(msg(fail("Vous n'avez pas les permissions nécessaires pour exécuter cette commande."))).catch(() => {});
      }
    }
    if (typeof client.commandGate === 'function' && !(await client.commandGate(message, command.name))) return;
    if (typeof client.supportNotice === 'function') await client.supportNotice(message.author, message.channel);
    try { await command.execute(client, message, args); } catch (e) { console.error(e); }
  },
};
