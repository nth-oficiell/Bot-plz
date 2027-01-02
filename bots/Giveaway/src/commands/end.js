const { SlashCommandBuilder, PermissionsBitField, MessageFlags } = require("discord.js");
const { error, success } = require("../utils/v2");
const giveaway = require("../giveaway");

function errorMessage(err, id) {
    const t = String(typeof err === "string" ? err : err?.message || err || "");
    if (/introuvable/i.test(t)) return `Aucun giveaway trouvé avec l'ID \`${id}\`.`;
    return t || "Une erreur est survenue.";
}

// Dit ce qui aurait surpris : il était en pause, ou son message n’existait plus.
function ended(gw, id, paused) {
    const notes = [paused && 'Il était en pause.', gw.gone && `Son ${gw.gone} avait été supprimé : les gagnants sont dans la liste du site et l’organisateur est prévenu en message privé.`];
    return success('Giveaway terminé', [`Giveaway \`${id}\` terminé.`, ...notes.filter(Boolean)].join('\n'));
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
        if (!args[0]) return message.channel.send(error("Veuillez indiquer l'ID du giveaway à terminer."));
        const id = args[0];
        const gw = giveaway.find(id, message.guild?.id);
        if (!gw) return message.channel.send(error(errorMessage(new Error("Giveaway introuvable."), id)));
        try {
            const paused = gw.paused;
            await giveaway.endGiveaway(client, gw);
            return message.channel.send(ended(gw, id, paused));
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
            const paused = gw.paused;
            await giveaway.endGiveaway(client, gw);
            return interaction.editReply(ended(gw, id, paused));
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
                    .setDescription('ID du giveaway à terminer')
                    .setRequired(true)
            )
    }
}
