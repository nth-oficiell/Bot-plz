const { msg, fail } = require('./lib/v2');
const wl = require('./lib/wl');

function wrapSlash(cmd) {
  return {
    get data() { return cmd.data; },
    async execute(i, client) {
      const owners = client.config.owners;
      const granted = Boolean(globalThis.__glowGranted?.()); // accès donné depuis Gestion
      const listed = !cmd.noWhitelist && wl.has(i.guildId, i.user.id);
      if (!granted && cmd.botOwnerOnly && !listed && !owners.includes(i.user.id)) {
        return i.reply(msg(fail("Vous devez être le propriétaire du bot pour exécuter cette commande."), { ephemeral: true }));
      }
      if (!granted && cmd.guildOwnerOnly && i.guild?.ownerId != i.user.id && !owners.includes(i.user.id)) {
        return i.reply(msg(fail("Vous devez être le propriétaire du serveur pour exécuter cette commande."), { ephemeral: true }));
      }
      if (!granted && cmd.permissions?.length) {
        const perms = i.channel?.permissionsFor(i.user) || i.member?.permissions;
        if (!perms?.has(cmd.permissions) && !owners.includes(i.user.id)) {
          return i.reply(msg(fail("Vous n'avez pas les permissions nécessaires pour exécuter cette commande."), { ephemeral: true }));
        }
      }
      return cmd.executeSlash(client, i);
    },
  };
}

module.exports = { wrapSlash };
