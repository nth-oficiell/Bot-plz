const { SlashCommandBuilder, PermissionsBitField, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { card, error, imageOf, GREEN } = require('../utils/v2');
const { findUser } = require('../utils/find');
const temps = require('../temps');

const PER_PAGE = 10;

function buildList(client, page, disabled = false) {
    const ids = Object.keys(client.db);
    const pages = Math.max(1, Math.ceil(ids.length / PER_PAGE));
    page = Math.min(Math.max(page, 1), pages);
    const body = ids.length
        ? ids.map((r, i) => `**${i + 1}.** <@${r}>\n-# └ ${String(client.db[r].reason).slice(0, 200)}${client.db[r].until ? ` · jusqu'au ${temps.at(client.db[r].until)}` : ''}`).slice((page - 1) * PER_PAGE, page * PER_PAGE).join('\n')
        : '*Personne n’est blacklist.*';
    const rows = ids.length > PER_PAGE ? [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('back').setLabel('Précédent').setStyle(ButtonStyle.Secondary).setDisabled(disabled || page <= 1),
        new ButtonBuilder().setCustomId('page').setLabel(`${page}/${pages}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
        new ButtonBuilder().setCustomId('next').setLabel('Suivant').setStyle(ButtonStyle.Secondary).setDisabled(disabled || page >= pages)
    )] : [];
    return { payload: card({ title: 'Utilisateurs blacklist', desc: `**${ids.length}** au total`, body, rows }), page };
}

async function showList(client, userId, send) {
    let page = 1;
    const msg = await send(buildList(client, page).payload);
    const collector = msg.createMessageComponentCollector({ time: 1000 * 60 * 10 });
    collector.on('collect', async i => {
        if (i.user.id !== userId) return i.reply(error('Ce bouton n’est pas à toi : lance la commande toi-même.', { ephemeral: true })).catch(() => {});
        const r = buildList(client, page + (i.customId === 'next' ? 1 : -1));
        page = r.page;
        await i.update(r.payload).catch(() => {});
    });
    collector.on('end', () => msg.edit(buildList(client, page, true).payload).catch(() => {}));
}

async function doBlacklist(client, user, reason, authorId, ms = null) {
    reason = reason.slice(0, 500); // au-delà de 512, Discord refuse le ban sur tous les serveurs
    let banned = 0, notban = 0;
    for (const guild of client.guilds.cache.values()) {
        try { await guild.bans.create(user, { reason }); banned++; } catch { notban++; }
    }
    const until = ms ? Date.now() + ms : null;
    client.db[user.id] = { reason, date: Date.now(), authorId, ...(until ? { until } : {}) };
    client.saveDB();
    return card({
        title: 'Utilisateur blacklist',
        thumb: imageOf(user),
        color: GREEN,
        body: [
            `**Utilisateur :** ${user} (\`${user.id}\`)\n**Raison :** ${reason}\n**Par :** <@${authorId}>\n**Fin :** ${until ? temps.at(until) : 'jamais'}`,
            `**Serveurs bannis :** ${banned}\n**Échecs :** ${notban}`
        ]
    });
}

module.exports = {
    name: "blacklist",
    description: "Blacklist un utilisateur.",
    arguments: "[utilisateur] [durée] [raison]",
    aliases: ['bl'],
    permissions: [PermissionsBitField.Flags.ViewChannel],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    async execute(client, message, args) {
        if (!args[0]) return showList(client, message.author.id, p => message.channel.send(p));

        const user = await findUser(client, message, args);
        if (!user) return message.channel.send(error(`Aucun utilisateur de trouvé pour \`${args[0]}\``));
        if (client.db[user.id]) return message.channel.send(error(`\`${user.displayName}\` est déjà blacklist`));
        if (client.config.owners.includes(user.id)) return message.channel.send(error('Tu ne peux pas blacklister un owner.'));

        const ms = temps.parse(args[1]);
        const reason = args.slice(ms ? 2 : 1).join(' ') || 'Aucune raison fournie';
        return message.channel.send(await doBlacklist(client, user, reason, message.author.id, ms));
    },
    async executeSlash(client, interaction) {
        const user = interaction.options.getUser('user');
        const reason = interaction.options.getString('raison') ?? 'Aucune raison fournie';

        if (!user) {
            return showList(client, interaction.user.id, async p => { await interaction.reply(p); return interaction.fetchReply(); });
        }
        if (client.db[user.id]) return interaction.reply(error(`\`${user.displayName}\` est déjà blacklist`, { ephemeral: true }));
        if (client.config.owners.includes(user.id)) return interaction.reply(error('Tu ne peux pas blacklister un owner.', { ephemeral: true }));

        const length = interaction.options.getString('duree');
        const ms = temps.parse(length);
        if (length && !ms) return interaction.reply(error('Durée invalide. Exemples : `12h`, `30j`, `2sem`, `1mois` (2 ans au plus).', { ephemeral: true }));

        await interaction.deferReply();
        return interaction.editReply(await doBlacklist(client, user, reason, interaction.user.id, ms));
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.name)
            .setDescription(this.description)
            .addUserOption(o => o.setName('user').setDescription("L'utilisateur à blacklist").setRequired(false))
            .addStringOption(o => o.setName('raison').setDescription('La raison du blacklist').setMaxLength(500).setRequired(false))
            .addStringOption(o => o.setName('duree').setDescription('12h, 30j, 2sem, 1mois (vide = pour toujours)').setRequired(false));
    }
}
