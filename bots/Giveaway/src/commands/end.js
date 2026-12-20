const { SlashCommandBuilder, PermissionsBitField, MessageFlags } = require("discord.js");
const { note } = require("../utils/v2");

const NO_WINNER = "Il n'y a pas assez de participants pour tirer un gagnant";

function errorMessage(err, id) {
    const t = String(typeof err === "string" ? err : err?.message || err || "");
    if (/No giveaway found/i.test(t)) return `Aucun giveaway trouvé avec l'ID \`${id}\`.`;
    if (/already ended/i.test(t)) return "Ce giveaway est déjà terminé.";
    if (/Try later/i.test(t)) return "Discord est occupé, réessayez dans un instant.";
    return t || "Une erreur est survenue.";
}

module.exports = {
    name: "end",
    description: "Terminer un giveaway",
    arguments: "[id]",
    aliases: [],
    permissions: [PermissionsBitField.Flags.ManageMessages],
    guildOwnerOnly: false,
    botOwnerOnly: false,
    async execute(client, message, args) {
        if (!args[0]) return message.channel.send(note("Veuillez indiquer l'ID du giveaway à terminer."));
        const id = args[0];

        return client.giveawaysManager.end(id, NO_WINNER)
            .then(() => message.channel.send(note(`Giveaway \`${id}\` terminé.`)))
            .catch(err => message.channel.send(note(errorMessage(err, id))));
    },
    async executeSlash(client, interaction) {
        const id = interaction.options.getString('id');
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        try {
            await client.giveawaysManager.end(id, NO_WINNER);
            return interaction.editReply(note(`Giveaway terminé avec l'ID \`${id}\`.`));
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
                    .setDescription('ID du giveaway à terminer')
                    .setRequired(true)
            )
    }
}
