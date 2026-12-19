const { SlashCommandBuilder, PermissionsBitField } = require("discord.js");
const { note } = require("../utils/v2");

module.exports = {
    name: "unpause",
    description: "Reprendre un giveaway en pause",
    arguments: "[id]",
    aliases: [],
    permissions: [PermissionsBitField.Flags.ManageMessages],
    guildOwnerOnly: false,
    botOwnerOnly: false,
    async execute(client, message, args, db) {
        if (!args[0]) return message.channel.send(note("Veuillez indiquer l'ID du giveaway à reprendre."));

        client.giveawaysManager.unpause(args[0])
            .then(() => message.channel.send(note(`Le giveaway avec l'ID \`${args[0]}\` a été remis en marche.`)))
            .catch(() => message.channel.send(note(`Aucun giveaway en pause trouvé avec l'ID \`${args[0]}\`.`)));
    },
    async executeSlash(client, interaction, db) {
        const id = interaction.options.getString('id');

        client.giveawaysManager.unpause(id)
            .then(() => interaction.reply(note(`Le giveaway avec l'ID \`${id}\` a été remis en marche.`, { ephemeral: true })))
            .catch(() => interaction.reply(note(`Aucun giveaway en pause trouvé avec l'ID \`${id}\`.`, { ephemeral: true })));
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.slashName ?? this.name)
            .setDescription(this.description)
            .setDefaultMemberPermissions(this.permissions.length ? this.permissions[0] : 0)
            .addStringOption(option =>
                option.setName('id')
                    .setDescription('ID du giveaway à reprendre')
                    .setRequired(true)
            )
    }
}
