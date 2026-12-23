const { SlashCommandBuilder, PermissionsBitField, MessageFlags } = require("discord.js");
const { error, success } = require("../utils/v2");
const giveaway = require("../giveaway");

function errorMessage(err, id) {
    const t = String(typeof err === "string" ? err : err?.message || err || "");
    if (/introuvable/i.test(t)) return `Aucun giveaway trouvé avec l'ID \`${id}\`.`;
    return t || "Une erreur est survenue.";
}

function resultText(winners, id) {
    return winners?.length
        ? `Reroll effectué pour le giveaway \`${id}\`.`
        : `Reroll effectué pour le giveaway \`${id}\`, mais aucun nouveau gagnant n'a pu être choisi.`;
}

module.exports = {
    name: "reroll",
    description: "Reroll un giveaway",
    arguments: "[id]",
    aliases: [],
    permissions: [PermissionsBitField.Flags.ManageMessages],
    guildOwnerOnly: false,
    botOwnerOnly: false,
    async execute(client, message, args) {
        if (!args[0]) return message.channel.send(error("Veuillez indiquer l'ID du giveaway à reroll."));
        const id = args[0];
        const gw = giveaway.find(id, message.guild?.id);
        if (!gw) return message.channel.send(error(errorMessage(new Error("Giveaway introuvable."), id)));
        try {
            const winners = await giveaway.reroll(client, gw);
            return message.channel.send(success('Reroll effectué', resultText(winners, id)));
        } catch (err) {
            return message.channel.send(error(errorMessage(err, id)));
        }
    },
    async executeSlash(client, interaction) {
        const id = interaction.options.getString('id');
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const gw = giveaway.find(id, interaction.guildId);
        if (!gw) return interaction.editReply(error(errorMessage(new Error("Giveaway introuvable."), id)));
        try {
            const winners = await giveaway.reroll(client, gw);
            return interaction.editReply(success('Reroll effectué', resultText(winners, id)));
        } catch (err) {
            return interaction.editReply(error(errorMessage(err, id)));
        }
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.slashName ?? this.name)
            .setDescription(this.description)
            .setDefaultMemberPermissions(this.permissions.length ? this.permissions[0] : 0)
            .addStringOption(option =>
                option.setName('id')
                    .setDescription('ID du giveaway à reroll')
                    .setRequired(true)
            )
    }
}
