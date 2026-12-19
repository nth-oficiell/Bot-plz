const { msg } = require('./lib/v2');

function wrapSlash(cmd) {
  return {
    get data() { return cmd.data; },
    async execute(i, client) {
      const owners = client.config.owners;
      if (cmd.botOwnerOnly && !owners.includes(i.user.id)) {
        return i.reply(msg("Vous devez etre le proprietaire du bot pour executer cette commande.", { ephemeral: true }));
      }
      if (cmd.guildOwnerOnly && i.guild?.ownerId != i.user.id && !owners.includes(i.user.id)) {
        return i.reply(msg("Vous devez etre le proprietaire du serveur pour executer cette commande.", { ephemeral: true }));
      }
      if (cmd.permissions?.length) {
        const perms = i.channel?.permissionsFor(i.user) || i.member?.permissions;
        if (!perms?.has(cmd.permissions) && !owners.includes(i.user.id)) {
          return i.reply(msg("Vous n'avez pas les permissions necessaires pour executer cette commande.", { ephemeral: true }));
        }
      }
      return cmd.executeSlash(client, i);
    },
  };
}

module.exports = { wrapSlash };
