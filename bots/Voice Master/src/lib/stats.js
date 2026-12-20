const {
    ContainerBuilder, SectionBuilder, TextDisplayBuilder, ThumbnailBuilder, MessageFlags
} = require("discord.js");
const db = require("./db");
const { PINK } = require("./v2");

const fmt = (n) => n.toLocaleString("fr-FR");

function compute(guild) {
    let online = 0, active = 0;
    guild.members.cache.forEach(m => {
        const s = m.presence?.status;
        if (s && s !== "offline" && s !== "invisible") {
            online++;
            if (s === "online") active++;
        }
    });
    const voice = guild.voiceStates.cache.filter(v => v.channelId && !v.member?.user?.bot);
    return {
        members: guild.memberCount,
        online,
        active,
        inVoice: voice.size,
        streaming: voice.filter(v => v.streaming).size,
        muted: voice.filter(v => v.mute).size
    };
}

function statsPayload(guild, pre) {
    const s = pre || compute(guild);
    const body = [
        `**${guild.name} #Statistiques !**`,
        "",
        `*Membres :* **${fmt(s.members)}**`,
        `*En ligne :* **${fmt(s.online)}**`,
        `*En vocal :* **${fmt(s.inVoice)}**`,
        `*En stream :* **${fmt(s.streaming)}**`,
        `*Actifs :* **${fmt(s.active)}**`,
        `*Mute :* **${fmt(s.muted)}**`
    ].join("\n");

    const container = new ContainerBuilder().setAccentColor(PINK);
    const icon = guild.iconURL({ extension: "png", size: 256 });
    const textDisplay = new TextDisplayBuilder().setContent(body);

    if (icon) {
        container.addSectionComponents(
            new SectionBuilder()
                .addTextDisplayComponents(textDisplay)
                .setThumbnailAccessory(new ThumbnailBuilder().setURL(icon))
        );
    } else {
        container.addTextDisplayComponents(textDisplay);
    }

    return { components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

async function postPanel(channel) {
    const data = db.get();
    data.stats ??= {};
    const old = data.stats[channel.guild.id];
    const sent = await channel.send(statsPayload(channel.guild));
    data.stats[channel.guild.id] = { channelId: channel.id, messageId: sent.id };
    db.save();
    // Ne supprime l'ancien panneau qu'apres l'envoi du nouveau (si l'envoi echoue, l'ancien reste valide).
    if (old?.channelId && old?.messageId && old.messageId !== sent.id) {
        const oldChannel = await channel.guild.channels.fetch(old.channelId).catch(() => null);
        const oldMsg = await oldChannel?.messages?.fetch(old.messageId).catch(() => null);
        await oldMsg?.delete().catch(() => {});
    }
    return sent;
}

const lastSig = new Map();
const sign = (guild, s) => `${guild.name}|${s.members}|${s.online}|${s.active}|${s.inVoice}|${s.streaming}|${s.muted}`;

async function refreshAll(client) {
    const data = db.get();
    if (!data.stats) return;
    for (const [guildId, ref] of Object.entries(data.stats)) {
        const guild = client.guilds.cache.get(guildId);
        if (!guild) continue;
        if (!ref?.channelId || !ref?.messageId) {
            delete data.stats[guildId];
            db.save();
            continue;
        }
        try {
            const s = compute(guild);
            const sig = sign(guild, s);
            if (lastSig.get(ref.messageId) === sig) continue;
            const channel = await guild.channels.fetch(ref.channelId);
            const message = await channel.messages.fetch(ref.messageId);
            if (lastSig.get(ref.messageId) === sig) continue;
            await message.edit(statsPayload(guild, s));
            lastSig.set(ref.messageId, sig);
        } catch (e) {
            if (e.code === 10003 || e.code === 10008) {
                delete data.stats[guildId];
                lastSig.delete(ref.messageId);
                db.save();
            }
        }
    }
}

function startStatsLoop(client) {
    const h = setInterval(() => {
        if (!client.isReady()) return clearInterval(h);
        refreshAll(client).catch(() => {});
    }, 60 * 1000);
}

module.exports = { statsPayload, postPanel, refreshAll, startStatsLoop };
