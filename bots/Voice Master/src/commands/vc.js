const { postPanel } = require("../lib/stats");
const { msg, fail } = require("../lib/v2");

module.exports = {
    name: "vc",
    description: "Envoyer le panneau de statistiques du serveur.",
    aliases: [],
    permissions: [],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    hide: true,
    async execute(client, message) {
        await message.guild.members.fetch({ withPresences: true }).catch(() => {});
        try {
            await postPanel(message.channel);
            message.delete().catch(() => {});
        } catch {
            message.channel.send(msg(fail("Impossible d'envoyer le panneau dans ce salon (permissions ?).")));
        }
    }
}
