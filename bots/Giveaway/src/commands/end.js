const { SlashCommandBuilder, PermissionsBitField } = require("discord.js");
const { note } = require("../utils/v2");

const MESSAGES = {
    congrat: `Bien joué {winners} ! Vous avez gagné **{this.prize}** !`,
    error: "Il n'y a pas assez de participants pour tirer un gagnant"
};

module.exports = {
    name: "end",
    description: "Terminer un giveaway",
    arguments: "[id]",
    aliases: [],
    permissions: [PermissionsBitField.Flags.ManageMessages],
    guildOwnerOnly: false,
    botOwnerOnly: false,
    async execute(client, message, args, db) {
        if (!args[0]) return message.channel.send(note("Veuillez indiquer l'ID du giveaway à terminer."));

        client.giveawaysManager.end(args[0], { messages: MESSAGES })
            .catch(() => message.channel.send(note(`Aucun giveaway trouvé avec l'ID \`${args[0]}\`.`)));
    },
    async executeSlash(client, interaction, db) {
        const id = interaction.options.getString('id');

        client.giveawaysManager.end(id, { messages: MESSAGES })
            .then(() => interaction.reply(note(`Giveaway terminé avec l'ID \`${id}\`.`, { ephemeral: true })))
            .catch(() => interaction.reply(note(`Aucun giveaway trouvé avec l'ID \`${id}\`.`, { ephemeral: true })));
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
