const { SlashCommandBuilder, PermissionsBitField } = require("discord.js");
const { note } = require("../utils/v2");

const MESSAGES = {
    congrat: `Bien joué {winners} ! Après un reroll vous avez gagné **{this.prize}** !`,
    error: "Il n'y a pas assez de participants pour faire un reroll"
};

module.exports = {
    name: "reroll",
    description: "Reroll un giveaway",
    arguments: "[id]",
    aliases: [],
    permissions: [PermissionsBitField.Flags.ManageMessages],
    guildOwnerOnly: false,
    botOwnerOnly: false,
    async execute(client, message, args, db) {
        if (!args[0]) return message.channel.send(note("Veuillez indiquer l'ID du giveaway à reroll."));

        client.giveawaysManager.reroll(args[0], { messages: MESSAGES })
            .catch(() => message.channel.send(note(`Aucun giveaway trouvé avec l'ID \`${args[0]}\`.`)));
    },
    async executeSlash(client, interaction, db) {
        const id = interaction.options.getString('id');

        client.giveawaysManager.reroll(id, { messages: MESSAGES })
            .then(() => interaction.reply(note(`Reroll effectué pour le giveaway \`${id}\`.`, { ephemeral: true })))
            .catch(() => interaction.reply(note(`Aucun giveaway trouvé avec l'ID \`${id}\`.`, { ephemeral: true })));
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
