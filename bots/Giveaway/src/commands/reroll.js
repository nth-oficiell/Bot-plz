const { SlashCommandBuilder, PermissionsBitField, MessageFlags } = require("discord.js");
const { note } = require("../utils/v2");

const MESSAGES = {
    congrat: `Bien joué {winners} ! Après un reroll vous avez gagné **{this.prize}** !`,
    error: "Il n'y a pas assez de participants pour faire un reroll"
};

function errorMessage(err, id) {
    const t = String(typeof err === "string" ? err : err?.message || err || "");
    if (/No giveaway found/i.test(t)) return `Aucun giveaway trouvé avec l'ID \`${id}\`.`;
    if (/is not ended/i.test(t)) return "Ce giveaway n'est pas encore terminé.";
    if (/cannot get rerolled/i.test(t)) return "Un giveaway de type drop ne peut pas être reroll.";
    if (/Try later/i.test(t)) return "Discord est occupé, réessayez dans un instant.";
    return t || "Une erreur est survenue.";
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
        if (!args[0]) return message.channel.send(note("Veuillez indiquer l'ID du giveaway à reroll."));
        const id = args[0];

        return client.giveawaysManager.reroll(id, { messages: MESSAGES })
            .then(winners => message.channel.send(note(winners?.length
                ? `Reroll effectué pour le giveaway \`${id}\`.`
                : `Reroll effectué pour le giveaway \`${id}\`, mais aucun nouveau gagnant n'a pu être choisi.`)))
            .catch(err => message.channel.send(note(errorMessage(err, id))));
    },
    async executeSlash(client, interaction) {
        const id = interaction.options.getString('id');
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        try {
            const winners = await client.giveawaysManager.reroll(id, { messages: MESSAGES });
            return interaction.editReply(note(winners?.length
                ? `Reroll effectué pour le giveaway \`${id}\`.`
                : `Reroll effectué pour le giveaway \`${id}\`, mais aucun nouveau gagnant n'a pu être choisi.`));
        } catch (err) {
            return interaction.editReply(note(errorMessage(err, id)));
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
