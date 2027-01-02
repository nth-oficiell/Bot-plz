// Recrutement du staff : le panneau a un bouton « Postuler » qui ouvre un formulaire avec les questions choisies.
// La candidature arrive dans un salon, où le staff accepte (rôle donné) ou refuse ; la personne est prévenue en MP.
// +recrutement : réglages (ouvrir ou fermer, salon, rôle, questions).
const { ActionRowBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, PermissionFlagsBits, RoleSelectMenuBuilder } = require('discord.js');
const { card, V2, modal, short, paragraph } = require('./ui');
const store = require('./store');
const P = require('./panneaux');

const { secret, btn } = P;
const KEY = 'recrutement', MAX = 5;
const QUESTIONS = ['Quel âge as-tu ?', 'Quelles sont tes disponibilités ?', 'As-tu déjà été staff ? Où ?', 'Pourquoi veux-tu nous rejoindre ?'];
const conf = gid => store.get(gid, KEY, { open: true, channel: null, role: null, questions: QUESTIONS, cases: {} });
const isOpen = gid => store.peek(gid, KEY)?.open !== false;

async function settings(guild) {
  const c = conf(guild.id);
  const open = `**Candidatures :** ${c.open ? 'ouvertes' : 'fermées'}`;
  const salon = `**Salon des candidatures :** ${c.channel ? `<#${c.channel}>` : '*à choisir*'}`;
  const role = `**Rôle donné si acceptée :** ${c.role ? `<@&${c.role}>` : '*aucun*'}`;
  return {
    lines: [open, salon, role, `**Questions :** ${c.questions.length}`, `**En attente :** ${Object.values(c.cases).filter(k => !k.state).length}`],
    parts: [['reglages', 'Réglages', 'Ouvrir ou fermer, salon, rôle, questions', [
      { text: open, side: btn('rec_open', c.open ? 'Fermer' : 'Ouvrir') },
      { text: salon, rows: [P.row(new ChannelSelectMenuBuilder().setCustomId('rec_chan').setPlaceholder('Choisis où arrivent les candidatures').setChannelTypes(ChannelType.GuildText).setMinValues(1).setMaxValues(1))] },
      { text: role, rows: [P.row(new RoleSelectMenuBuilder().setCustomId('rec_role').setPlaceholder('Choisis le rôle donné').setMinValues(0).setMaxValues(1))] },
      { text: `**Questions**\n${c.questions.map((q, n) => `${n + 1}. ${q}`).join('\n')}`, side: btn('rec_ask', 'Modifier') },
    ]]],
  };
}
const command = i => P.open(i, 'recrutement');
const askForm = i => {
  const { questions } = conf(i.guildId);
  return i.showModal(modal('rec_ask', 'Questions du formulaire', Array.from({ length: MAX }, (_, n) =>
    [`Question ${n + 1}${n ? ' (vide pour l’enlever)' : ''}`, short(`q${n}`, !n, { max: 45, value: questions[n] })])));
};

function staffCard(client, uid, k, done) {
  return card(null, [
    `## ${P.emo(client, `${P.CROWN} Nouvelle candidature staff`)}`,
    `**Membre :** ${P.who(uid)}\n**Compte créé le :** <t:${Math.floor(Number(BigInt(uid) >> 22n) / 1000 + 1420070400)}:D>${k.joined ? `\n**Sur le serveur depuis le :** <t:${Math.floor(k.joined / 1000)}:D>` : ''}`,
    ...k.answers.map(([q, a]) => `\n**${q}**\n${a}`),
    done ? '-' : null,
    done ? `-# Candidature ${k.state === 'yes' ? 'acceptée' : 'refusée'} par <@${k.by}>.${k.warn ? ` ${k.warn}` : ''}` : null,
  ], done ? [] : [new ActionRowBuilder().addComponents(btn(`rec_yes:${uid}`, 'Accepter', ButtonStyle.Success), btn(`rec_no:${uid}`, 'Refuser', ButtonStyle.Danger))]);
}

async function onInteraction(i) {
  const [id, uid] = i.customId.split(':'), c = conf(i.guildId);

  if (['rec_open', 'rec_chan', 'rec_role', 'rec_ask'].includes(id)) {
    if (!P.isAdmin(i)) return i.reply(secret(P.NEED));
    if (id === 'rec_ask' && i.isButton?.()) return askForm(i);
    if (id === 'rec_role') {
      const why = i.values[0] && P.roleError(i, i.guild.roles.cache.get(i.values[0]));
      if (why) return i.reply(secret(why));
      c.role = i.values[0] || null;
    }
    if (id === 'rec_open') c.open = i.values?.length ? i.values[0] === 'yes' : !c.open;
    if (id === 'rec_chan') c.channel = i.values[0];
    if (id === 'rec_ask') c.questions = Array.from({ length: MAX }, (_, n) => i.fields.getTextInputValue(`q${n}`).trim()).filter(Boolean);
    if (!c.questions.length) c.questions = [...QUESTIONS];
    store.save();
    await P.back(i, 'recrutement', id === 'rec_open' ? `Candidatures ${c.open ? 'ouvertes' : 'fermées'}. Le panneau déjà envoyé est à jour.` : 'Enregistré.');
    return id === 'rec_open' ? P.refresh(i.guild, 'recrutement') : undefined;
  }

  if (id === 'rec_go' || id === 'rec_send') {
    if (!c.open) return i.reply(secret('Les candidatures sont fermées pour le moment.'));
    const ch = i.guild.channels.cache.get(c.channel);
    if (!ch) return i.reply(secret('Le salon des candidatures n’est pas réglé. Préviens un administrateur.'));
    const later = P.wait(c.cases[i.user.id], 'candidature');
    if (later) return i.reply(secret(later));
    if (c.role && i.member.roles.cache.has(c.role)) return i.reply(secret('Tu fais déjà partie de l’équipe.'));
    if (id === 'rec_go') return i.showModal(modal('rec_send', 'Candidature staff', c.questions.map((q, n) => [q, paragraph(`a${n}`, true, { max: 650 })])));
    // Une question ajoutée pendant que la personne écrivait n'a pas de réponse : elle est laissée de côté.
    const answers = c.questions.map((q, n) => [q, i.fields.fields.get(`a${n}`)?.value?.trim()]).filter(x => x[1]);
    const k = c.cases[i.user.id] = { answers, joined: i.member.joinedTimestamp || null, at: Date.now() };
    const sent = await ch.send({ components: [staffCard(i.client, i.user.id, k)], flags: V2, allowedMentions: P.NONE }).catch(() => null);
    if (!sent) { delete c.cases[i.user.id]; store.save(); return i.reply(secret('Je n’arrive pas à écrire dans le salon des candidatures. Préviens un administrateur.')); }
    k.msg = sent.id; store.save();
    return i.reply(secret('## Candidature envoyée', 'Merci ! Le staff va la lire. Tu recevras la réponse en MP, si tes messages privés sont ouverts.'));
  }

  if (id === 'rec_yes' || id === 'rec_no') {
    if (!P.isAdmin(i) && !i.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) return i.reply(secret('Il faut la permission « Gérer les rôles » pour répondre à une candidature.'));
    const k = c.cases[uid];
    if (!k || (k.msg && i.message && k.msg !== i.message.id)) return i.reply(secret('Cette candidature n’existe plus, ou ce membre en a envoyé une plus récente.'));
    if (k.state) return i.reply(secret('Cette candidature a déjà reçu une réponse.'));
    if (uid === i.user.id && !P.isAdmin(i)) return i.reply(secret('Tu ne peux pas répondre à ta propre candidature.'));
    const yes = id === 'rec_yes';
    k.state = yes ? 'yes' : 'no'; k.by = i.user.id; k.done = Date.now();
    await i.deferUpdate();
    const member = await i.guild.members.fetch(uid).catch(() => null);
    if (yes && c.role) k.warn = !member ? 'Cette personne n’est plus sur le serveur.' : await member.roles.add(c.role, `Candidature acceptée par ${i.user.tag}`).then(() => null, e => `Rôle non donné. ${globalThis.__glowWhy?.(e) || ''}`.trim());
    const done = staffCard(i.client, uid, k, true);
    delete k.answers; // la carte garde les réponses, inutile de les garder en double
    store.save();
    await member?.send({ components: [card(null, yes
      ? ['## Candidature acceptée', `Bienvenue dans l’équipe de **${P.nameOf(i.guild)}** !`]
      : ['## Candidature refusée', `Ta candidature pour **${P.nameOf(i.guild)}** n’a pas été retenue. Tu pourras en envoyer une autre dans 7 jours.`])], flags: V2 }).catch(() => {});
    return i.editReply({ components: [done], flags: V2, allowedMentions: P.NONE });
  }
}

module.exports = { command, settings, onInteraction, isOpen, conf };
