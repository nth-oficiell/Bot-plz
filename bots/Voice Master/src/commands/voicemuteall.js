const { SlashCommandBuilder } = require("discord.js");
const { msg, edit, done, fail } = require("../lib/v2");

async function run(channel) {
    let i = 0;
    for (const member of channel.members.filter(m => !m.user?.bot).values()) {
        try { await member.voice.setMute(true); i++; } catch { }
    }
    return i;
}

module.exports = {
    name: "voicemuteall",
    description: "Mute tous les utilisateurs présents dans le salon vocal",
    aliases: [],
    permissions: [],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    async execute(client, message) {
        const channel = message.member.voice?.channel;
        if (!channel) return message.channel.send(msg(fail("Veuillez utiliser cette commande une fois un salon vocal rejoint")));
        if (channel.members.filter(m => !m.user?.bot).size === 0) return message.channel.send(msg(fail("Il n'y a aucun membre dans ce salon vocal")));

        const i = await run(channel);
        message.channel.send(msg(done('Membres mute', `**${i}** membre(s) mute(s)`)));
    },
    async executeSlash(client, interaction) {
        const channel = interaction.member.voice?.channel;
        if (!channel) return interaction.reply(msg(fail("Veuillez utiliser cette commande une fois un salon vocal rejoint"), { ephemeral: true }));
        if (channel.members.filter(m => !m.user?.bot).size === 0) return interaction.reply(msg(fail("Il n'y a aucun membre dans ce salon vocal"), { ephemeral: true }));

        await interaction.deferReply({ flags: 64 });
        const i = await run(channel);
        await interaction.editReply(edit(done('Membres mute', `**${i}** membre(s) mute(s)`)));
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.slashName ?? this.name)
            .setDescription(this.description)
            .setDefaultMemberPermissions(this.permissions.length ? this.permissions[0] : 0)
    }
}
