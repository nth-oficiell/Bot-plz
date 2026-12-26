const { ActionRowBuilder, StringSelectMenuBuilder } = require('discord.js');
const { P, hasModAccess, parseDuration, fmtDuration } = require('./slash-core');
const { td, sep, V2, ContainerBuilder } = require('./ui');
const giveaway = require('./giveaway');

const NO_MENTIONS = { parse: [] };
const MIN_MS = 10 * 1000;
const MAX_MS = 60 * 24 * 3600 * 1000;
const DEFAULT_TITLE = '🎉 **GIVEAWAY** 🎉';
const DEFAULT_EMOJI = '🎉';

const MENU_OPTIONS = [
  { label: 'Modifier le salon', value: 'channel' },
  { label: 'Modifier le prix à gagner', value: 'prix' },
  { label: 'Modifier le titre du message', value: 'title' },
  { label: 'Modifier la description du message', value: 'description' },
  { label: 'Modifier la réaction du giveaway', value: 'reaction' },
  { label: 'Modifier le temps du giveaway', value: 'end' },
  { label: 'Modifier le nombre de gagnants', value: 'winners' },
  { label: 'Modifier le rôle requis', value: 'role' },
  { label: 'Être en vocal au tirage (oui/non)', value: 'vocal' },
  { label: 'Modifier le statut requis', value: 'statut' },
  { label: 'Activer/désactiver le lanceur', value: 'onoff' },
  { label: 'Modifier le gagnant imposé', value: 'impose' },
  { label: 'Lancer le giveaway', value: 'send' }
];

// Réglages mémorisés par serveur (comme un brouillon de giveaway)
const drafts = new Map();
const draft = (guildId) => {
  if (!drafts.has(guildId)) drafts.set(guildId, {});
  return drafts.get(guildId);
};

// Aucune couleur d'accent
const note = (text) => {
  const c = new ContainerBuilder().addTextDisplayComponents(td(text));
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
};

function parseTotalDuration(input) {
  const parts = String(input || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return null;
  let total = 0;
  for (const part of parts) {
    const v = parseDuration(part);
    if (!v) return null;
    total += v;
  }
  return total >= MIN_MS && total <= MAX_MS ? total : null;
}

function buildPanel(guild, customId, disabled = false) {
  const s = draft(guild.id);
  const channel = guild.channels.cache.get(s.channel);
  const emoji = s.emoji ?? DEFAULT_EMOJI;
  const lines = [
    `**Salon** : ${channel ?? '`Aucun`'}`,
    `**Prix** : ${s.prix ? `\`${s.prix}\`` : '`Aucun`'}`,
    `**Titre du message** : \`${s.title ?? DEFAULT_TITLE}\``,
    `**Description du message** : \`${s.description ?? `Clique sur ${DEFAULT_EMOJI} pour participer au giveaway !`}\``,
    `**Réaction** : ${emoji.startsWith('<') ? emoji : `\`${emoji}\``}`,
    `**Se termine dans** : \`${fmtDuration(s.end ?? 12 * 3600 * 1000)}\``,
    `**Nombre de gagnants** : \`${s.winners ?? 1}\``,
    `**Rôle requis** : ${s.roleId ? `<@&${s.roleId}>` : '`Aucun`'}`,
    `**Être en vocal au tirage** : \`${s.vocal ? 'Oui' : 'Non'}\``,
    `**Statut requis** : ${s.statut ? `\`${s.statut}\`` : '`Aucun`'}`,
    `**Lanceur du giveaway** : ${s.lanceur ? `<@${s.lanceur}>` : '`Non`'}`,
    `**Gagnant imposé** : ${s.impose ? `<@${s.impose}>` : '`Non`'}`
  ];
  const row = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(customId)
      .setMinValues(1)
      .setMaxValues(1)
      .setDisabled(disabled)
      .setPlaceholder('Veuillez choisir une option')
      .setOptions(MENU_OPTIONS)
  );
  const c = new ContainerBuilder()
    .addTextDisplayComponents(td('## 🎁 Settings Giveaway'))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(lines.join('\n')))
    .addSeparatorComponents(sep())
    .addActionRowComponents(row);
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
}

const PROMPTS = {
  channel: {
    question: 'Dans quel salon voulez-vous envoyer le giveaway ?',
    apply: (a, s, { guild }) => {
      const ch = a.mentions.channels.first() || guild.channels.cache.get(a.content.trim());
      if (!ch || !ch.isTextBased()) return `Aucun salon trouvé pour \`${a.content || 'rien'}\`.`;
      s.channel = ch.id;
    }
  },
  prix: {
    question: 'Quel sera le prix à gagner ?',
    apply: (a, s) => {
      const v = a.content.trim();
      if (!v || v.length > 100) return 'Le prix doit faire entre 1 et 100 caractères.';
      s.prix = v;
    }
  },
  title: {
    question: 'Quel sera le titre du message ? (`delete` pour remettre celui par défaut)',
    apply: (a, s) => {
      const v = a.content.trim();
      if (v === 'delete') { delete s.title; return; }
      if (!v || v.length > 150) return 'Le titre doit faire entre 1 et 150 caractères.';
      s.title = v;
    }
  },
  description: {
    question: 'Quelle sera la description du message ? (`delete` pour remettre celle par défaut)',
    apply: (a, s) => {
      const v = a.content.trim();
      if (v === 'delete') { delete s.description; return; }
      if (!v || v.length > 500) return 'La description doit faire entre 1 et 500 caractères.';
      s.description = v;
    }
  },
  reaction: {
    question: 'Quelle sera la réaction du giveaway ? (emoji du bouton Participer)',
    apply: (a, s) => {
      const v = a.content.trim();
      if (!giveaway.parseEmoji(v)) return "Emoji invalide. Utilise un emoji classique ou un emoji personnalisé du serveur.";
      s.emoji = v;
    }
  },
  end: {
    question: 'Combien de temps va durer le giveaway ? (ex : `1h`, `3h 50m`, `7d`)',
    apply: (a, s) => {
      const d = parseTotalDuration(a.content);
      if (!d) return 'Temps invalide (ex : `1h`, `3h 50m`, `7d`), entre 10 secondes et 60 jours.';
      s.end = d;
    }
  },
  winners: {
    question: 'Combien y aura-t-il de gagnants ? (1 à 20)',
    apply: (a, s) => {
      const n = parseInt(a.content, 10);
      if (isNaN(n) || n < 1 || n > 20) return 'Veuillez indiquer un nombre entre 1 et 20.';
      s.winners = n;
    }
  },
  role: {
    question: 'Quel rôle est requis pour participer ? (`delete` pour supprimer)',
    apply: (a, s, { guild }) => {
      if (a.content.trim() === 'delete') { delete s.roleId; return; }
      const r = a.mentions.roles.first() || guild.roles.cache.get(a.content.trim());
      if (!r) return `Aucun rôle trouvé pour \`${a.content || 'rien'}\`.`;
      s.roleId = r.id;
    }
  },
  vocal: {
    question: 'Les gagnants doivent-ils être en vocal au moment du tirage ? (`oui` ou `non`)',
    apply: (a, s) => {
      const v = a.content.trim().toLowerCase();
      if (!['oui', 'non', 'yes', 'no', 'on', 'off'].includes(v)) return 'Réponds `oui` ou `non`.';
      s.vocal = ['oui', 'yes', 'on'].includes(v);
    }
  },
  statut: {
    question: 'Quel texte doit être dans le statut personnalisé des gagnants ? (ex : `.gg/monserveur`, `delete` pour supprimer)',
    apply: (a, s) => {
      const v = a.content.trim();
      if (v === 'delete') { delete s.statut; return; }
      if (!v || v.length > 100) return 'Donne un texte de 1 à 100 caractères.';
      s.statut = v;
    }
  },
  impose: {
    question: 'Qui sera le gagnant du giveaway ? (`delete` pour supprimer)',
    apply: (a, s, { guild }) => {
      if (a.content.trim() === 'delete') { delete s.impose; return; }
      const m = a.mentions.members.first() || guild.members.cache.get(a.content.trim());
      if (!m) return `Aucun membre trouvé pour \`${a.content || 'rien'}\`.`;
      s.impose = m.id;
    }
  }
};

async function open(message) {
  if (!hasModAccess(message.member, message.author, message.guild.id, [P.ManageMessages])) return;
  const { guild, channel, author } = message;
  const customId = `gwp_${message.id}`;
  const msg = await channel.send(buildPanel(guild, customId));
  const refresh = (disabled) => msg.edit(buildPanel(guild, customId, disabled)).catch(() => null);
  const flash = async (text) => {
    const m = await channel.send(note(text)).catch(() => null);
    if (m) setTimeout(() => m.delete().catch(() => {}), 5000);
  };

  const collector = msg.createMessageComponentCollector({ time: 5 * 60 * 1000 });
  collector.on('end', () => refresh(true));

  collector.on('collect', async (i) => {
    if (i.user.id !== author.id) {
      return i.reply({ ...note("Tu ne peux pas utiliser ce menu."), flags: V2 | 64 }).catch(() => null);
    }
    await i.deferUpdate().catch(() => null);
    const s = draft(guild.id);
    const choice = i.values[0];

    const entry = PROMPTS[choice];
    if (entry) {
      await refresh(true);
      const question = await channel.send(note(entry.question));
      const collected = await channel.awaitMessages({ filter: (m) => m.author.id === author.id, max: 1, time: 60000 }).catch(() => null);
      const answer = collected?.first();
      await question.delete().catch(() => {});
      if (answer) {
        const error = await entry.apply(answer, s, { guild });
        answer.delete().catch(() => {});
        if (error) flash(error);
      }
      return refresh(false);
    }

    if (choice === 'onoff') {
      s.lanceur = s.lanceur ? false : author.id;
      return refresh(false);
    }

    if (choice === 'send') {
      const target = guild.channels.cache.get(s.channel);
      if (!target) return flash("Veuillez d'abord configurer un salon.");
      if (!s.prix) return flash("Veuillez d'abord indiquer un prix à gagner.");
      if (!target.permissionsFor(guild.members.me)?.has([P.ViewChannel, P.SendMessages])) {
        return flash(`Je ne peux pas envoyer de messages dans ${target}.`);
      }
      try {
        await giveaway.create({ guildId: guild.id, user: author, client: message.client }, {
          channel: target,
          prize: s.prix,
          durationMs: s.end ?? 12 * 3600 * 1000,
          winnersCount: s.winners ?? 1,
          roleId: s.roleId,
          title: s.title,
          description: s.description,
          emoji: s.emoji,
          showHost: !!s.lanceur,
          imposedId: s.impose,
          needVoice: !!s.vocal,
          statusText: s.statut
        });
      } catch (err) {
        console.error('[giveaway]', err);
        return flash("Impossible de lancer le giveaway. Vérifiez les permissions du bot dans ce salon.");
      }
      return flash(`Giveaway lancé dans le salon ${target}.`);
    }
  });
}

module.exports = { open };
