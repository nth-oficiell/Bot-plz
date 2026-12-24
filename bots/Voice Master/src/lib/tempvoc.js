const {
    ChannelType, PermissionFlagsBits, ContainerBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
    ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags, OverwriteType,
    UserSelectMenuBuilder, StringSelectMenuBuilder
} = require("discord.js");
const db = require("./db");
const { COLOR, separator: sep, text, card, linkRow, msg, edit, done, fail } = require("./v2");

const creating = new Set();
const P = PermissionFlagsBits;

const btn = (id, label, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);

function panelPayload() {
    const container = new ContainerBuilder().setAccentColor(COLOR)
        .addTextDisplayComponents(text("## Gestion de votre salon vocal\n-# Salons temporaires · Créez votre propre salon vocal puis gérez-le entièrement avec les boutons ci-dessous."))
        .addSeparatorComponents(sep())
        .addTextDisplayComponents(text([
            "> **1.** Rejoignez le générateur",
            "> **2.** Votre salon est créé, il est à vous",
            "> **3.** Gérez-le avec les boutons ci-dessous"
        ].join("\n")))
        .addSeparatorComponents(sep())
        .addTextDisplayComponents(text([
            "### Salon\n-# Personnaliser et consulter votre salon",
            "> **Nom** : Renommer votre salon.",
            "> **Limite** : Nombre maximum de membres.",
            "> **Confidentialité** : Public, privé, verrouillé, masqué.",
            "> **Membres** : Voir les présents.",
            "> **Informations** : Propriétaire, réglages, accès."
        ].join("\n")))
        .addSeparatorComponents(sep())
        .addTextDisplayComponents(text([
            "### Accès\n-# Choisir qui peut entrer et rester",
            "> **Autoriser** : Laisser entrer un membre.",
            "> **Retirer l'accès** : Annuler une autorisation.",
            "> **Inviter** : Autoriser et prévenir en MP.",
            "> **Expulser** : Déconnecter un membre.",
            "> **Région** : Changer la région vocale."
        ].join("\n")))
        .addSeparatorComponents(sep())
        .addTextDisplayComponents(text([
            "### Propriété\n-# Bloquer, reprendre ou fermer le salon",
            "> **Bloquer** : Interdire le salon à un membre.",
            "> **Débloquer** : Lever un blocage.",
            "> **Récupérer** : Reprendre un salon abandonné.",
            "> **Transférer** : Donner la propriété.",
            "> **Supprimer** : Fermer définitivement le salon."
        ].join("\n")))
        .addSeparatorComponents(sep())
        .addTextDisplayComponents(text([
            "### Votre salon, vos règles",
            "-# Rejoignez un générateur pour créer votre salon, puis utilisez les boutons ci-dessous. Seul le propriétaire (ou un salon abandonné, via **Récupérer**) peut le gérer."
        ].join("\n")))
        .addActionRowComponents(new ActionRowBuilder().addComponents(
            btn("tv_name", "Nom"), btn("tv_limit", "Limite"), btn("tv_privacy", "Confidentialité"),
            btn("tv_members", "Membres"), btn("tv_info", "Informations")
        ))
        .addActionRowComponents(new ActionRowBuilder().addComponents(
            btn("tv_allow", "Autoriser"), btn("tv_revoke", "Retirer l'accès"), btn("tv_invite", "Inviter"),
            btn("tv_kick", "Expulser"), btn("tv_region", "Région")
        ))
        .addActionRowComponents(new ActionRowBuilder().addComponents(
            btn("tv_block", "Bloquer"), btn("tv_unblock", "Débloquer"), btn("tv_claim", "Récupérer"),
            btn("tv_transfer", "Transférer"), btn("tv_delete", "Supprimer", ButtonStyle.Danger)
        ))
        .addSeparatorComponents(sep())
        .addTextDisplayComponents(text("-# © Glow Bots"));

    return { components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

// Réglages du serveur faits depuis le site.
const confOf = (client, guildId) => client.panelConf?.(guildId)?.tv || {};

function nameFor(conf, member) {
    const name = String(conf.name || "Salon de {pseudo}")
        .replace(/\{pseudo\}/gi, member.displayName)
        .replace(/\{utilisateur\}/gi, member.user.username)
        .replace(/\{serveur\}/gi, member.guild.name);
    return name.trim().slice(0, 100) || `Salon de ${member.displayName}`.slice(0, 100);
}

async function createFor(client, state) {
    const { guild, member } = state;
    if (!member || member.user.bot) return;
    const data = db.get();
    const conf = confOf(client, guild.id);
    const roles = (conf.roles || []).filter(id => guild.roles.cache.has(id));
    if (roles.length && !roles.some(id => member.roles.cache.has(id))) {
        return notify(state.channel, `${member}, tu n'as pas le rôle demandé pour créer un salon.`);
    }
    if (conf.max && Object.values(data.temp).filter(t => t.guildId === guild.id).length >= conf.max) {
        return notify(state.channel, `${member}, il y a déjà ${conf.max} salons ouverts, réessaie plus tard.`);
    }

    const existing = Object.entries(data.temp).find(([id, t]) => t.ownerId === member.id && t.guildId === guild.id && guild.channels.cache.has(id));
    if (existing) return member.voice.setChannel(existing[0]).catch(() => {});

    if (creating.has(member.id)) return;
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
            return notify(generator, `Je ne peux pas créer votre salon : il me manque la permission **${missing.map(f => names[f]).join(", ")}** (sur le générateur ou sa catégorie).`);
        }

        const category = guild.channels.cache.get(conf.category) || generator.parent;
        const overwrites = category?.permissionOverwrites.cache ?? new Map();
        const permissionOverwrites = [...overwrites.values()]
            .filter(o => o.id !== member.id)
            .map(o => ({ id: o.id, type: o.type, allow: o.allow, deny: o.deny }));
        const over = PRIVACY[conf.privacy]?.over;
        if (over && conf.privacy !== "public") {
            const flags = { Connect: P.Connect, ViewChannel: P.ViewChannel };
            const closed = Object.keys(over).filter(k => over[k] === false).reduce((bits, k) => bits | flags[k], 0n);
            const every = permissionOverwrites.find(o => o.id === guild.id);
            const allow = BigInt(every?.allow?.bitfield ?? 0n) & ~closed;
            const deny = BigInt(every?.deny?.bitfield ?? 0n) | closed;
            if (every) Object.assign(every, { allow, deny });
            else permissionOverwrites.push({ id: guild.id, type: OverwriteType.Role, allow, deny });
            // Le bot doit toujours pouvoir gérer un salon fermé.
            permissionOverwrites.push({ id: client.user.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.Connect, P.MoveMembers, P.ManageChannels] });
        }
        permissionOverwrites.push({ id: member.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.Connect, P.Speak] });

        const channel = await guild.channels.create({
            name: nameFor(conf, member),
            type: ChannelType.GuildVoice,
            parent: category?.id ?? null,
            userLimit: conf.limit || 0,
            bitrate: conf.bitrate ? Math.min(conf.bitrate * 1000, guild.maximumBitrate || 96000) : generator.bitrate,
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
            return notify(generator, `Je n'ai pas pu vous déplacer dans votre salon (${moveError.code === 50013 ? "permission manquante : Déplacer des membres / Se connecter" : moveError.message}).`);
        }

        if (conf.welcome) await channel.send({ content: conf.welcome.replace(/\{pseudo\}/gi, `<@${member.id}>`).replace(/\{serveur\}/gi, guild.name), allowedMentions: { users: [member.id] } }).catch(() => {});
        if (conf.panel !== false) await channel.send(panelPayload()).catch(e => console.log("[TEMPVOC] envoi du panneau impossible :", e.message));
    } catch (e) {
        console.log("[TEMPVOC] creation impossible :", e.message);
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
    if (generatorId && newState.channelId === generatorId && oldState.channelId !== newState.channelId) {
        await createFor(client, newState);
    }

    if (oldState.channelId && oldState.channelId !== newState.channelId && data.temp[oldState.channelId]) {
        const channel = oldState.channel;
        const delay = (confOf(client, newState.guild.id).delay || 0) * 1000;
        if (delay) await new Promise(r => setTimeout(r, delay));
        if (channel && channel.members.size === 0 && db.get().temp[channel.id]) await deleteTemp(channel);
    }
}

async function sweep(client) {
    const data = db.get();
    for (const [id, t] of Object.entries(data.temp)) {
        const guild = client.guilds.cache.get(t.guildId);
        const channel = guild ? await guild.channels.fetch(id).catch(() => null) : null;
        if (!channel) { delete data.temp[id]; continue; }
        if (channel.members.size === 0) await deleteTemp(channel);
    }
    db.save();
}

const deny = (i, t) => i.reply(msg(fail(t), { ephemeral: true }));

function ask(t, row) {
    const [title, body] = t.split(" · ");
    return card({ title, body, rows: [row], footer: null }, { ephemeral: true });
}

const USER_ACTIONS = {
    allow:    { ph: "Membres à autoriser",       title: "Autoriser · Choisissez les membres qui pourront entrer.", max: 5 },
    revoke:   { ph: "Membres à retirer",          title: "Retirer l'accès · Choisissez les membres dont l'autorisation est annulée.", max: 5 },
    invite:   { ph: "Membres à inviter",          title: "Inviter · Les membres sont autorisés et prévenus en message privé.", max: 5 },
    kick:     { ph: "Membres à expulser",         title: "Expulser · Les membres choisis sont déconnectés du salon.", max: 5 },
    block:    { ph: "Membres à bloquer",          title: "Bloquer · Les membres choisis ne pourront plus voir ni rejoindre le salon.", max: 5 },
    unblock:  { ph: "Membres à débloquer",        title: "Débloquer · Levez le blocage de ces membres.", max: 5 },
    transfer: { ph: "Nouveau propriétaire",       title: "Transférer · Choisissez le nouveau propriétaire (il doit être dans le salon).", max: 1 }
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

const NOT_OWNER = "Seul le propriétaire de ce salon peut faire ça. Si le propriétaire est parti, utilisez **Récupérer**.";

async function handle(client, interaction) {
    if (interaction.isChannelSelectMenu() && interaction.customId === "settempvoc_select") {
        if (!client.config.owners.includes(interaction.user.id)) return deny(interaction, "Vous devez être le propriétaire du bot.");
        const channel = interaction.channels.first();
        db.get().generators[interaction.guildId] = channel.id;
        db.save();
        return interaction.update(msg(done("Vocaux temporaires activés", [
            `**Générateur :** <#${channel.id}>\n**Catégorie des salons créés :** ${channel.parentId ? `<#${channel.parentId}>` : "aucune (racine du serveur)"}`,
            "Rejoignez ce salon pour créer votre vocal."
        ])));
    }

    const id = interaction.customId ?? "";
    const m = id.match(/^tv([sm]?)_(\w+)$/);
    if (!m) return;
    const kind = m[1], action = m[2];

    const { channel, temp } = context(interaction);
    if (!temp) return deny(interaction, "Rejoignez d'abord votre salon vocal temporaire pour utiliser ce panneau.");

    const isOwner = temp.ownerId === interaction.user.id;
    const ownerFree = ["info", "members", "claim"];
    if (!isOwner && !ownerFree.includes(action)) return deny(interaction, NOT_OWNER);

    if (kind === "" && interaction.isButton()) {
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
                return interaction.reply(ask("Confidentialité · Choisissez qui peut voir et rejoindre votre salon.",
                    new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId("tvs_privacy").setPlaceholder("Choisir le mode")
                        .addOptions(Object.entries(PRIVACY).map(([v, o]) => ({ label: o.label, description: o.desc, value: v }))))));
            case "region":
                return interaction.reply(ask("Région · Choisissez la région du serveur vocal.",
                    new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId("tvs_region").setPlaceholder("Choisir la région")
                        .addOptions(REGIONS.map(([value, label]) => ({ label, value }))))));
            case "members": {
                const list = [...channel.members.values()].map(mb => `- ${mb}${mb.id === temp.ownerId ? " (propriétaire)" : ""}`);
                return interaction.reply(msg({ title: `Membres présents (${list.length})`, body: list.join("\n"), footer: "Utilisez Expulser ou Bloquer pour gérer un membre." }, { ephemeral: true }));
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
                if (isOwner) return deny(interaction, "Vous êtes déjà le propriétaire de ce salon.");
                if (channel.members.has(temp.ownerId)) return deny(interaction, "Le propriétaire est toujours dans le salon, il n'est pas abandonné.");
                temp.ownerId = interaction.user.id;
                db.save();
                await channel.permissionOverwrites.edit(interaction.user.id, { ViewChannel: true, Connect: true, Speak: true }).catch(() => {});
                return interaction.reply(msg(done("Salon récupéré", `Vous êtes maintenant le propriétaire de ${channel}.`), { ephemeral: true }));
            }
            case "delete":
                return interaction.reply(ask("Supprimer · Cette action ferme définitivement le salon.",
                    new ActionRowBuilder().addComponents(btn("tv_delconfirm", "Confirmer la suppression", ButtonStyle.Danger))));
            case "delconfirm":
                await interaction.update(edit(done("Salon supprimé", "Le salon a été fermé définitivement.")));
                return deleteTemp(channel);
            default:
                if (USER_ACTIONS[action]) {
                    const a = USER_ACTIONS[action];
                    return interaction.reply(ask(a.title, new ActionRowBuilder().addComponents(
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
            return interaction.update(edit(done("Confidentialité modifiée", `**${p.label}** · ${p.desc}`)));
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
            if (!target || target.bot) return interaction.update(edit(fail("Choisissez un membre (pas un bot).")));
            if (!channel.members.has(target.id)) return interaction.update(edit(fail("Le nouveau propriétaire doit être dans le salon.")));
            temp.ownerId = target.id;
            db.save();
            await channel.permissionOverwrites.edit(target.id, { ViewChannel: true, Connect: true, Speak: true }).catch(() => {});
            return interaction.update(edit(done("Propriété transférée", `Nouveau propriétaire : ${target}`)));
        }
        if (!ids.length) return interaction.update(edit(fail("Aucun membre valide sélectionné (vous ne pouvez pas vous cibler).")));

        let ok = 0, dm = 0;
        for (const uid of ids) {
            try {
                if (action === "allow" || action === "invite") {
                    await channel.permissionOverwrites.edit(uid, { ViewChannel: true, Connect: true });
                    if (action === "invite") {
                        const user = interaction.users.get(uid);
                        if (await user.send(card({ title: "Invitation", body: `**${interaction.user.username}** vous invite dans son salon vocal.`, rows: [linkRow("Rejoindre le salon", channel.url)] })).then(() => true).catch(() => false)) dm++;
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
            } catch { }
        }
        const label = { allow: "autorisé(s)", revoke: "retiré(s)", invite: "invité(s)", kick: "expulsé(s)", block: "bloqué(s)", unblock: "débloqué(s)" }[action];
        return interaction.update(edit(done("Accès mis à jour", `**${ok}** membre(s) ${label}.${action === "invite" ? ` MP envoyés : ${dm}.` : ""}`)));
    }

    if (kind === "m" && interaction.isModalSubmit()) {
        const value = interaction.fields.getTextInputValue("value").trim();
        if (action === "name") {
            const name = value.slice(0, 100);
            if (!name) return deny(interaction, "Entrez un nom de salon valide.");
            try { await channel.setName(name); }
            catch { return deny(interaction, "Impossible de renommer le salon (Discord limite à 2 changements toutes les 10 minutes)."); }
            return interaction.reply(msg(done("Salon renommé", `Nouveau nom : **${name}**`), { ephemeral: true }));
        }
        if (action === "limit") {
            const n = parseInt(value, 10);
            if (!Number.isInteger(n) || n < 0 || n > 99) return deny(interaction, "Entrez un nombre entre 0 et 99.");
            try { await channel.setUserLimit(n); }
            catch { return deny(interaction, "Impossible de modifier la limite."); }
            return interaction.reply(msg(done("Limite modifiée", `Places : **${n || "illimitées"}**`), { ephemeral: true }));
        }
    }
}

module.exports = { PRIVACY, onVoiceState, sweep, handle, panelPayload };
