const { PermissionsBitField } = require("discord.js");
const { error, success } = require("../utils/v2");
const giveaway = require("../giveaway");
const panelStore = require("../panelstore");

// Lancement rapide en une ligne : !gstart 1h 1 Nitro
// Le reste (emoji, mode, titre, rôle requis…) reprend les réglages du panneau !giveaway du serveur.
function parseDuration(client, raw) {
    const str = String(raw || "").trim();
    if (!str) return null;
    let v;
    try { v = client.ms(str.replace(/^(\d+(?:[.,]\d+)?)j$/i, "$1d")); } catch { return null; }
    return typeof v === "number" && v >= 10000 && v <= 60 * 24 * 3600 * 1000 ? v : null;
}

module.exports = {
    name: "gstart",
    description: "Lancer un giveaway en une ligne dans ce salon",
    arguments: "<durée> <gagnants> <prix>",
    aliases: ["gcreate", "quickgiveaway"],
    permissions: [PermissionsBitField.Flags.ManageMessages],
    guildOwnerOnly: false,
    botOwnerOnly: false,
    async execute(client, message, args) {
        const p = client.config?.prefix || "!";
        const usage = `Utilisation : \`${p}gstart <durée> <gagnants> <prix>\`\nExemple : \`${p}gstart 1h 1 Nitro\``;
        const durationMs = parseDuration(client, args[0]);
        const winners = Number(args[1]);
        const prize = args.slice(2).join(" ").trim().slice(0, 200);
        if (!durationMs) return message.channel.send(error(`Durée invalide (entre 10 s et 60 jours).\n${usage}`));
        if (!Number.isInteger(winners) || winners < 1 || winners > 50) return message.channel.send(error(`Nombre de gagnants invalide (1 à 50).\n${usage}`));
        if (!prize) return message.channel.send(error(`Indique le prix à gagner.\n${usage}`));
        const s = panelStore.get(message.guild.id);
        const roleId = s.roleId && message.guild.roles.cache.has(s.roleId) ? s.roleId : null;
        try {
            await message.delete().catch(() => {});
            const gw = await giveaway.create(client, message.guild, message.author, {
                channel: message.channel,
                prize,
                durationMs,
                winnersCount: winners,
                mode: s.mode === "button" ? "button" : "reaction",
                roleId,
                minAgeDays: s.minAgeDays || 0,
                boostersOnly: !!s.boostersOnly,
                bonus: s.bonus,
                title: s.title || null,
                description: s.description || null,
                emoji: s.reaction || undefined,
                showHost: true,
                hostId: message.author.id,
            });
            return message.author.send(success("Giveaway lancé", `**${prize}** dans <#${message.channel.id}>.\nID : \`${gw.id}\``)).catch(() => {});
        } catch (err) {
            return message.channel.send(error(err?.message || "Impossible de lancer le giveaway."));
        }
    },
};
