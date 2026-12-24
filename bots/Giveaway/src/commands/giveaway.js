const {
    SlashCommandBuilder,
    PermissionsBitField,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    MessageFlags
} = require("discord.js");
const { card, note, error, success, imageOf } = require("../utils/v2");
const giveaway = require("../giveaway");
const panelStore = require("../panelstore");

const state = (guildId) => panelStore.get(guildId);

const DEFAULT_TITLE = "🎉 **GIVEAWAY** 🎉";
const DEFAULT_REACTION = "🎉";

const MENU_OPTIONS = [
    { label: "Modifier le salon", value: "channel" },
    { label: "Modifier le prix à gagner", value: "prix" },
    { label: "Modifier le titre du message", value: "title" },
    { label: "Modifier la description du message", value: "description" },
    { label: "Modifier la réaction du giveaway", value: "reaction" },
    { label: "Modifier le mode de participation", value: "mode" },
    { label: "Modifier le temps du giveaway", value: "end" },
    { label: "Modifier le nombre de gagnants", value: "winners" },
    { label: "Modifier le rôle requis", value: "role" },
    { label: "Modifier l'âge minimum du compte", value: "age" },
    { label: "Modifier les chances bonus par rôle", value: "bonus" },
    { label: "Activer/désactiver : boosters uniquement", value: "boosters" },
    { label: "Activer/désactiver le lanceur", value: "onoff" },
    { label: "Modifier le gagnant imposé", value: "impose" },
    { label: "Lancer le giveaway", value: "send" }
];

function msToTime(ms) {
    if (!ms || isNaN(ms)) return "12h";

    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (days > 0) return `${days}j ${hours % 24}h`;
    if (hours > 0) return `${hours}h ${minutes % 60}m`;
    if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
    return `${seconds}s`;
}

function parseDuration(client, input) {
    const parts = input.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return null;
    let total = 0;
    for (const part of parts) {
        // Accepte aussi les jours en francais (1j, 7j) en plus du format de ms (1d, 12h, 30m).
        const value = client.ms(part.replace(/^(\d+(?:[.,]\d+)?)j$/i, '$1d'));
        if (typeof value !== "number" || isNaN(value) || value <= 0) return null;
        total += value;
    }
    return total > 0 ? total : null;
}

function buildPanel(guild, customId, disabled = false) {
    const s = state(guild.id);
    const channel = guild.channels.cache.get(s.channel);
    const lanceur = s.lanceur ? guild.members.cache.get(s.lanceur) : null;
    const impose = s.impose ? guild.members.cache.get(s.impose) : null;
    const reaction = s.reaction ?? DEFAULT_REACTION;
    const mode = s.mode === "button" ? "button" : "reaction";
    const role = s.roleId ? guild.roles.cache.get(s.roleId) : null;
    const minAge = Math.max(0, Number(s.minAgeDays) || 0);
    const defaultDescription = mode === "button"
        ? "Clique sur Participer pour tenter ta chance !"
        : `Réagis avec ${reaction} pour participer au giveaway`;

    const message = [
        `**Titre du message** : \`${s.title ?? DEFAULT_TITLE}\``,
        `**Description du message** : \`${s.description ?? defaultDescription}\``,
        `**Réaction** : ${reaction.startsWith("<") ? reaction : `\`${reaction}\``}`,
        `**Mode de participation** : \`${mode === "button" ? "Bouton Participer" : "Réaction"}\``
    ];
    const rules = [
        `**Se termine dans** : \`${s.end ? msToTime(s.end) : "12h"}\``,
        `**Nombre de gagnants** : \`${s.winners ?? 1}\``,
        `**Rôle requis** : ${s.roleId ? (role ? `<@&${role.id}>` : "`Rôle introuvable`") : "`Aucun`"}`,
        `**Âge minimum du compte** : ${minAge > 0 ? `\`${minAge} jour${minAge > 1 ? "s" : ""}\`` : "`Aucun`"}`,
        `**Boosters uniquement** : \`${s.boostersOnly ? "Oui" : "Non"}\``,
        `**Chances bonus** : ${giveaway.bonusLabel(s.bonus) || "`Aucune`"}`,
        `**Lanceur du giveaway** : ${s.lanceur ? (lanceur ?? `<@${s.lanceur}>`) : "`Non`"}`,
        `**Gagnant imposé** : ${impose ?? "`Non`"}`
    ];

    const row = new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId(customId)
            .setMinValues(1)
            .setMaxValues(1)
            .setDisabled(disabled)
            .setPlaceholder("Veuillez choisir une option")
            .setOptions(MENU_OPTIONS)
    );

    return card({
        title: "Configuration du giveaway",
        desc: "Choisis une option dans le menu pour la modifier.",
        thumb: imageOf(guild),
        body: [
            `**Salon** : ${channel ?? "`Aucun`"}\n**Prix** : ${s.prix ? `\`${s.prix}\`` : "`Aucun`"}`,
            `### Message\n${message.join("\n")}`,
            `### Règles\n${rules.join("\n")}`
        ],
        rows: [row]
    });
}

const PROMPTS = {
    channel: {
        question: "Dans quel salon voulez-vous envoyer le giveaway ?",
        apply: async (answer, s, { guild }) => {
            const content = answer.content.trim();
            let channel = answer.mentions.channels.first() || guild.channels.cache.get(content);
            if (!channel && /^\d+$/.test(content)) channel = await guild.channels.fetch(content).catch(() => null);
            if (!channel) return `Aucun salon trouvé pour \`${answer.content || "rien"}\`.`;
            if (typeof channel.isTextBased === "function" && !channel.isTextBased()) return "Ce salon n'est pas un salon textuel.";
            s.channel = channel.id;
        }
    },
    prix: {
        question: "Quel sera le prix à gagner ?",
        apply: (answer, s) => {
            const value = answer.content.trim();
            if (!value) return "Le prix ne peut pas être vide.";
            s.prix = value;
        }
    },
    title: {
        question: "Quel sera le titre du message ?",
        apply: (answer, s) => {
            const value = answer.content.trim();
            if (!value) return "Le titre ne peut pas être vide.";
            s.title = value;
        }
    },
    description: {
        question: "Quelle sera la description du message ?",
        apply: (answer, s) => {
            const value = answer.content.trim();
            if (!value) return "La description ne peut pas être vide.";
            s.description = value;
        }
    },
    reaction: {
        question: "Quelle sera la réaction du giveaway ? (emoji de la réaction ou du bouton)",
        apply: (answer, s, { guild }) => {
            const emoji = answer.content.trim();
            const parsed = giveaway.parseEmoji(emoji);
            if (!parsed) return "Emoji invalide. Utilise un emoji classique ou un emoji personnalisé du serveur.";
            if (parsed.id && !guild.emojis.cache.has(parsed.id)) return "Cet emoji personnalisé n'appartient pas à ce serveur.";
            s.reaction = emoji;
        }
    },
    mode: {
        question: "Quel mode de participation ? (`reaction` ou `bouton`)",
        apply: (answer, s) => {
            const value = answer.content.trim().toLowerCase();
            if (["reaction", "réaction", "react"].includes(value)) s.mode = "reaction";
            else if (["bouton", "button", "bouton participer"].includes(value)) s.mode = "button";
            else return "Mode invalide. Indique `reaction` ou `bouton`.";
        }
    },
    end: {
        question: "Combien de temps va durer le giveaway ?",
        apply: (answer, s, { client }) => {
            const duration = parseDuration(client, answer.content);
            if (!duration) return "Veuillez indiquer un temps valide (ex : `1h`, `3h 50m`, `7j`).";
            s.end = duration;
        }
    },
    winners: {
        question: "Combien y aura-t-il de gagnants ?",
        apply: (answer, s) => {
            const n = Number(answer.content.trim());
            if (!Number.isInteger(n) || n < 1) return "Veuillez indiquer un nombre valide.";
            s.winners = n;
        }
    },
    role: {
        question: "Quel rôle est requis pour participer ? (`delete` pour supprimer)",
        apply: async (answer, s, { guild }) => {
            const content = answer.content.trim();
            if (content.toLowerCase() === "delete") { delete s.roleId; return; }
            let role = answer.mentions.roles.first() || guild.roles.cache.get(content);
            if (!role && /^\d+$/.test(content)) role = await guild.roles.fetch(content).catch(() => null);
            if (!role) return `Aucun rôle trouvé pour \`${answer.content || "rien"}\`.`;
            s.roleId = role.id;
        }
    },
    bonus: {
        question: "Quel rôle a plus de chances, et combien de participations compte-t-il ? Ex. `@Booster 3` (3 chances au lieu d'une). Même rôle avec `1` pour le retirer, `delete` pour tout retirer. 5 rôles maximum.",
        apply: async (answer, s, { guild }) => {
            const content = answer.content.trim();
            if (content.toLowerCase() === "delete") { delete s.bonus; return; }
            const parts = content.split(/\s+/);
            const n = Number(parts[parts.length - 1]);
            const ref = parts.slice(0, -1).join(" ").replace(/[<@&>]/g, "");
            let role = answer.mentions.roles.first() || guild.roles.cache.get(ref);
            if (!role && /^\d+$/.test(ref)) role = await guild.roles.fetch(ref).catch(() => null);
            if (!role) return `Aucun rôle trouvé. Exemple : \`@Booster 3\`.`;
            if (!Number.isInteger(n) || n < 1 || n > 10) return "Le nombre de chances doit être entre 1 et 10.";
            const list = (Array.isArray(s.bonus) ? s.bonus : []).filter((b) => b.roleId !== role.id);
            if (n > 1) {
                if (list.length >= 5) return "5 rôles bonus maximum. Retire-en un d'abord (même rôle avec `1`).";
                list.push({ roleId: role.id, entries: n });
            }
            if (list.length) s.bonus = list; else delete s.bonus;
        }
    },
    age: {
        question: "Quel âge minimum doit avoir le compte pour participer ? (en jours, `delete` ou `0` pour supprimer)",
        apply: (answer, s) => {
            const content = answer.content.trim().toLowerCase();
            if (content === "delete" || content === "0") { s.minAgeDays = 0; return; }
            const n = Number(content);
            if (!Number.isInteger(n) || n < 1 || n > 365) return "Veuillez indiquer un nombre de jours entre 1 et 365.";
            s.minAgeDays = n;
        }
    },
    impose: {
        question: "Qui sera le gagnant du giveaway ? (`delete` pour supprimer)",
        apply: async (answer, s, { guild }) => {
            const content = answer.content.trim();
            if (content === "delete") { s.impose = false; return; }
            let member = answer.mentions.members.first() || guild.members.cache.get(content);
            if (!member && /^\d+$/.test(content)) member = await guild.members.fetch(content).catch(() => null);
            if (!member) return `Aucun membre trouvé pour \`${answer.content || "rien"}\`.`;
            s.impose = member.id;
        }
    }
};

async function runPanel(client, ctx) {
    const customId = `giveaway-${ctx.id}`;
    const msg = await ctx.open(buildPanel(ctx.guild, customId));
    const refresh = (disabled) => msg.edit(buildPanel(ctx.guild, customId, disabled)).catch(() => null);

    const flash = async (body, view = error) => {
        const m = await ctx.tell(view(body)).catch(() => null);
        if (m) setTimeout(() => { Promise.resolve(ctx.dismiss(m)).catch(() => null); }, 5000);
    };

    const collector = msg.createMessageComponentCollector({ time: 1000 * 60 * 5 });
    collector.on("end", () => refresh(true));
    let launching = false;

    collector.on("collect", async i => {
        if (i.user.id !== ctx.user.id) return i.reply(error("Vous ne pouvez pas utiliser ce menu.", { ephemeral: true })).catch(() => null);
        await i.deferUpdate().catch(() => null);

        const s = state(ctx.guild.id);
        const choice = i.values[0];

        const entry = PROMPTS[choice];
        if (entry) {
            if (collector.ended) return null;
            await refresh(true);
            let question;
            try {
                question = await ctx.tell(note(entry.question));
                const collected = await ctx.channel.awaitMessages({
                    filter: m => m.author.id === ctx.user.id,
                    max: 1,
                    time: 60000
                }).catch(() => null);
                const answer = collected?.first();
                if (answer) {
                    const error = await entry.apply(answer, s, { client, guild: ctx.guild });
                    answer.delete().catch(() => null);
                    if (error) await flash(error);
                    else panelStore.save();
                }
            } catch (err) {
                console.log(`[GIVEAWAY] ${err}`);
            } finally {
                if (question) {
                    try { await ctx.dismiss(question); } catch {}
                }
            }
            if (!collector.ended) return refresh(false);
            return null;
        }

        if (choice === "onoff") {
            s.lanceur = s.lanceur ? false : ctx.user.id;
            panelStore.save();
            return refresh(false);
        }

        if (choice === "boosters") {
            s.boostersOnly = !s.boostersOnly;
            panelStore.save();
            return refresh(false);
        }

        if (choice === "send") {
            if (launching) return null;
            const channel = ctx.guild.channels.cache.get(s.channel);
            if (!channel) return flash("Veuillez d'abord configurer un salon.");
            if (typeof channel.isTextBased === "function" && !channel.isTextBased()) return flash("Le salon choisi n'est pas un salon textuel.");
            if (!s.prix) return flash("Veuillez d'abord indiquer un prix à gagner.");
            if (s.roleId && !ctx.guild.roles.cache.has(s.roleId)) return flash("Le rôle requis n'existe plus. Modifie-le ou supprime-le.");
            const me = ctx.guild.members.me;
            if (me && channel.permissionsFor?.(me) && !channel.permissionsFor(me).has([PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages])) {
                return flash(`Je ne peux pas envoyer de messages dans ${channel}.`);
            }

            const mode = s.mode === "button" ? "button" : "reaction";
            const winners = parseInt(s.winners ?? 1, 10);
            const reaction = s.reaction ?? DEFAULT_REACTION;

            launching = true;
            try {
                await giveaway.create(client, ctx.guild, ctx.user, {
                    channel,
                    prize: s.prix,
                    durationMs: s.end ?? client.ms("12h"),
                    winnersCount: winners,
                    mode,
                    roleId: s.roleId || null,
                    minAgeDays: s.minAgeDays || 0,
                    boostersOnly: !!s.boostersOnly,
                    bonus: s.bonus,
                    title: s.title || null,
                    description: s.description || null,
                    emoji: reaction,
                    showHost: !!s.lanceur,
                    hostId: ctx.user.id,
                    imposedId: s.impose || null
                });
            } catch (err) {
                launching = false;
                console.log(`[GIVEAWAY] ${err}`);
                return flash(err?.message || "Impossible de lancer le giveaway. Vérifiez les permissions du bot dans ce salon.");
            }

            await flash(`Rendez-vous dans le salon ${channel}.`, (body) => success("Giveaway lancé", body));
            collector.stop();
            return null;
        }
    });
}

module.exports = {
    name: "giveaway",
    description: "Envoie un panel pour créer un giveaway",
    arguments: "",
    aliases: [],
    permissions: [PermissionsBitField.Flags.ManageMessages],
    guildOwnerOnly: false,
    botOwnerOnly: false,

    async execute(client, message, args, db) {
        return runPanel(client, {
            id: message.id,
            guild: message.guild,
            channel: message.channel,
            user: message.author,
            open: (p) => message.channel.send(p),
            tell: (p) => message.channel.send(p),
            dismiss: (m) => m.delete().catch(() => null)
        });
    },

    async executeSlash(client, interaction, db) {
        return runPanel(client, {
            id: interaction.id,
            guild: interaction.guild,
            channel: interaction.channel,
            user: interaction.user,
            open: async (p) => {
                await interaction.reply(p);
                return interaction.fetchReply();
            },
            tell: (p) => interaction.followUp({ ...p, flags: p.flags | MessageFlags.Ephemeral }),
            dismiss: (m) => interaction.deleteReply(m).catch(() => null)
        });
    },

    get data() {
        return new SlashCommandBuilder()
            .setName(this.slashName ?? this.name)
            .setDescription(this.description)
            .setDefaultMemberPermissions(this.permissions.length ? this.permissions[0] : 0)
    }
}
