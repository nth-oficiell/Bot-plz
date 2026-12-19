const { SlashCommandBuilder, PermissionsBitField } = require("discord.js");
const { panel } = require("../utils/v2");

function build(client, guildId, ephemeral) {
    const giveaways = [...client.giveawaysManager.giveaways.filter(g => g.guildId === guildId && !g.ended).values()];
    const body = giveaways.length
        ? giveaways.map((x, i) =>
            `${i + 1}・[\`${x.prize}\`](https://discord.com/channels/${x.guildId}/${x.channelId}/${x.messageId}) (<t:${Math.floor(x.endAt / 1000)}:R>)`
          ).join("\n")
        : "Aucun giveaway";
    return panel("Liste des giveaways du serveur", body, { ephemeral });
}

module.exports = {
    name: "list",
    description: "Afficher la liste des giveaways actifs",
    arguments: "",
    aliases: [],
    permissions: [PermissionsBitField.Flags.ManageMessages],
    guildOwnerOnly: false,
    botOwnerOnly: false,
    async execute(client, message, args, db) {
        message.channel.send(build(client, message.guild.id, false));
    },
    async executeSlash(client, interaction, db) {
        interaction.reply(build(client, interaction.guild.id, true));
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.slashName ?? this.name)
            .setDescription(this.description)
            .setDefaultMemberPermissions(this.permissions.length ? this.permissions[0] : 0)
    }
}
