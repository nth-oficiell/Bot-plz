const db = require("./db");
const { card, imageOf } = require("./v2");

// Discord limite les modifications d'un message de plus d'une heure : à force, le panneau ne bougeait plus.
const MAX_AGE = 50 * 60 * 1000;
const SLOW = 10 * 60 * 1000;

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
    return card({
        title: guild.name,
        desc: "Statistiques du serveur",
        thumb: imageOf(guild),
        body: [
            `**Membres :** ${fmt(s.members)}\n**En ligne :** ${fmt(s.online)}\n**Actifs :** ${fmt(s.active)}`,
            `**En vocal :** ${fmt(s.inVoice)}\n**En stream :** ${fmt(s.streaming)}\n**Mute :** ${fmt(s.muted)}`
        ]
    });
}

async function postPanel(channel, pre, quiet) {
    const data = db.get();
    data.stats ??= {};
    const old = data.stats[channel.guild.id];
    const payload = statsPayload(channel.guild, pre);
    const sent = await channel.send(quiet ? { ...payload, flags: payload.flags | 4096 } : payload); // 4096 : sans notification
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
const editedAt = new Map();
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
            if (Date.now() - message.createdTimestamp > MAX_AGE) {
                // Dernier message du salon : un neuf prend sa place. Sinon il reste où il est, et change moins souvent.
                if (channel.lastMessageId === message.id) {
                    lastSig.delete(message.id);
                    editedAt.delete(message.id);
                    lastSig.set((await postPanel(channel, s, true)).id, sig);
                    continue;
                }
                if (Date.now() - (editedAt.get(message.id) || 0) < SLOW) continue;
            }
            await message.edit(statsPayload(guild, s));
            editedAt.set(ref.messageId, Date.now());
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
        if (!client.token || client.ws?.destroyed) return clearInterval(h); // bot arrêté ou relancé
        if (!client.isReady()) return;
        refreshAll(client).catch(() => {});
    }, 60 * 1000);
}

module.exports = { statsPayload, postPanel, refreshAll, startStatsLoop };
