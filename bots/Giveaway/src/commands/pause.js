const { SlashCommandBuilder, PermissionsBitField } = require("discord.js");
const { note } = require("../utils/v2");

module.exports = {
    name: "pause",
    description: "Mettre en pause un giveaway",
    arguments: "[id]",
    aliases: [],
    permissions: [PermissionsBitField.Flags.ManageMessages],
    guildOwnerOnly: false,
    botOwnerOnly: false,
    async execute(client, message, args, db) {
        if (!args[0]) return message.channel.send(note("Veuillez indiquer l'ID du giveaway à mettre en pause."));

        client.giveawaysManager.pause(args[0], { infiniteDurationText: "JAMAIS" })
            .then(() => message.channel.send(note(`Le giveaway avec l'ID \`${args[0]}\` a été mis en pause.`)))
            .catch(() => message.channel.send(note(`Aucun giveaway trouvé avec l'ID \`${args[0]}\`.`)));
    },
    async executeSlash(client, interaction, db) {
        const id = interaction.options.getString('id');

        client.giveawaysManager.pause(id, { infiniteDurationText: "JAMAIS" })
            .then(() => interaction.reply(note(`Le giveaway avec l'ID \`${id}\` a été mis en pause.`, { ephemeral: true })))
            .catch(() => interaction.reply(note(`Aucun giveaway trouvé avec l'ID \`${id}\`.`, { ephemeral: true })));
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
