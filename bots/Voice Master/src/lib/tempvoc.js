const {
    ChannelType, PermissionFlagsBits, ContainerBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
    ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags, OverwriteType,
    UserSelectMenuBuilder, StringSelectMenuBuilder, PermissionsBitField
} = require("discord.js");
const db = require("./db");
const wl = require("./wl");
const { COLOR, separator: sep, text, card, linkRow, msg, edit, done, fail } = require("./v2");

const creating = new Set();
const P = PermissionFlagsBits;

const btn = (id, label) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary);

// Réglages retenus pour le prochain salon de ce membre.
function remember(userId, key, value) {
    const data = db.get();
    ((data.prefs ??= {})[userId] ??= {})[key] = value;
    db.save();
}

// Membres que ce propriétaire autorise ou bloque toujours : une personne n'est jamais dans les deux listes.
const MAX_REMEMBERED = 40;
function rememberMembers(userId, list, ids, add) {
    const mine = (db.get().prefs ??= {})[userId] ??= {};
    const other = list === "allow" ? "block" : "allow";
    if (add) mine[other] = (mine[other] || []).filter(id => !ids.includes(id));
    mine[list] = (mine[list] || []).filter(id => !ids.includes(id)).concat(add ? ids : []).slice(-MAX_REMEMBERED);
    db.save();
}

// Accès d'un nouveau salon : ceux de la catégorie, puis les réglages retenus de son propriétaire.
function applyPrefs(overwrites, guildId, ownerId, botId, prefs = {}) {
    const edit = (id, type, over) => {
        let o = overwrites.find(x => x.id === id);
        if (!o) overwrites.push(o = { id, type, allow: [], deny: [] });
        const allow = new PermissionsBitField(o.allow), deny = new PermissionsBitField(o.deny);
        for (const [perm, value] of Object.entries(over)) {
            if (value === false) { allow.remove(perm); deny.add(perm); } else if (value === true) { deny.remove(perm); allow.add(perm); }
        }
        o.allow = allow; o.deny = deny;
    };
    const mode = PRIVACY[prefs.privacy];
    if (mode) edit(guildId, OverwriteType.Role, mode.over);
    const members = list => (prefs[list] || []).filter(id => id !== ownerId && id !== botId);
    for (const id of members("allow")) edit(id, OverwriteType.Member, { ViewChannel: true, Connect: true });
    for (const id of members("block")) edit(id, OverwriteType.Member, { ViewChannel: false, Connect: false });
    return overwrites;
}

// Les actions du panneau, en deux menus. La valeur est la fin du customId des anciens boutons (`tv_name`…).
const MENUS = [
    ["salon", "Le salon", [
        ["name", "Renommer", "Changer le nom du salon"],
        ["limit", "Limite", "Nombre de places"],
        ["privacy", "Confidentialité", "Ouvrir, fermer ou cacher le salon"],
        ["region", "Région", "Changer le serveur vocal utilisé"],
        ["info", "Informations", "Tout savoir sur le salon"],
        ["claim", "Récupérer", "Devenir propriétaire si l’ancien est parti"],
        ["transfer", "Transférer", "Donner le salon à un autre membre"],
        ["forget", "Oublier mes réglages", "Le prochain salon repartira de zéro"],
        ["delete", "Supprimer", "Fermer le salon, après confirmation"],
    ]],
    ["membres", "Les membres", [
        ["members", "Voir les membres", "Qui est dans le salon"],
        ["allow", "Autoriser", "Ils pourront toujours entrer"],
        ["revoke", "Retirer l’accès", "Annuler une autorisation"],
        ["invite", "Inviter", "Autoriser et prévenir en message privé"],
        ["kick", "Expulser", "Les déconnecter du salon"],
        ["block", "Bloquer", "Ils ne pourront plus voir ni rejoindre"],
        ["unblock", "Débloquer", "Lever un blocage"],
    ]],
];

function stateOf(channel, temp) {
    const ov = channel.permissionOverwrites.cache.get(channel.guild.id);
    return [
        `**Propriétaire :** <@${temp.ownerId}>`,
        `**Membres :** ${channel.members.size}`,
        `**Limite :** ${channel.userLimit ? `${channel.userLimit} places` : "aucune"}`,
        `**Accès :** ${ov?.deny.has(P.Connect) ? "fermé" : "ouvert"}, ${ov?.deny.has(P.ViewChannel) ? "caché" : "visible"}`,
    ].join("\n");
}

// `channel` : le vocal temporaire où le panneau est posé, pour écrire son état au-dessus des menus.
function panelPayload(channel) {
    const temp = channel && db.get().temp[channel.id];
    const container = new ContainerBuilder() // couleur retirée : conteneur sans accent
        .addTextDisplayComponents(text("## Ton salon vocal\n-# Le nom, la limite, la confidentialité et les membres autorisés ou bloqués sont retenus pour la prochaine fois."))
        .addSeparatorComponents(sep());
    container.addTextDisplayComponents(text(temp ? stateOf(channel, temp) : "Rejoins ton salon vocal temporaire, puis choisis une action."))
        .addSeparatorComponents(sep());
    for (const [id, title, options] of MENUS) {
        container.addTextDisplayComponents(text(`**${title}**`)).addActionRowComponents(new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder().setCustomId(`tvs_${id}`).setPlaceholder(`${title} : choisis une action`)
                .addOptions(options.map(([value, label, description]) => ({ value, label, description })))));
    }
    container.addSeparatorComponents(sep()).addTextDisplayComponents(text("-# © Glow Bots"));

    return { components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

// Réécrit le panneau : l'état change, et le menu redevient vide (sinon la même action ne repart pas).
// Un message de plus de 50 minutes ne se modifie presque plus (Discord, code 30046) : on en renvoie un neuf.
const MAX_AGE = 50 * 60_000;
const drawing = new Set();
async function redraw(channel, message) {
    const key = message?.id || channel?.id;
    if (drawing.has(key)) return; // deux clics en même temps ne font pas deux panneaux
    drawing.add(key);
    try { await rewrite(channel, message); } finally { drawing.delete(key); }
}
async function rewrite(channel, message) {
    const temp = db.get().temp[channel?.id];
    const panel = message || (temp?.panel && await channel.messages.fetch(temp.panel).catch(() => null));
    if (!panel) return;
    const here = panel.channelId === channel?.id && temp ? channel : null;
    const payload = panelPayload(here);
    if (Date.now() - panel.createdTimestamp < MAX_AGE) return panel.edit(payload).catch(() => {});
    // Le panneau fixe de /fsalon n’a pas d’état : le renvoyer le ferait descendre et perdre son épingle.
    if (!here) return;
    const sent = await panel.channel.send({ ...payload, flags: payload.flags | MessageFlags.SuppressNotifications }).catch(() => null);
    if (!sent) return;
    temp.panel = sent.id;
    db.save();
    await panel.delete().catch(() => {});
}

// Réglages du serveur faits depuis le site. Les choix retenus du propriétaire passent avant.
const confOf = (client, guildId) => client.panelConf?.(guildId)?.tv || {};

function nameFor(conf, member) {
    const name = String(conf.name || "Salon de {pseudo}")
        .replace(/\{pseudo\}/gi, () => member.displayName)
        .replace(/\{utilisateur\}/gi, () => member.user.username)
        .replace(/\{serveur\}/gi, () => member.guild.name);
    return name.trim().slice(0, 100) || `Salon de ${member.displayName}`.slice(0, 100);
}

async function createFor(client, state) {
    const { guild, member } = state;
    if (!member || member.user.bot) return;
    const data = db.get();
    const conf = confOf(client, guild.id);

    const existing = Object.entries(data.temp).find(([id, t]) => t.ownerId === member.id && t.guildId === guild.id && guild.channels.cache.has(id));
    // Renvoie l’identifiant du salon où le membre retourne : il ne doit pas être supprimé parce qu’il paraît vide.
    if (existing) { await member.voice.setChannel(existing[0]).catch(() => {}); return existing[0]; }

    if (creating.has(member.id)) return;
    const roles = (conf.roles || []).filter(id => guild.roles.cache.has(id));
    if (roles.length && !roles.some(id => member.roles.cache.has(id))) {
        return notify(state.channel, `${member}, tu n'as pas le rôle demandé pour créer un salon.`);
    }
    if (conf.max && Object.entries(data.temp).filter(([id, t]) => t.guildId === guild.id && guild.channels.cache.has(id)).length >= conf.max) {
        return notify(state.channel, `${member}, il y a déjà ${conf.max} salon${conf.max > 1 ? "s" : ""} ouvert${conf.max > 1 ? "s" : ""}, réessaie plus tard.`);
    }

    creating.add(member.id);

    try {
        const generator = state.channel;
        if (!generator) return;

        const me = guild.members.me ?? await guild.members.fetch(client.user.id).catch(() => null);
        const botPerms = me ? generator.permissionsFor(me) : null;
        const need = [P.ViewChannel, P.Connect, P.MoveMembers, P.ManageChannels];
        const missing = need.filter(f => !botPerms?.has(f));
        const names = { [P.ViewChannel]: "Voir le salon", [P.Connect]: "Se connecter", [P.MoveMembers]: "Déplacer des membres", [P.ManageChannels]: "Gérer les salons" };
        if (missing.length) {
            console.log("[TEMPVOC] permissions manquantes dans le generateur :", missing.map(f => names[f]).join(", "));
            return notify(generator, `Je ne peux pas créer ton salon : il me manque la permission **${missing.map(f => names[f]).join(", ")}** (sur le générateur ou sa catégorie).`);
        }

        const category = guild.channels.cache.get(conf.category) || generator.parent;
        const overwrites = category?.permissionOverwrites.cache ?? new Map();
        const prefs = data.prefs?.[member.id];
        const permissionOverwrites = [...overwrites.values()]
            .filter(o => o.id !== member.id)
            .map(o => ({ id: o.id, type: o.type, allow: o.allow, deny: o.deny }));
        applyPrefs(permissionOverwrites, guild.id, member.id, client.user.id, { ...prefs, privacy: prefs?.privacy || conf.privacy });
        permissionOverwrites.push({ id: member.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.Connect, P.Speak] });
        const own = permissionOverwrites.findIndex(o => o.id === client.user.id);
        if (own !== -1) permissionOverwrites.splice(own, 1);
        permissionOverwrites.push({ id: client.user.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.Connect, P.MoveMembers, P.ManageChannels] });

        const channel = await guild.channels.create({
            name: (prefs?.name || nameFor(conf, member)).slice(0, 100),
            userLimit: prefs?.limit ?? conf.limit ?? generator.userLimit, // 0 choisi sur le site = sans limite
            type: ChannelType.GuildVoice,
            parent: category?.id ?? null,
            bitrate: conf.bitrate ? Math.min(Math.max(conf.bitrate, 8) * 1000, guild.maximumBitrate || 96000) : generator.bitrate,
            permissionOverwrites
        });

        data.temp[channel.id] = { guildId: guild.id, ownerId: member.id, createdAt: Date.now() };
        db.save();

        let moveError = null;
        for (let attempt = 0; attempt < 2; attempt++) {
            try { await member.voice.setChannel(channel); moveError = null; break; }
            catch (e) { moveError = e; await new Promise(r => setTimeout(r, 700)); }
        }
        if (moveError) {
            console.log(`[TEMPVOC] deplacement impossible (code ${moveError.code}) : ${moveError.message}`);
            await deleteTemp(channel);
            return notify(generator, `Je n'ai pas pu te déplacer dans ton salon (${moveError.code === 50013 ? "permission manquante : Déplacer des membres / Se connecter" : moveError.message}).`);
        }

        if (conf.welcome) {
            const hello = conf.welcome.replace(/\{pseudo\}/gi, `<@${member.id}>`).replace(/\{serveur\}/gi, () => guild.name);
            const brut = globalThis.__glowBrut || (send => send()); // texte écrit par le client
            await brut(() => channel.send({ ...card({ title: "Bienvenue", body: hello, footer: null }), allowedMentions: { users: [member.id] } })).catch(() => {});
        }
        if (conf.panel !== false) {
            const sent = await channel.send(panelPayload(channel)).catch(e => console.log("[TEMPVOC] envoi du panneau impossible :", e.message));
            if (sent?.id) { data.temp[channel.id].panel = sent.id; db.save(); }
        }
    } catch (e) {
        console.log("[TEMPVOC] creation impossible :", e.message);
        await notify(state.channel, `${member}, je n’ai pas pu créer ton salon : ${globalThis.__glowWhy?.(e) || "Discord a refusé. La catégorie est peut-être pleine."}`).catch(() => {});
    } finally {
        creating.delete(member.id);
    }
}

async function notify(channel, content) {
    const sent = await channel.send(msg(fail(content))).catch(() => null);
    if (sent) setTimeout(() => sent.delete().catch(() => {}), 15000);
}

async function deleteTemp(channel) {
    const data = db.get();
    delete data.temp[channel.id];
    db.save();
    await channel.delete().catch(() => {});
}

async function onVoiceState(client, oldState, newState) {
    const data = db.get();

    const generatorId = data.generators[newState.guild.id];
    let back = null;
    if (generatorId && newState.channelId === generatorId && oldState.channelId !== newState.channelId) {
        back = await createFor(client, newState);
    }

    if (oldState.channelId && oldState.channelId !== newState.channelId && oldState.channelId !== back && data.temp[oldState.channelId]) {
        const channel = oldState.channel;
        const delay = (confOf(client, newState.guild.id).delay || 0) * 1000;
        if (delay && channel?.members.size === 0) await new Promise(r => setTimeout(r, delay).unref?.());
        if (channel && channel.members.size === 0 && db.get().temp[channel.id]) await deleteTemp(channel);
    }
}

async function sweep(client) {
    const data = db.get();
    for (const [id, t] of Object.entries(data.temp)) {
        const guild = client.guilds.cache.get(t.guildId);
        // Oublié seulement s’il n’existe plus (10003) : une panne passagère ne doit pas le laisser orphelin.
        const channel = guild ? await guild.channels.fetch(id).catch(e => (e.code === 10003 ? null : undefined)) : null;
        if (channel === undefined) continue;
        if (!channel) { delete data.temp[id]; continue; }
        if (channel.members.size === 0) await deleteTemp(channel);
    }
    db.save();
}

const deny = (i, t) => i.reply(msg(fail(t), { ephemeral: true }));

const ask = (title, body, row) => card({ title, body, rows: [row], footer: null }, { ephemeral: true });

const USER_ACTIONS = {
    allow:    { ph: "Membres à autoriser",  title: "Autoriser", body: "Choisis les membres qui pourront entrer.", max: 5 },
    revoke:   { ph: "Membres à retirer",    title: "Retirer l’accès", body: "Choisis les membres dont tu annules l’autorisation.", max: 5 },
    invite:   { ph: "Membres à inviter",    title: "Inviter", body: "Ils sont autorisés et prévenus en message privé.", max: 5 },
    kick:     { ph: "Membres à expulser",   title: "Expulser", body: "Les membres choisis sont déconnectés du salon.", max: 5 },
    block:    { ph: "Membres à bloquer",    title: "Bloquer", body: "Les membres choisis ne pourront plus voir ni rejoindre le salon.", max: 5 },
    unblock:  { ph: "Membres à débloquer",  title: "Débloquer", body: "Choisis les membres à débloquer.", max: 5 },
    transfer: { ph: "Nouveau propriétaire", title: "Transférer", body: "Choisis le nouveau propriétaire, qui doit être dans le salon.", max: 1 }
};

const PRIVACY = {
    public:  { label: "Public",     desc: "Visible et ouvert à tous",             over: { Connect: null,  ViewChannel: null  } },
    locked:  { label: "Verrouillé", desc: "Visible, mais personne ne peut entrer", over: { Connect: false, ViewChannel: null  } },
    private: { label: "Privé",      desc: "Invisible et fermé (sur autorisation)", over: { Connect: false, ViewChannel: false } },
    hidden:  { label: "Masqué",     desc: "Invisible pour ceux qui n'ont pas d'accès", over: { Connect: null, ViewChannel: false } }
};

const REGIONS = [
    ["auto", "Automatique"], ["rotterdam", "Europe (Rotterdam)"], ["russia", "Russie"], ["singapore", "Singapour"],
    ["hongkong", "Hong Kong"], ["japan", "Japon"], ["sydney", "Sydney"], ["india", "Inde"], ["brazil", "Brésil"],
    ["southafrica", "Afrique du Sud"], ["us-east", "US Est"], ["us-west", "US Ouest"], ["us-central", "US Centre"], ["us-south", "US Sud"]
];

function privacyOf(channel) {
    const ov = channel.permissionOverwrites.cache.get(channel.guild.id);
    const noConnect = ov?.deny.has(P.Connect), noView = ov?.deny.has(P.ViewChannel);
    if (noConnect && noView) return "Privé";
    if (noView) return "Masqué";
    if (noConnect) return "Verrouillé";
    return "Public";
}

function context(interaction) {
    const channel = interaction.member?.voice?.channel ?? null;
    const temp = channel ? db.get().temp[channel.id] : null;
    return { channel, temp };
}

const NOT_OWNER = "Seul le propriétaire de ce salon peut faire ça. S’il est parti, choisis **Récupérer**.";

async function handle(client, interaction) {
    if (interaction.isChannelSelectMenu() && interaction.customId === "settempvoc_select") {
        if (!client.config.owners.includes(interaction.user.id) && !wl.has(interaction.guildId, interaction.user.id) && !client.commandGranted?.(interaction, "settempvoc")) return deny(interaction, "Tu dois être le propriétaire du bot.");
        const channel = interaction.channels.first();
        db.get().generators[interaction.guildId] = channel.id;
        db.save();
        return interaction.update(msg(done("Vocaux temporaires activés", [
            `**Générateur :** <#${channel.id}>\n**Catégorie des salons créés :** ${channel.parentId ? `<#${channel.parentId}>` : "aucune (racine du serveur)"}`,
            "Rejoins ce salon pour créer ton vocal."
        ])));
    }

    const id = interaction.customId ?? "";
    const m = id.match(/^tv([sm]?)_(\w+)$/);
    if (!m) return;
    let kind = m[1], action = m[2];
    // Un choix dans les menus du panneau vaut le bouton du même nom.
    const menu = kind === "s" ? MENUS.find(x => x[0] === action) : null;
    if (menu) {
        action = interaction.values[0];
        if (!menu[2].some(o => o[0] === action)) return;
        kind = "";
    }

    const { channel, temp } = context(interaction);
    if (menu && action !== "claim") redraw(interaction.channel, interaction.message).catch(() => {});
    if (!temp) return deny(interaction, "Rejoins d’abord ton salon vocal temporaire pour utiliser ce panneau.");

    const isOwner = temp.ownerId === interaction.user.id;
    const ownerFree = ["info", "members", "claim"];
    if (!isOwner && !ownerFree.includes(action)) return deny(interaction, NOT_OWNER);

    if (kind === "" && (menu || interaction.isButton())) {
        switch (action) {
            case "name":
                return interaction.showModal(new ModalBuilder().setCustomId("tvm_name").setTitle("Renommer le salon").addComponents(
                    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("value").setLabel("Nouveau nom")
                        .setStyle(TextInputStyle.Short).setMinLength(1).setMaxLength(100).setRequired(true).setValue(channel.name))
                ));
            case "limit":
                return interaction.showModal(new ModalBuilder().setCustomId("tvm_limit").setTitle("Limite de membres").addComponents(
                    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("value").setLabel("Places (0 = illimité, max 99)")
                        .setStyle(TextInputStyle.Short).setMinLength(1).setMaxLength(2).setRequired(true).setValue(String(channel.userLimit || 0)))
                ));
            case "privacy":
                return interaction.reply(ask("Confidentialité", "Choisis qui peut voir et rejoindre ton salon.",
                    new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId("tvs_privacy").setPlaceholder("Choisir le mode")
                        .addOptions(Object.entries(PRIVACY).map(([v, o]) => ({ label: o.label, description: o.desc, value: v, default: o.label === privacyOf(channel) }))))));
            case "region":
                return interaction.reply(ask("Région", "Choisis la région du serveur vocal.",
                    new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId("tvs_region").setPlaceholder("Choisir la région")
                        .addOptions(REGIONS.map(([value, label]) => ({ label, value, default: value === (channel.rtcRegion ?? "auto") }))))));
            case "members": {
                const list = [...channel.members.values()].map(mb => `- ${mb}${mb.id === temp.ownerId ? " (propriétaire)" : ""}`);
                return interaction.reply(msg({ title: `Membres présents (${list.length})`, body: list.join("\n"), footer: "Expulser ou Bloquer, dans le menu Les membres, pour gérer quelqu’un." }, { ephemeral: true }));
            }
            case "info": {
                const ow = [...channel.permissionOverwrites.cache.values()].filter(o => o.type === 1 && o.id !== temp.ownerId);
                const allowed = ow.filter(o => o.allow.has(P.Connect)).length;
                const blocked = ow.filter(o => o.deny.has(P.Connect)).length;
                return interaction.reply(msg({
                    title: "Informations du salon",
                    body: [
                        `**Propriétaire :** <@${temp.ownerId}>\n**Nom :** ${channel.name}${temp.createdAt ? `\n**Créé :** <t:${Math.floor(temp.createdAt / 1000)}:R>` : ""}`,
                        `**Limite :** ${channel.userLimit ? `${channel.userLimit} membre(s)` : "illimitée"}\n**Confidentialité :** ${privacyOf(channel)}\n**Région :** ${channel.rtcRegion ?? "automatique"}`,
                        `**Présents :** ${channel.members.size} · **Autorisés :** ${allowed} · **Bloqués :** ${blocked}`
                    ]
                }, { ephemeral: true }));
            }
            case "claim": {
                if (isOwner) return deny(interaction, "Tu es déjà propriétaire de ce salon.");
                if (channel.members.has(temp.ownerId)) return deny(interaction, "Le propriétaire est toujours dans le salon, il n'est pas abandonné.");
                temp.ownerId = interaction.user.id;
                db.save();
                await channel.permissionOverwrites.edit(interaction.user.id, { ViewChannel: true, Connect: true, Speak: true }).catch(() => {});
                await interaction.reply(msg(done("Salon récupéré", `Tu es maintenant propriétaire de ${channel}.`), { ephemeral: true }));
                return redraw(channel);
            }
            case "forget": {
                const prefs = db.get().prefs;
                if (!prefs?.[interaction.user.id]) return deny(interaction, "Aucun réglage n’est retenu pour toi.");
                delete prefs[interaction.user.id];
                db.save();
                return interaction.reply(msg(done("Réglages oubliés", "Ton prochain salon repartira de zéro. Celui-ci ne change pas."), { ephemeral: true }));
            }
            case "delete":
                return interaction.reply(ask("Supprimer", "Le salon sera fermé pour de bon.",
                    new ActionRowBuilder().addComponents(btn("tv_delconfirm", "Confirmer la suppression"))));
            case "delconfirm":
                await interaction.update(edit(done("Salon supprimé", "Le salon a été fermé définitivement.")));
                return deleteTemp(channel);
            default:
                if (USER_ACTIONS[action]) {
                    const a = USER_ACTIONS[action];
                    return interaction.reply(ask(a.title, a.body, new ActionRowBuilder().addComponents(
                        new UserSelectMenuBuilder().setCustomId(`tvs_${action}`).setPlaceholder(a.ph).setMinValues(1).setMaxValues(a.max))));
                }
        }
        return;
    }

    if (kind === "s" && interaction.isStringSelectMenu()) {
        if (action === "privacy") {
            const p = PRIVACY[interaction.values[0]];
            if (!p) return interaction.update(edit(fail("Choix invalide.")));
            try { await channel.permissionOverwrites.edit(channel.guild.id, p.over); }
            catch { return interaction.update(edit(fail("Impossible de modifier la confidentialité."))); }
            remember(interaction.user.id, "privacy", interaction.values[0]);
            await interaction.update(edit(done("Confidentialité modifiée", `**${p.label}** : ${p.desc}`)));
            return redraw(channel);
        }
        if (action === "region") {
            const v = interaction.values[0];
            try { await channel.setRTCRegion(v === "auto" ? null : v); }
            catch { return interaction.update(edit(fail("Impossible de changer la région."))); }
            return interaction.update(edit(done("Région modifiée", `**${REGIONS.find(r => r[0] === v)?.[1] ?? v}**`)));
        }
        return;
    }

    if (kind === "s" && interaction.isUserSelectMenu() && USER_ACTIONS[action]) {
        const ids = [...interaction.users.keys()].filter(u => u !== temp.ownerId && u !== client.user.id);
        if (action === "transfer") {
            const target = interaction.users.first();
            if (!target || target.bot) return interaction.update(edit(fail("Choisis un membre (pas un bot).")));
            if (!channel.members.has(target.id)) return interaction.update(edit(fail("Le nouveau propriétaire doit être dans le salon.")));
            temp.ownerId = target.id;
            db.save();
            await channel.permissionOverwrites.edit(target.id, { ViewChannel: true, Connect: true, Speak: true }).catch(() => {});
            await interaction.update(edit(done("Propriété transférée", `Nouveau propriétaire : ${target}`)));
            return redraw(channel);
        }
        if (!ids.length) return interaction.update(edit(fail("Aucun membre à qui le faire : tu ne peux pas te choisir.")));

        await interaction.deferUpdate();
        let ok = 0, dm = 0;
        const applied = [];
        for (const uid of ids) {
            try {
                if (action === "allow" || action === "invite") {
                    await channel.permissionOverwrites.edit(uid, { ViewChannel: true, Connect: true });
                    if (action === "invite") {
                        const user = interaction.users.get(uid);
                        if (await user.send(card({ title: "Invitation", body: `**${interaction.user.username}** t’invite dans son salon vocal.`, rows: [linkRow("Rejoindre le salon", channel.url)] })).then(() => true).catch(() => false)) dm++;
                    }
                } else if (action === "revoke" || action === "unblock") {
                    await channel.permissionOverwrites.delete(uid);
                } else if (action === "block") {
                    await channel.permissionOverwrites.edit(uid, { ViewChannel: false, Connect: false });
                    await channel.members.get(uid)?.voice.disconnect().catch(() => {});
                } else if (action === "kick") {
                    const mb = channel.members.get(uid);
                    if (!mb) continue;
                    await mb.voice.disconnect();
                }
                ok++;
                applied.push(uid);
            } catch { }
        }
        if (action === "allow") rememberMembers(interaction.user.id, "allow", applied, true);
        else if (action === "revoke") rememberMembers(interaction.user.id, "allow", applied, false);
        else if (action === "block" || action === "unblock") rememberMembers(interaction.user.id, "block", applied, action === "block");
        const label = { allow: "autorisé(s)", revoke: "retiré(s)", invite: "invité(s)", kick: "expulsé(s)", block: "bloqué(s)", unblock: "débloqué(s)" }[action];
        await interaction.editReply(edit(done("Accès mis à jour", `**${ok}** membre(s) ${label}.${action === "invite" ? ` MP envoyés : ${dm}.` : ""}`)));
        return redraw(channel);
    }

    if (kind === "m" && interaction.isModalSubmit()) {
        const value = interaction.fields.getTextInputValue("value").trim();
        if (action === "name") {
            const name = value.slice(0, 100);
            if (!name) return deny(interaction, "Écris un nom de salon.");
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const result = await Promise.race([
                channel.setName(name).then(() => "ok", () => "error"),
                new Promise(r => setTimeout(() => r("wait"), 5000))
            ]);
            if (result === "error") return interaction.editReply(edit(fail("Impossible de renommer le salon.")));
            remember(interaction.user.id, "name", name);
            await interaction.editReply(edit(done(result === "ok" ? "Salon renommé" : "Renommage en attente",
                result === "ok" ? `Nouveau nom : **${name}**` : "Discord limite à 2 changements par 10 minutes : le nom changera un peu plus tard.")));
            return redraw(channel);
        }
        if (action === "limit") {
            const n = parseInt(value, 10);
            if (!Number.isInteger(n) || n < 0 || n > 99) return deny(interaction, "Donne un nombre entre 0 et 99.");
            try { await channel.setUserLimit(n); }
            catch { return deny(interaction, "Impossible de modifier la limite."); }
            remember(interaction.user.id, "limit", n);
            await interaction.reply(msg(done("Limite modifiée", `Places : **${n || "illimitées"}**`), { ephemeral: true }));
            return redraw(channel);
        }
    }
}

module.exports = { PRIVACY, onVoiceState, sweep, handle, panelPayload, applyPrefs };
