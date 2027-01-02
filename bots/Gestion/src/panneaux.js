// Les panneaux du serveur : demande de déban, absences du staff, recrutement, rôles perso des boosters.
// Ici : leurs textes (modifiables), leur envoi dans un salon et le menu qui passe d'un réglage à l'autre.
// Chaque panneau a son module, qui donne `settings(guild, user)` (lignes, menus, actions) et `action(i, valeur)`.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, MessageFlags, PermissionFlagsBits, StringSelectMenuBuilder } = require('discord.js');
const { card, brut, V2, modal, short, paragraph } = require('./ui');
const store = require('./store');

const NONE = { parse: [] };
const DAY = 86400_000, WAIT = 7 * DAY;
const conf = gid => store.get(gid, 'panneaux', { name: '', txt: {}, posts: {} });
// Le nom écrit dans les panneaux et les MP : celui choisi dans les réglages, sinon le vrai nom du serveur.
const nameOf = (guild, real = guild.name) => conf(guild.id).name || real;
const secret = (...parts) => ({ components: [card(null, parts)], flags: V2 | MessageFlags.Ephemeral, allowedMentions: NONE });
const row = c => new ActionRowBuilder().addComponents(c);
const btn = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const isAdmin = i => !!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
const NEED = 'Il faut la permission « Gérer le serveur ».';

// ---------- Emojis ----------
// Les emojis des textes de base. Le manager les copie sur l'application du bot (client.copyEmojis), pour qu'ils marchent partout.
const EMOJIS = [
  { id: '1586755294825029803', name: '415018pastelwhitegavel' },
  { id: '1586755684693704884', name: '41158timer' },
  { id: '1586755575251869787', name: '706601pastelwhitecrown' },
  { id: '1586755241137676429', name: '277368pastelwhitenorthstar' },
];
const [GAVEL, TIMER, CROWN, STAR] = EMOJIS.map(e => `<:${e.name}:${e.id}>`);
// Un emoji de base que le bot ne peut pas afficher est enlevé : sinon Discord écrit son nom à la place.
function emo(client, text) {
  return String(text).replace(/<a?:\w+:(\d+)> ?/g, (all, id) => (!EMOJIS.some(e => e.id === id) || client?.emo?.(id) || client?.emojis?.cache?.has(id) ? all : ''));
}

// ---------- Textes ----------
const KINDS = {
  deban: {
    label: 'Demande de déban', desc: 'Un membre banni conteste, le staff répond en un bouton', mod: () => require('./appel'),
    title: `${GAVEL} Demande de Déban — {serveur}`,
    body: 'Tu as été banni et tu souhaites contester ta sanction ? Clique sur le bouton ci-dessous pour envoyer une demande de déban.',
    note: '',
    buttons: () => [btn('ap_ask', 'Envoyer une demande')],
  },
  absences: {
    label: 'Absences staff', desc: 'Le staff déclare ses absences et ses retours', mod: () => require('./absences'),
    title: `${TIMER} Absences Staff — {serveur}`,
    body: 'Tu dois t\'absenter ? Utilise les boutons ci-dessous pour **déclarer une absence** ou **signaler ton retour**.',
    note: 'Gestion des absences • {serveur}',
    buttons: () => [btn('abs_go', 'Déclarer une absence'), btn('abs_back', 'Signaler mon retour')],
  },
  recrutement: {
    label: 'Recrutement staff', desc: 'Candidatures ouvertes ou fermées, avec tes questions', mod: () => require('./recrutement'),
    title: `${CROWN} Recrutement Staff — {serveur}`,
    body: 'Les candidatures sont actuellement **ouvertes**. Clique sur le bouton ci-dessous pour postuler et rejoindre l\'équipe !',
    closed: 'Les candidatures sont actuellement **fermées**. Reviens un peu plus tard !',
    note: 'Candidatures staff • {serveur}',
    buttons: gid => [btn('rec_go', 'Postuler').setDisabled(!require('./recrutement').isOpen(gid))],
  },
  roleperso: {
    label: 'Rôles perso', desc: 'Les boosters créent leur propre rôle', mod: () => require('./roleperso'),
    title: `${CROWN} Rôles perso`,
    body: ['Merci de soutenir **{serveur}**. Chaque membre qui booste le serveur **{fois}** peut créer **1 seul rôle personnel**, le personnaliser entièrement et le partager avec ses proches (même s\'il booste davantage).',
      `${STAR} 1 rôle personnel unique à ton nom, ta couleur et ton émoji`,
      `${STAR} Couleur unique ou dégradé`,
      `${STAR} Attribue-le à tes amis depuis ton panneau`,
      `${STAR} Aperçu complet et positionnement en un clic`].join('\n'),
    note: 'Réservé aux boosters ({boosts} requis) • {serveur}',
    buttons: () => [btn('rp_open', 'Mon rôle perso')],
  },
};
const textOf = (gid, k) => { const { title, body, closed, note } = KINDS[k]; return { title, body, closed, note, ...conf(gid).txt[k] }; };
function vars(guild, k) {
  const n = require('./roleperso').minimum(guild.id);
  return { serveur: nameOf(guild, k === 'deban' ? require('./appel').targetOf(guild).name : guild.name), fois: `${n} fois`, boosts: `${n} boost${n > 1 ? 's' : ''}` };
}
const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (all, k) => (k in v ? v[k] : all));

// Le panneau que voient les membres : ses textes et ses emojis, rien d'ajouté.
function view(guild, k) {
  const t = textOf(guild.id, k), v = vars(guild, k), f = s => emo(guild.client, fill(s, v)).trim();
  const body = k === 'recrutement' && !require('./recrutement').isOpen(guild.id) ? t.closed : t.body;
  return brut(card(null, [`## ${f(t.title).replace(/\n/g, ' ')}`, f(body), row(KINDS[k].buttons(guild.id)), t.note ? '-' : null, t.note ? `-# ${f(t.note)}` : null]));
}
const message = (guild, k) => ({ components: [view(guild, k)], flags: V2, allowedMentions: NONE });

async function publish(guild, k, ch) {
  const sent = await ch?.send(message(guild, k)).catch(() => null), { posts } = conf(guild.id);
  if (!sent) return false;
  posts[k] = [...(posts[k] || []), [ch.id, sent.id]].slice(-5);
  store.save();
  return true;
}
// Les panneaux déjà envoyés suivent les réglages (texte changé, candidatures fermées…).
async function refresh(guild, k) {
  const posts = conf(guild.id).posts[k] || [];
  for (const p of [...posts]) {
    const ch = guild.channels.cache.get(p[0]);
    const gone = ch ? await ch.messages.edit(p[1], message(guild, k)).then(() => false, e => e?.code === 10008) : true;
    if (gone) { posts.splice(posts.indexOf(p), 1); store.save(); }
  }
}

// ---------- Réglages ----------
async function page(guild, k, user, note) {
  const K = KINDS[k], s = await K.mod().settings(guild, user);
  const name = vars(guild, k).serveur;
  const actions = [['name', 'Choisir le nom du serveur', `Affiché en ce moment : ${name}`.slice(0, 100)], ['edit', 'Modifier le texte du panneau', 'Titre, texte et petite note'], ['see', 'Voir le panneau', 'Tel que les membres le voient'], ['raz', 'Remettre le texte de base', 'Efface tes changements de texte'], ...(s.actions || [])];
  return card(null, [`## ${K.label}`, ...s.lines, `**Nom du serveur affiché :** ${name}`, note ? '-' : null, note ? `-# ${note}` : null], [
    new ActionRowBuilder().addComponents(btn(`pnx_auto:${k}`, 'Créer la configuration'), btn(`pnx_all:${k}`, 'Créer les 4 configurations')),
    ...s.rows.map(row),
    row(new ChannelSelectMenuBuilder().setCustomId(`pnx_pub:${k}`).setPlaceholder('Envoyer le panneau dans un salon').setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setMinValues(1).setMaxValues(1)),
    row(new StringSelectMenuBuilder().setCustomId(`pnx_do:${k}`).setPlaceholder('Texte et actions').addOptions(actions.map(([value, label, description]) => ({ value, label, description })))),
    row(new StringSelectMenuBuilder().setCustomId('pnx_go').setPlaceholder('Changer de panneau').addOptions(Object.entries(KINDS).map(([value, x]) => ({ value, label: x.label, description: x.desc, default: value === k })))),
  ]);
}
const back = async (i, k, note) => i.update({ components: [await page(i.guild, k, i.user, note)], flags: V2, allowedMentions: NONE });

async function open(i, k = 'deban') {
  if (!isAdmin(i)) return i.reply(secret(NEED));
  return i.reply({ components: [await page(i.guild, k, i.user)], flags: V2, allowedMentions: NONE });
}

const busy = new Set(); // serveurs où une création est en cours
async function onInteraction(i) {
  if (!isAdmin(i)) return i.reply(secret(NEED));
  const [id, arg] = i.customId.split(':');
  const k = id === 'pnx_go' ? i.values[0] : arg;
  if (!KINDS[k]) return;
  if (id === 'pnx_go') return back(i, k);
  const c = conf(i.guildId);

  if (id === 'pnx_pub') {
    const ch = i.guild.channels.cache.get(i.values[0]);
    if (!(await publish(i.guild, k, ch))) return i.reply(secret('Je n’arrive pas à écrire dans ce salon. Vérifie que je peux y voir et envoyer des messages.'));
    return back(i, k, `Panneau envoyé dans <#${ch.id}>.`);
  }

  // Un bouton : les salons (et le rôle « Absent ») sont créés, réglés, et le panneau est envoyé.
  if (id === 'pnx_auto' || id === 'pnx_all') {
    const auto = require('./panneauxauto'), why = auto.refusal(i);
    if (why) return i.reply(secret(why));
    if (busy.has(i.guildId)) return i.reply(secret('La création est déjà en cours, attends quelques secondes.'));
    busy.add(i.guildId);
    try {
      await back(i, k, 'Création en cours, attends quelques secondes…');
      const note = await auto.run(i.guild, id === 'pnx_all' ? Object.keys(KINDS) : [k], c);
      return await i.editReply({ components: [await page(i.guild, k, i.user, note)], flags: V2, allowedMentions: NONE });
    } finally { busy.delete(i.guildId); }
  }

  if (id === 'pnx_do') {
    const what = i.values[0], t = textOf(i.guildId, k);
    if (what === 'see') return i.reply({ ...message(i.guild, k), flags: V2 | MessageFlags.Ephemeral });
    if (what === 'raz') { delete c.txt[k]; store.save(); await back(i, k, 'Texte de base remis.'); return refresh(i.guild, k); }
    if (what === 'name') return i.showModal(modal(`pnx_n:${k}`, 'Nom du serveur', [
      ['Nom affiché (vide : le vrai nom)', short('name', false, { max: 80, value: c.name || vars(i.guild, k).serveur, placeholder: i.guild.name })],
    ]));
    if (what === 'edit') return i.showModal(modal(`pnx_m:${k}`, KINDS[k].label, [
      ['Titre', short('title', true, { max: 200, value: t.title })],
      [k === 'recrutement' ? 'Texte (candidatures ouvertes)' : 'Texte', paragraph('body', true, { max: 2500, value: t.body })],
      ...(KINDS[k].closed ? [['Texte (candidatures fermées)', paragraph('closed', true, { max: 1000, value: t.closed })]] : []),
      ['Petite note en bas (facultatif)', short('note', false, { max: 200, value: t.note, placeholder: '{serveur} met le nom du serveur' })],
    ]));
    return KINDS[k].mod().action(i, what);
  }

  // Un seul nom pour les quatre panneaux : ceux déjà envoyés sont mis à jour.
  if (id === 'pnx_n') {
    const name = i.fields.getTextInputValue('name').replace(/\s+/g, ' ').trim();
    if (name !== vars(i.guild, k).serveur) c.name = name === i.guild.name ? '' : name;
    store.save();
    await back(i, k, c.name ? 'Nom enregistré. Les panneaux déjà envoyés sont à jour.' : 'Les panneaux affichent le vrai nom du serveur.');
    for (const x of Object.keys(KINDS)) await refresh(i.guild, x);
    return;
  }

  if (id === 'pnx_m') {
    const val = f => i.fields.getTextInputValue(f).trim();
    c.txt[k] = { title: val('title'), body: val('body'), note: val('note'), ...(KINDS[k].closed ? { closed: val('closed') } : {}) };
    store.save();
    await back(i, k, 'Texte enregistré.');
    return refresh(i.guild, k);
  }
}

// ---------- Outils des modules ----------
// Une demande à la fois. Après un refus, ou sans réponse du staff, on peut recommencer au bout de 7 jours.
function wait(prev, what) {
  if (!prev || prev.state === 'yes') return null;
  const end = (prev.done || prev.at) + WAIT;
  if (Date.now() >= end) return null;
  return prev.state ? `Ta ${what} a été refusée. Tu pourras en envoyer une autre <t:${Math.floor(end / 1000)}:R>.` : `Ta ${what} est déjà envoyée, le staff va la lire.`;
}
// Un rôle que le bot donnera tout seul : la personne qui le choisit doit pouvoir le donner elle-même.
function roleError(i, role) {
  if (!role || role.id === i.guildId || role.managed) return 'Ce rôle ne peut pas être donné par un bot.';
  if (!role.editable) return `**${role.name}** est au-dessus de mon rôle : monte mon rôle dans les paramètres du serveur, puis recommence.`;
  if (!i.memberPermissions.has(PermissionFlagsBits.ManageRoles) || require('./slash-core').roleAbove(i, role)) return `Tu ne peux pas donner **${role.name}** toi-même, donc je ne peux pas le donner à ta place.`;
  return null;
}
const who = id => `<@${id}> (\`${id}\`)`;

module.exports = { EMOJIS, GAVEL, TIMER, CROWN, STAR, KINDS, conf, emo, nameOf, open, onInteraction, view, publish, refresh, page, back, secret, row, btn, wait, roleError, who, isAdmin, NEED, NONE };
