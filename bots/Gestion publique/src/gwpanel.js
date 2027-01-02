// Panneau de création et de gestion des giveaways, identique dans les quatre bots (comme gwcore.js).
// Sans collecteur : tout passe par les boutons, menus et formulaires « gw_p:<auteur>:… », qui survivent à un redémarrage.
const {
  StringSelectMenuBuilder, ModalBuilder, LabelBuilder, TextInputBuilder, TextInputStyle,
  ChannelSelectMenuBuilder, RoleSelectMenuBuilder, ChannelType, PermissionFlagsBits: P,
} = require('discord.js');

const DAY = 86400000;
const MAX_AGE = 50 * 60 * 1000; // au-delà, le panneau ne peut plus être modifié sans limite

module.exports = core => {
  const { bot, box, say, row, button, titled } = core;
  const launching = new Set();

  const whole = (v, min, max) => (/^\d{1,7}$/.test(v) && Number(v) >= min && Number(v) <= max ? Number(v) : null);
  const draft = guildId => bot.draft(guildId);
  const cid = (user, ...parts) => ['gw_p', user, ...parts].join(':');
  const menu = (id, placeholder, options) => row(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder)
    .addOptions(options.map(([value, label]) => ({ value, label: label.slice(0, 100) }))));

  // Un champ qui se remplit avec du texte : question, et ce qu’on en fait (renvoie une phrase si c’est refusé).
  const number = (key, label, min, max) => ({
    label,
    apply(s, v) {
      if (!v) return void delete s[key];
      const n = whole(v, min, max);
      if (n === null) return `Donne un nombre entre ${min} et ${max}.`;
      s[key] = n;
    },
  });
  const text = (key, label, max, long) => ({
    label, long,
    apply(s, v) {
      if (v.length > max) return `${max} caractères au plus.`;
      if (v) s[key] = v; else delete s[key];
    },
  });
  const toggle = key => s => { s[key] = !s[key]; };

  const FIELDS = {
    channel: { label: 'Salon du giveaway', channel: true, apply: (s, v) => { if (v) s.channel = v; } },
    prize: { ...text('prix', 'Lot à gagner', 100), value: s => s.prix },
    description: { ...text('description', 'Description', 500, true), value: s => s.description },
    image: {
      label: 'Image du lot (lien https)', value: s => s.image,
      apply(s, v) {
        if (!v) return void delete s.image;
        if (!/^https:\/\/\S{4,500}$/.test(v)) return 'Donne un lien qui commence par https://.';
        s.image = v;
      },
    },
    title: { ...text('title', 'Phrase sous le lot', 150), value: s => s.title },
    emoji: {
      label: 'Emoji (vide pour l’enlever)', value: s => s.reaction,
      apply(s, v, guild) {
        const p = core.parseEmoji(v);
        if (v && !p) return 'Emoji invalide. Utilise un emoji classique ou un emoji personnalisé du serveur.';
        if (p?.id && !guild.emojis.cache.has(p.id)) return 'Cet emoji personnalisé n’appartient pas à ce serveur.';
        if (v) s.reaction = v; else delete s.reaction;
      },
    },
    end: {
      label: 'Durée (ex : 30m, 2h, 7j)', value: s => s.end && core.formatDuration(s.end),
      apply(s, v) {
        const d = core.parseDuration(v);
        if (!d || d < core.MIN_MS || d > core.MAX_MS) return 'Durée invalide : entre 10 secondes et 60 jours (ex : `1h`, `3h 50m`, `7j`).';
        s.end = d;
      },
    },
    winners: { ...number('winners', 'Nombre de gagnants (1 à 20)', 1, 20), value: s => s.winners },
    claim: {
      label: 'Heures pour réclamer (0 = sans délai)', value: s => s.claimMs !== undefined && s.claimMs / 3600000,
      apply(s, v) {
        if (!v) return void delete s.claimMs;
        const n = whole(v, 0, 336);
        if (n === null) return 'Donne un nombre d’heures entre 0 et 336.';
        s.claimMs = n * 3600000;
      },
    },
    ping: {
      label: 'Rôle mentionné au lancement', role: 1,
      apply(s, ids, guild, i) {
        const role = ids[0] && guild.roles.cache.get(ids[0]);
        if (!role) return void delete s.pingRoleId;
        // Le bot ne doit pas servir à mentionner un rôle que la personne ne peut pas mentionner elle-même.
        if (!role.mentionable && !i.memberPermissions?.has(P.MentionEveryone)) return 'Tu ne peux pas mentionner ce rôle.';
        s.pingRoleId = role.id;
      },
    },
    impose: {
      label: 'Gagnant (identifiant, vide pour retirer)',
      async apply(s, v, guild) {
        if (!v) return void delete s.impose;
        const id = v.replace(/[<@!>]/g, '');
        const member = guild.members.cache.get(id) || (/^\d+$/.test(id) && await guild.members.fetch(id).catch(() => null));
        if (!member) return 'Aucun membre trouvé.';
        s.impose = member.id;
      },
    },
    role: { label: 'Rôle demandé', role: 1, apply: (s, ids) => { if (ids[0]) s.roleId = ids[0]; else delete s.roleId; } },
    block: { label: 'Rôles exclus', role: 10, apply: (s, ids) => { if (ids.length) s.blockRoles = ids; else delete s.blockRoles; } },
    age: { ...number('minAgeDays', 'Âge minimum du compte (jours)', 0, 3650), value: s => s.minAgeDays },
    join: { ...number('joinDays', 'Jours minimum sur le serveur', 0, 3650), value: s => s.joinDays },
    messages: { ...number('minMessages', 'Messages minimum', 0, 1000000), value: s => s.minMessages },
    status: { ...text('statut', 'Texte demandé dans le statut', 100), value: s => s.statut },
    bonus: {
      label: 'Rôle avec des chances en plus', role: 1, extra: 'Chances (2 à 10, 1 pour retirer)',
      apply(s, ids, guild, i, extra) {
        const n = whole(extra, 1, 10);
        if (!ids[0] || n === null) return 'Choisis un rôle et un nombre de chances entre 1 et 10.';
        const list = core.cleanBonus(s.bonus).filter(b => b.roleId !== ids[0]);
        if (n > 1 && list.length >= 5) return '5 rôles au plus. Retire-en un d’abord (1 chance).';
        if (n > 1) list.push({ roleId: ids[0], entries: n });
        if (list.length) s.bonus = list; else delete s.bonus;
      },
    },
  };

  const TOGGLES = {
    host: (s, i) => { s.lanceur = s.lanceur ? false : i.user.id; },
    mode: s => { s.mode = s.mode === 'button' ? 'reaction' : 'button'; },
    dm: (s, i) => { s.dm = !(s.dm ?? bot.server?.(i.client, i.guildId)?.dm ?? bot.dm); },
    booster: toggle('boostersOnly'),
    voice: toggle('vocal'),
  };

  const MAIN = [
    ['channel', 'Salon'], ['prize', 'Lot à gagner'], ['description', 'Description'], ['image', 'Image du lot'], ['title', 'Phrase sous le lot'],
    ['end', 'Durée'], ['winners', 'Nombre de gagnants'], bot.reaction && ['mode', 'Participer par bouton ou par réaction'], ['emoji', 'Emoji'],
    ['host', 'Afficher ou cacher l’organisateur'], ['dm', 'Message privé aux gagnants'], ['claim', 'Délai pour réclamer le lot'],
    ['ping', 'Rôle mentionné au lancement'], ['impose', 'Gagnant imposé'],
  ].filter(Boolean);
  const RULES = [
    ['role', 'Rôle demandé'], ['block', 'Rôles exclus'], ['age', 'Âge du compte'], ['join', 'Ancienneté sur le serveur'], ['booster', 'Réservé aux boosters'],
    bot.messages && ['messages', 'Messages minimum'], ['voice', 'Être en vocal au tirage'], bot.status && ['status', 'Texte dans le statut'], ['bonus', 'Chances en plus par rôle'],
  ].filter(Boolean);

  // ---------- Création ----------

  function view(guild, userId) {
    const s = draft(guild.id);
    const empty = '*à remplir*';
    const dm = s.dm ?? bot.server?.(guild.client, guild.id)?.dm ?? bot.dm;
    const claim = s.claimMs ?? bot.server?.(guild.client, guild.id)?.claimMs;
    const lot = [
      `**Salon :** ${s.channel ? `<#${s.channel}>` : empty}`,
      `**Lot :** ${s.prix || empty}`,
      s.title && `**Phrase :** ${s.title}`,
      s.description && `**Description :** ${s.description}`,
      `**Image :** ${s.image ? 'ajoutée' : 'aucune (icône du serveur)'}`,
    ];
    const settings = [
      `**Durée :** ${core.formatDuration(s.end || DAY / 2)}`,
      `**Gagnants :** ${s.winners ?? 1}`,
      bot.reaction && `**Participation :** ${s.mode === 'button' ? 'bouton Participer' : 'réaction'}`,
      `**Emoji :** ${s.reaction || (bot.reaction && s.mode !== 'button' ? '🎉' : 'aucun')}`,
      `**Organisé par :** ${s.lanceur ? `<@${s.lanceur}>` : 'caché'}`,
      `**Message privé aux gagnants :** ${dm ? 'oui' : 'non'}`,
      `**Délai pour réclamer :** ${claim ? core.formatDuration(claim) : 'aucun'}`,
      `**Rôle mentionné :** ${s.pingRoleId ? `<@&${s.pingRoleId}>` : 'aucun'}`,
      s.impose && `**Gagnant imposé :** <@${s.impose}>`,
    ];
    const rules = core.conditions({ ...core.draftOptions(s), guildId: guild.id }, {}).map(c => c.line);
    const bonus = core.bonusLabel(s.bonus);
    if (bonus) rules.push(`**Chances en plus :** ${bonus}`);
    return box([
      titled('## Nouveau giveaway', s.image || guild.iconURL?.({ size: 256 })),
      '-', lot.filter(Boolean).join('\n'),
      '-', settings.filter(Boolean).join('\n'),
      '-', rules.join('\n') || '**Conditions :** aucune',
      menu(cid(userId, 'set'), 'Modifier le giveaway', MAIN),
      menu(cid(userId, 'set', 'rules'), 'Conditions et chances', RULES),
      row(button(cid(userId, 'launch'), 'Lancer le giveaway'), button(cid(userId, 'manage'), 'Gérer les giveaways en cours')),
    ]);
  }

  // ---------- Gestion des giveaways en cours ----------

  const running = guildId => bot.list(guildId).filter(g => !g.ended);

  function manageView(guild, userId) {
    const list = running(guild.id).slice(0, 25);
    return box([
      '## Giveaways en cours',
      '-', list.length ? list.map(g => `**${g.prize.slice(0, 80)} :** ${g.paused ? 'en pause' : `fin <t:${Math.floor(g.endAt / 1000)}:R>`}, <#${g.channelId}>`).join('\n') : 'Aucun giveaway en cours.',
      list.length && menu(cid(userId, 'pick'), 'Choisir un giveaway', list.map(g => [g.id, `${g.prize} (${g.id})`])),
      row(button(cid(userId, 'home'), 'Retour')),
    ]);
  }

  // Champs modifiables d’un giveaway lancé : propriété, et champ du formulaire de création qui le valide.
  const EDITS = {
    prize: ['prize', 'prize', 'prix'], winners: ['winnersCount', 'winners', 'winners'],
    description: ['description', 'description', 'description'], image: ['image', 'image', 'image'],
  };

  function oneView(guild, userId, gw) {
    const actions = [
      ['prize', 'Modifier le lot'], ['winners', 'Modifier le nombre de gagnants'], ['description', 'Modifier la description'],
      ['image', 'Modifier l’image du lot'], ['time', 'Prolonger ou raccourcir'],
      gw.paused ? ['resume', 'Reprendre'] : ['pause', 'Mettre en pause'], ['end', 'Terminer maintenant et tirer'],
    ];
    return box([
      titled(`## ${gw.prize}`, gw.image || guild.iconURL?.({ size: 256 })),
      '-', [
        gw.paused ? '**Fin :** en pause' : `**Fin :** <t:${Math.floor(gw.endAt / 1000)}:R>`,
        `**Gagnants :** ${gw.winnersCount}`,
        `**Participants :** ${(gw.participants || []).length}`,
        `**Salon :** <#${gw.channelId}>`,
      ].join('\n'),
      menu(cid(userId, 'do', gw.id), 'Gérer ce giveaway', actions),
      row(button(cid(userId, 'manage'), 'Retour')),
    ]);
  }

  // ---------- Formulaires ----------

  function modal(id, title, field, value) {
    const label = (name, set) => { const l = new LabelBuilder().setLabel(name.slice(0, 45)); set(l); return l; };
    const input = (key, long, v) => {
      const t = new TextInputBuilder().setCustomId(key).setRequired(false).setStyle(long ? TextInputStyle.Paragraph : TextInputStyle.Short);
      if (v || v === 0) t.setValue(String(v).slice(0, 500));
      return t;
    };
    let first;
    if (field.channel) first = label(field.label, l => l.setChannelSelectMenuComponent(new ChannelSelectMenuBuilder().setCustomId('v').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)));
    else if (field.role) first = label(field.label, l => l.setRoleSelectMenuComponent(new RoleSelectMenuBuilder().setCustomId('v').setRequired(false).setMinValues(0).setMaxValues(field.role)));
    else first = label(field.label, l => l.setTextInputComponent(input('v', field.long, value)));
    const m = new ModalBuilder().setCustomId(id).setTitle(title).addLabelComponents(first);
    if (field.extra) m.addLabelComponents(label(field.extra, l => l.setTextInputComponent(input('n', false, 2))));
    return m;
  }

  function read(i, field) {
    if (field.channel) return i.fields.getSelectedChannels('v')?.first()?.id;
    if (field.role) return [...(i.fields.getSelectedRoles('v')?.keys() || [])];
    return i.fields.getTextInputValue('v').trim();
  }

  const show = (i, payload) => i.update(payload);
  const refuse = (i, why) => i.reply(say(why)).catch(() => {});

  // ---------- Actions ----------

  async function launch(i, userId) {
    const { guild } = i;
    const s = draft(guild.id);
    const channel = guild.channels.cache.get(s.channel);
    if (!channel?.isTextBased?.()) return refuse(i, 'Choisis d’abord le salon du giveaway.');
    if (!s.prix) return refuse(i, 'Écris d’abord le lot à gagner.');
    if (s.roleId && !guild.roles.cache.has(s.roleId)) return refuse(i, 'Le rôle demandé n’existe plus, choisis-en un autre.');
    const me = guild.members.me;
    if (me && channel.permissionsFor?.(me) && !channel.permissionsFor(me).has([P.ViewChannel, P.SendMessages])) {
      return refuse(i, `Je ne peux pas envoyer de messages dans <#${channel.id}>.`);
    }
    if (launching.has(guild.id)) return refuse(i, 'Un giveaway est déjà en cours de lancement.');
    launching.add(guild.id);
    try {
      await i.deferUpdate();
      await core.create(i.client, guild, i.user, { ...core.draftOptions(s), channel, prize: s.prix, hostId: userId, imposedId: s.impose || null });
      if (s.impose) { delete s.impose; bot.saveDraft(guild.id); } // ne vaut que pour ce giveaway, pas pour les suivants
      await i.followUp(say(`Giveaway lancé dans <#${channel.id}>.`)).catch(() => {});
    } catch (e) {
      console.error('[giveaway]', e.message);
      await i.followUp(say(`Lancement impossible : ${e.message}`)).catch(() => {});
    } finally {
      launching.delete(guild.id);
    }
  }

  // Action choisie pour un giveaway en cours.
  async function act(i, userId, gw, what) {
    if (what === 'time') return i.showModal(modal(cid(userId, 'time', gw.id), 'Changer la durée', { label: 'À ajouter (2h) ou à enlever (-30m)' }));
    if (Object.hasOwn(EDITS, what)) {
      const [prop, field] = EDITS[what];
      return i.showModal(modal(cid(userId, 'edit', gw.id, what), 'Modifier le giveaway', FIELDS[field], gw[prop]));
    }
    await i.deferUpdate();
    try {
      if (what === 'pause') await core.pause(i.client, gw);
      else if (what === 'resume') await core.unpause(i.client, gw);
      else if (!await core.end(i.client, gw)) throw new Error('Impossible de terminer ce giveaway pour le moment.');
    } catch (e) {
      return i.followUp(say(e.message)).catch(() => {});
    }
    const next = what === 'end' ? manageView(i.guild, userId) : oneView(i.guild, userId, gw);
    await i.editReply(next);
    if (what === 'end') await i.followUp(say(gw.gone ? `Giveaway terminé. Son ${gw.gone} avait été supprimé.` : 'Giveaway terminé.')).catch(() => {});
  }

  async function submit(i, userId, kind, ref, what) {
    if (kind === 'set') {
      const field = FIELDS[ref];
      const s = draft(i.guildId);
      const why = await field.apply(s, read(i, field), i.guild, i, field.extra && i.fields.getTextInputValue('n').trim());
      if (why) return refuse(i, why);
      bot.saveDraft(i.guildId);
      return show(i, view(i.guild, userId));
    }
    const gw = running(i.guildId).find(g => g.id === ref);
    if (!gw) return refuse(i, 'Ce giveaway est terminé ou introuvable.');
    const value = i.fields.getTextInputValue('v').trim();
    const changes = {};
    if (kind === 'time') {
      const add = core.parseDuration(value.replace(/^[+-]/, ''));
      if (!add) return refuse(i, 'Donne une durée, par exemple `2h`, `1j` ou `-30m`.');
      changes.add = value.startsWith('-') ? -add : add;
    } else {
      const [prop, field, key] = EDITS[what];
      const s = {};
      const why = await FIELDS[field].apply(s, value, i.guild, i);
      if (why) return refuse(i, why);
      if (!s[key] && (what === 'prize' || what === 'winners')) return refuse(i, 'Ce champ ne peut pas être vide.');
      changes[prop] = s[key] ?? null;
    }
    await i.deferUpdate();
    await core.update(i.client, gw, changes);
    const next = oneView(i.guild, userId, gw);
    await i.editReply(next);
  }

  async function onInteraction(i) {
    const [, userId, kind, ref, what] = i.customId.split(':');
    if (i.user.id !== userId) return refuse(i, 'Ce panneau n’est pas à toi.');
    if (i.message && Date.now() - i.message.createdTimestamp > MAX_AGE) return refuse(i, 'Ce panneau est trop ancien, ouvres-en un nouveau.');
    if (i.isModalSubmit?.()) return submit(i, userId, kind, ref, what);
    if (kind === 'launch') return launch(i, userId);
    if (kind === 'home') return show(i, view(i.guild, userId));
    if (kind === 'manage') return show(i, manageView(i.guild, userId));
    const choice = i.values?.[0];
    if (kind === 'set') {
      if (Object.hasOwn(TOGGLES, choice)) {
        TOGGLES[choice](draft(i.guildId), i);
        bot.saveDraft(i.guildId);
        return show(i, view(i.guild, userId));
      }
      const field = FIELDS[choice];
      return i.showModal(modal(cid(userId, 'set', choice), 'Nouveau giveaway', field, field.value?.(draft(i.guildId))));
    }
    const gw = running(i.guildId).find(g => g.id === (kind === 'pick' ? choice : ref));
    if (!gw) return refuse(i, 'Ce giveaway est terminé ou introuvable.');
    if (kind === 'pick') return show(i, oneView(i.guild, userId, gw));
    return act(i, userId, gw, choice);
  }

  return { view, manageView, oneView, onInteraction };
};
