const { SlashCommandBuilder, PermissionsBitField, MessageFlags } = require("discord.js");
const { note } = require("../utils/v2");

function errorMessage(err, id) {
    const t = String(typeof err === "string" ? err : err?.message || err || "");
    if (/No giveaway found/i.test(t)) return `Aucun giveaway trouvé avec l'ID \`${id}\`.`;
    if (/already paused/i.test(t)) return "Ce giveaway est déjà en pause.";
    if (/already ended/i.test(t)) return "Ce giveaway est déjà terminé.";
    if (/cannot get paused/i.test(t)) return "Un giveaway de type drop ne peut pas être mis en pause.";
    if (/Try later/i.test(t)) return "Discord est occupé, réessayez dans un instant.";
    return t || "Une erreur est survenue.";
}

module.exports = {
    name: "pause",
    description: "Mettre en pause un giveaway",
    arguments: "[id]",
    aliases: [],
    permissions: [PermissionsBitField.Flags.ManageMessages],
    guildOwnerOnly: false,
    botOwnerOnly: false,
    async execute(client, message, args) {
        if (!args[0]) return message.channel.send(note("Veuillez indiquer l'ID du giveaway à mettre en pause."));
        const id = args[0];

        return client.giveawaysManager.pause(id, { infiniteDurationText: "JAMAIS" })
            .then(() => message.channel.send(note(`Le giveaway avec l'ID \`${id}\` a été mis en pause.`)))
            .catch(err => message.channel.send(note(errorMessage(err, id))));
    },
    async executeSlash(client, interaction) {
        const id = interaction.options.getString('id');
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        try {
            await client.giveawaysManager.pause(id, { infiniteDurationText: "JAMAIS" });
            return interaction.editReply(note(`Le giveaway avec l'ID \`${id}\` a été mis en pause.`));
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
                    .setDescription('ID du giveaway à mettre en pause')
                    .setRequired(true)
            )
    }
}
