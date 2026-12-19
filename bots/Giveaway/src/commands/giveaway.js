const {
    SlashCommandBuilder,
    PermissionsBitField,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    ContainerBuilder,
    MessageFlags
} = require("discord.js");
const { COLOR, text, separator, payload, note } = require("../utils/v2");

const data = {};
const state = (guildId) => (data[guildId] ??= {});

const DEFAULT_TITLE = "🎉 **GIVEAWAY** 🎉";
const DEFAULT_REACTION = "🎉";

const MENU_OPTIONS = [
    { label: "Modifier le salon", value: "channel" },
    { label: "Modifier le prix à gagner", value: "prix" },
    { label: "Modifier le titre du message", value: "title" },
    { label: "Modifier la description du message", value: "description" },
    { label: "Modifier la réaction du giveaway", value: "reaction" },
    { label: "Modifier le temps du giveaway", value: "end" },
    { label: "Modifier le nombre de gagnants", value: "winners" },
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
        const value = client.ms(part);
        if (typeof value !== "number" || isNaN(value)) return null;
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

    const lines = [
        `**Salon** : ${channel ?? "`Aucun`"}`,
        `**Prix** : ${s.prix ? `\`${s.prix}\`` : "`Aucun`"}`,
        `**Titre du message** : \`${s.title ?? DEFAULT_TITLE}\``,
        `**Description du message** : \`${s.description ?? `Réagis avec ${DEFAULT_REACTION} pour participer au giveaway`}\``,
        `**Réaction** : ${reaction.startsWith("<") ? reaction : `\`${reaction}\``}`,
        `**Se termine dans** : \`${s.end ? msToTime(s.end) : "12h"}\``,
        `**Nombre de gagnants** : \`${s.winners ?? 1}\``,
        `**Lanceur du giveaway** : ${lanceur ?? "`Non`"}`,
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

    const container = new ContainerBuilder()
        .setAccentColor(COLOR)
        .addTextDisplayComponents(text("## Settings Giveaway"))
        .addSeparatorComponents(separator())
        .addTextDisplayComponents(text(lines.join("\n")))
        .addSeparatorComponents(separator())
        .addActionRowComponents(row);

    return payload(container);
}

const PROMPTS = {
    channel: {
        question: "Dans quel salon voulez-vous envoyer le giveaway ?",
        apply: (answer, s, { guild }) => {
            const channel = answer.mentions.channels.first() || guild.channels.cache.get(answer.content.trim());
            if (!channel) return `Aucun salon trouvé pour \`${answer.content || "rien"}\`.`;
            s.channel = channel.id;
        }
    },
    prix: {
        question: "Quel sera le prix à gagner ?",
        apply: (answer, s) => { s.prix = answer.content; }
    },
    title: {
        question: "Quel sera le titre du message ?",
        apply: (answer, s) => { s.title = answer.content; }
    },
    description: {
        question: "Quelle sera la description du message ?",
        apply: (answer, s) => { s.description = answer.content; }
    },
    reaction: {
        question: "Quelle sera la réaction du giveaway ?",
        apply: async (answer, s) => {
            const emoji = answer.content.trim();
            try {
                await answer.react(emoji);
            } catch {
                return "Le bot n'a pas pu réagir avec cet emoji.";
            }
            s.reaction = emoji;
        }
    },
    end: {
        question: "Combien de temps va durer le giveaway ?",
        apply: (answer, s, { client }) => {
            const duration = parseDuration(client, answer.content);
            if (!duration) return "Veuillez indiquer un temps valide (ex : `1h`, `3h 50m`, `7d`).";
            s.end = duration;
        }
    },
    winners: {
        question: "Combien y aura-t-il de gagnants ?",
        apply: (answer, s) => {
            const n = parseInt(answer.content);
            if (isNaN(n) || n < 1) return "Veuillez indiquer un nombre valide.";
            s.winners = n;
        }
    },
    impose: {
        question: "Qui sera le gagnant du giveaway ? (`delete` pour supprimer)",
        apply: (answer, s, { guild }) => {
            if (answer.content.trim() === "delete") { s.impose = false; return; }
            const member = answer.mentions.members.first() || guild.members.cache.get(answer.content.trim());
            if (!member) return `Aucun membre trouvé pour \`${answer.content || "rien"}\`.`;
            s.impose = member.id;
        }
    }
};

async function runPanel(client, ctx) {
    const customId = `giveaway-${ctx.id}`;
    const msg = await ctx.open(buildPanel(ctx.guild, customId));
    const refresh = (disabled) => msg.edit(buildPanel(ctx.guild, customId, disabled)).catch(() => null);

    const flash = async (body) => {
        const m = await ctx.tell(note(body)).catch(() => null);
        if (m) setTimeout(() => ctx.dismiss(m), 5000);
    };

    const collector = msg.createMessageComponentCollector({ time: 1000 * 60 * 5 });
    collector.on("end", () => refresh(true));

    collector.on("collect", async i => {
        if (i.user.id !== ctx.user.id) return i.reply(note("Vous ne pouvez pas utiliser ce menu.", { ephemeral: true })).catch(() => null);
        await i.deferUpdate().catch(() => null);

        const s = state(ctx.guild.id);
        const choice = i.values[0];

        const entry = PROMPTS[choice];
        if (entry) {
            await refresh(true);
            const question = await ctx.tell(note(entry.question));
            const collected = await ctx.channel.awaitMessages({
                filter: m => m.author.id === ctx.user.id,
                max: 1,
                time: 60000
            }).catch(() => null);
            const answer = collected?.first();

            await ctx.dismiss(question);
            if (answer) {
                const error = await entry.apply(answer, s, { client, guild: ctx.guild });
                answer.delete().catch(() => null);
                if (error) flash(error);
            }
            return refresh(false);
        }

        if (choice === "onoff") {
            s.lanceur = s.lanceur ? false : ctx.user.id;
            return refresh(false);
        }

        if (choice === "send") {
            const channel = ctx.guild.channels.cache.get(s.channel);
            if (!channel) return flash("Veuillez d'abord configurer un salon.");
            if (!s.prix) return flash("Veuillez d'abord indiquer un prix à gagner.");

            const impose = s.impose ? ctx.guild.members.cache.get(s.impose) : null;
            const winners = parseInt(s.winners ?? 1);
            const reaction = s.reaction ?? DEFAULT_REACTION;

            try {
                await client.giveawaysManager.start(channel, {
                    prize: s.prix,
                    duration: s.end ?? client.ms("12h"),
                    winnerCount: winners,
                    hostedBy: s.lanceur ? ctx.user : false,
                    reaction,

                    messages: {
                        drawing: `Se termine: {timestamp}`,
                        giveaway: s.title ?? DEFAULT_TITLE,
                        giveawayEnded: `🎉 **GIVEAWAY TERMINÉ** 🎉`,
                        timeRemaining: 'Temps restant: **{duration}**',
                        inviteToParticipate: s.description ?? `Réagis avec ${reaction} pour participer au giveaway !`,
                        embedColor: COLOR,
                        winMessage: `Félicitations, ${impose ?? "{winners}"} ! Vous avez gagné **${s.prix}** !`,
                        noWinner: 'Giveaway annulé, aucun participant valide.',
                        hostedBy: `Organisé par: ${ctx.user}`,
                        winners: `Gagnant${winners > 1 ? "s" : ""}`,
                        endedAt: 'Terminé le'
                    }
                });
            } catch (err) {
                console.log(`[GIVEAWAY] ${err}`);
                return flash("Impossible de lancer le giveaway. Vérifiez les permissions du bot dans ce salon.");
            }

            return flash(`Giveaway lancé dans le salon ${channel}.`);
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
