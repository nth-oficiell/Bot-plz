const { SlashCommandBuilder, PermissionsBitField, MessageFlags } = require('discord.js');
const { error, success } = require('../utils/v2');

// Discord donne les bannis par paquets de 1000 : on continue tant qu’il en reste.
async function unbanAll(guild) {
    let ok = 0, fail = 0, after;
    for (;;) {
        const bans = await guild.bans.fetch(after ? { limit: 1000, after } : { limit: 1000 }).catch(() => null);
        if (!bans?.size) break;
        for (const ban of bans.values()) {
            try { await guild.bans.remove(ban.user, 'Unban all'); ok++; } catch { fail++; }
        }
        if (bans.size < 1000) break;
        after = [...bans.keys()].reduce((a, b) => (BigInt(b) > BigInt(a) ? b : a));
    }
    return ok + fail ? { total: ok + fail, ok, fail } : null;
}

function summary(r) {
    const lines = [`**${r.ok}** utilisateur${r.ok > 1 ? 's ont' : ' a'} été **débanni${r.ok > 1 ? 's' : ''}**.`];
    if (r.fail) lines.push(`**${r.fail}** n'${r.fail > 1 ? 'ont' : 'a'} pas pu être débanni${r.fail > 1 ? 's' : ''} (permission ou limite Discord).`);
    return lines.join('\n');
}

module.exports = {
    name: "unbanall",
    description: "Débanni tous les utilisateurs bannis du serveur.",
    aliases: [],
    permissions: [PermissionsBitField.Flags.ViewChannel],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    async execute(client, message) {
        const r = await unbanAll(message.guild);
        if (!r) return message.channel.send(error("Aucun utilisateur n'est banni sur le serveur"));
        return message.channel.send(success('Débannissement terminé', summary(r)));
    },
    async executeSlash(client, interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const r = await unbanAll(interaction.guild);
        if (!r) return interaction.editReply(error("Aucun utilisateur n'est banni sur le serveur"));
        return interaction.editReply(success('Débannissement terminé', summary(r)));
    },
    get data() { return new SlashCommandBuilder().setName(this.name).setDescription(this.description); }
}
