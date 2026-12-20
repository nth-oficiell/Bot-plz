const { SlashCommandBuilder, PermissionsBitField } = require("discord.js");
const { panel } = require("../utils/v2");
const giveaway = require("../giveaway");

function build(client, guildId, ephemeral) {
    const giveaways = giveaway.listForGuild(guildId, g => !g.ended);
    const body = giveaways.length
        ? giveaways.map((x, i) => {
            const end = x.paused
                ? 'en pause'
                : (Number.isFinite(x.endAt) ? `<t:${Math.floor(x.endAt / 1000)}:R>` : 'en pause');
            return `${i + 1}・[\`${x.prize}\`](${giveaway.link(x)}) (${end})`;
          }).join("\n")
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
    async execute(client, message) {
        return message.channel.send(build(client, message.guild.id, false));
    },
    async executeSlash(client, interaction) {
        return interaction.reply(build(client, interaction.guild.id, true));
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.slashName ?? this.name)
            .setDescription(this.description)
            .setDefaultMemberPermissions(this.permissions.length ? this.permissions[0] : 0)
    }
}
