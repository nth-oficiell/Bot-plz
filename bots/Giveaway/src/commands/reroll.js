const { SlashCommandBuilder, PermissionsBitField, MessageFlags } = require("discord.js");
const { error, success } = require("../utils/v2");
const giveaway = require("../giveaway");

function errorMessage(err, id) {
    const t = String(typeof err === "string" ? err : err?.message || err || "");
    if (/introuvable/i.test(t)) return `Aucun giveaway trouvé avec l'ID \`${id}\`.`;
    return t || "Une erreur est survenue.";
}

// Personne à tirer : rien n’a changé, ne pas annoncer un reroll « effectué ».
function result(winners, id) {
    return winners.length
        ? success('Reroll effectué', `Reroll effectué pour le giveaway \`${id}\`.`)
        : error(`Aucun autre participant valide pour le giveaway \`${id}\` : les gagnants ne changent pas.`);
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
            return message.channel.send(result(winners, id));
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
            return interaction.editReply(result(winners, id));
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
