const fs = require('fs');
const path = require('path');
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, GatewayIntentBits, Partials, ChannelType, PermissionFlagsBits: P,
} = require('discord.js');
const owners = require('./owners');
const buyers = require('./buyers');
const permctx = require('./permctx');
const T = require('./ticketdata');
const { td, V2, ephemeral, paragraph, modal, ContainerBuilder } = require('./ui');
const { fiche, menu, roles, channels, clean } = require('./kit');

const FILE = path.join(__dirname, '..', 'data', 'modmail.json');
const DEFAULTS = {
  guildId: null, categoryId: null, logId: null, enabled: false, anon: true, closeOnLeave: true, autoDelete: true, noCmd: true,
  roles: { access: [], mention: [], required: [], banned: [] }, tickets: {},
};
let db;
const get = () => {
  if (db) return db;
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  return (db = { ...structuredClone(DEFAULTS), ...db });
};
const save = () => {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(db));
  fs.renameSync(`${FILE}.tmp`, FILE);
};

const NONE = { parse: [] };
const BLUE = 0x3b6fd4, GREEN = 0x3ba55d, RED = 0xed4245, YELLOW = 0xf0b232;
const box = (text, color, rows = []) => {
  const c = new ContainerBuilder().addTextDisplayComponents(td(text.slice(0, 3800)));
  for (const r of rows) c.addActionRowComponents(r);
  return { components: [c], flags: V2, allowedMentions: NONE };
};
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const btn = (id, style, { label }) => new ButtonBuilder().setCustomId(id).setStyle(style).setLabel(label);
const closeRow = (userId) => row(btn(`mm_close:${userId}`, ButtonStyle.Danger, { label: 'Fermer le modmail' }));
const findByChannel = (id) => Object.entries(get().tickets).find(([, t]) => t.channelId === id);
const isBotBoss = (id) => owners.isOwner(id) || buyers.isBuyer(id);
const isStaff = (member) => !!member && (member.permissions.has(P.Administrator) || isBotBoss(member.id)
  || get().roles.access.some((r) => member.roles.cache.has(r)));

/* ---------- Panneau ---------- */
const adminIn = (guild, userId, member) => {
  if (isBotBoss(userId)) return true;
  if (member && guild.id === member.guild?.id) return !!member.permissions?.has(P.Administrator);
  return !!guild.members?.cache?.get(userId)?.permissions?.has(P.Administrator);
};
function canConfig(guild, member, userId) {
  const d = get();
  const target = d.guildId ? guild.client.guilds.cache.get(d.guildId) : guild;
  return !!target && adminIn(target, userId, member);
}

const SWITCHES = [
  ['enabled', 'Modmail ouvert', 'Les membres peuvent écrire au staff en privé'],
  ['anon', 'Réponses anonymes', 'Le membre ne voit pas qui lui répond'],
  ['closeOnLeave', 'Fermer au départ', 'Le modmail se ferme si le membre quitte le serveur'],
  ['autoDelete', 'Supprimer le salon', 'Le salon est supprimé à la fermeture'],
  ['noCmd', 'Réponse directe', 'Écrire dans le salon suffit pour répondre'],
];
const ROLES = [
  ['access', 'Rôles qui répondent', 'Ils voient les salons modmail.'], ['mention', 'Rôles prévenus', 'Mentionnés à chaque nouveau modmail.'],
  ['required', 'Rôles obligatoires', 'Il en faut un pour écrire au staff.'], ['banned', 'Rôles interdits', 'Ils ne peuvent pas écrire au staff.'],
];

function panel(guild, uid, view = 'main', member = null) {
  const d = get();
  const source = guild.client.guilds.cache.get(d.guildId);
  const id = (a) => `mm_${a}:${uid}`;
  const back = btn(id('view:main'), ButtonStyle.Secondary, { label: 'Retour' });
  const done = (p) => ({ ...fiche(p), allowedMentions: NONE });
  const name = source ? clean(source.name, 80) : '*à choisir*';

  if (view === 'source') {
    const guilds = [...guild.client.guilds.cache.values()]
      .filter((g) => adminIn(g, uid, member)).slice(0, 25);
    return done({ title: 'Serveur du modmail', side: back, parts: [{ text: 'Les salons modmail seront créés sur ce serveur.',
      rows: [menu(id('source'), 'Choisis le serveur', guilds.map((g) => [g.id, g.name]), d.guildId)] }] });
  }

  const here = d.guildId === guild.id;
  if (view === 'roles' && here) {
    return done({
      title: 'Rôles du modmail', side: back,
      parts: ROLES.map(([key, label, hint]) => ({ text: `**${label}**\n-# ${hint}`, rows: [roles(id(`role:${key}`), `Choisis : ${label.toLowerCase()}`, d.roles[key].filter((r) => guild.roles.cache.has(r)), { max: 10 })] })),
      rows: [row(btn(id('clear'), ButtonStyle.Secondary, { label: 'Retirer tous les rôles' }))],
    });
  }

  const { intents, partials = [] } = guild.client.options;
  const deaf = !intents.has(GatewayIntentBits.DirectMessages) || !partials.includes(Partials.Channel);
  const change = btn(id('view:source'), ButtonStyle.Secondary, { label: source ? 'Changer' : 'Choisir' });
  const parts = [
    deaf && '**Je ne reçois pas les messages privés :** redémarre le bot, et préviens le support si ça continue.',
    { text: `**Serveur :** ${name}`, side: change },
  ];
  if (!here) return done({ title: 'Modmail', parts: [...parts, 'Choisis le serveur, puis lance la commande modmail sur ce serveur pour le régler.'] });
  const salon = (key) => (guild.channels.cache.has(d[key]) ? `<#${d[key]}>` : '*à choisir*');
  return done({
    title: 'Modmail',
    parts: [...parts,
      { text: `**Catégorie des salons :** ${salon('categoryId')}`, rows: [channels(id('category'), 'Choisis la catégorie', guild.channels.cache.has(d.categoryId) ? d.categoryId : null, { types: [ChannelType.GuildCategory] })] },
      { text: `**Salon des logs :** ${salon('logId')}`, rows: [channels(id('logs'), 'Choisis le salon des logs', guild.channels.cache.has(d.logId) ? d.logId : null, { types: [ChannelType.GuildText] })] },
      { text: '**Ce qui est allumé**', rows: [menu(id('on'), 'Rien n’est allumé', SWITCHES, SWITCHES.map(([k]) => k).filter((k) => d[k]), { min: 0, max: SWITCHES.length })] },
    ],
    rows: [row(btn(id('view:roles'), ButtonStyle.Secondary, { label: 'Rôles' }), btn(id('reset'), ButtonStyle.Secondary, { label: 'Remettre à zéro' }))],
  });
}

async function open(message) {
  if (!permctx.isBypass() && !canConfig(message.guild, message.member, message.author.id)) {
    return message.channel.send(box("Tu n'as pas la permission de configurer le modmail.")).catch(() => {});
  }
  await message.channel.send(panel(message.guild, message.author.id, 'main', message.member));
}

/* ---------- Ouverture et relais ---------- */
async function log(client, text, color, files) {
  const ch = client.channels.cache.get(get().logId);
  if (!ch) return;
  await ch.send(box(text, color)).catch(() => {});
  if (files) await ch.send({ files }).catch(() => {});
}

async function relay(target, message, header, color, text = message.content) {
  const footer = `-# ${message.author.id} | <t:${Math.floor(Date.now() / 1000)}:t>`;
  await target.send(box(`**${header}**\n${(text || '*Pièce jointe*').slice(0, 3500)}\n${footer}`, color));
  const files = [...message.attachments.values()].map((a) => ({ attachment: a.url, name: a.name }));
  if (files.length) await target.send({ files });
}

const opening = new Set();
async function createTicket(user) {
  const d = get();
  const guild = user.client.guilds.cache.get(d.guildId);
  if (!d.enabled || !guild) return 'Le modmail est désactivé.';
  if (d.tickets[user.id] || opening.has(user.id)) return 'Tu as déjà un modmail ouvert.';
  const member = await guild.members.fetch(user.id).catch(() => null);
  if (d.roles.banned.some((r) => member?.roles.cache.has(r))) return "Tu n'as pas la permission d'ouvrir un modmail.";
  if (d.roles.required.length && !d.roles.required.some((r) => member?.roles.cache.has(r))) return "Tu n'as pas les rôles demandés.";
  opening.add(user.id);
  try {
    const allow = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks];
    const access = d.roles.access.filter((r) => guild.roles.cache.has(r));
    const channel = await guild.channels.create({
      name: `📩・${user.username}`.slice(0, 100), type: ChannelType.GuildText,
      parent: guild.channels.cache.has(d.categoryId) ? d.categoryId : null,
      permissionOverwrites: [
        { id: guild.id, deny: [P.ViewChannel] },
        { id: guild.members.me.id, allow: [...allow, P.ManageChannels, P.ManageMessages] },
        ...access.map((id) => ({ id, allow })),
      ],
    });
    d.tickets[user.id] = { channelId: channel.id };
    save();
    const prefix = require('./owner').guildPrefix(guild.id);
    const roles = d.roles.mention.filter((r) => guild.roles.cache.has(r));
    const payload = box(`### Nouveau modmail\n**Membre :** <@${user.id}>\n**Répondre :** ${d.noCmd ? 'écris dans ce salon' : `\`${prefix}reply <message>\``}\n**Fermer :** \`${prefix}closemail <raison>\`\n-# Un message qui commence par \`${prefix}\` n’est pas envoyé au membre. Identifiant : ${user.id}, ouvert <t:${Math.floor(Date.now() / 1000)}:f>`, BLUE, [closeRow(user.id)]);
    if (roles.length) payload.components.unshift(td(roles.map((r) => `<@&${r}>`).join(' ')));
    payload.allowedMentions = { roles };
    await channel.send(payload);
    await log(user.client, `**Modmail ouvert :** <#${channel.id}>\n**Membre :** <@${user.id}> (${user.id})`, GREEN);
    return null;
  } catch (e) {
    console.error('[modmail]', e);
    return 'Je n’ai pas pu ouvrir le modmail, préviens un administrateur.';
  } finally { opening.delete(user.id); }
}

async function close(client, userId, closer, reason) {
  const d = get();
  const t = d.tickets[userId];
  if (!t) return;
  delete d.tickets[userId];
  save();
  reason = reason?.trim().slice(0, 1000) || 'Aucune raison spécifiée';
  const user = await client.users.fetch(userId).catch(() => null);
  await user?.send(box(`**Ton modmail a été fermé**\n${reason}`, RED)).catch(() => {});
  const channel = client.channels.cache.get(t.channelId);
  let files;
  if (channel) {
    await channel.send(box('Fermeture du modmail en cours...')).catch(() => {});
    const tr = await T.buildTranscript(channel);
    files = [{ attachment: tr.buffer, name: tr.name }];
  }
  await log(client, `**Modmail fermé :** ${reason}\n**Membre :** <@${userId}> (${userId})\n**Fermé par :** <@${closer.id}>`, RED, files);
  if (!channel) return;
  if (d.autoDelete) return channel.delete().catch(() => {});
  await channel.setName(`fermé-${user?.username || userId}`.slice(0, 100)).catch(() => {});
}

const pending = new Map();
async function onDM(message) {
  const d = get();
  if (message.author.bot) return;
  console.log(`[modmail] MP reçu de ${message.author.id}`);
  if (!d.enabled) return message.channel.send(box('Le modmail est désactivé. Un administrateur doit l\'activer avec `+modmail`.', RED));
  const uid = message.author.id;
  const t = d.tickets[uid];
  const cmd = message.content.match(/^\+?closemail(?:\s+([\s\S]+))?$/i);
  if (cmd) return t && close(message.client, uid, message.author, cmd[1]);
  if (t) {
    const channel = message.client.channels.cache.get(t.channelId);
    if (channel) {
      await relay(channel, message, message.author.username, BLUE);
      return message.react('✅').catch(() => {});
    }
    delete d.tickets[uid];
    save();
  }
  const asked = pending.has(uid);
  pending.set(uid, message);
  if (asked) return;
  await message.channel.send(box('Envoyer ce message au support ?\n-# Les abus sont sanctionnés.', BLUE,
    [row(btn('mm_send', ButtonStyle.Secondary, { label: 'Envoyer au support' }), btn('mm_cancel', ButtonStyle.Secondary, { label: 'Annuler' }))]));
}

async function staffReply(message, text) {
  const found = findByChannel(message.channelId);
  if (!found || !isStaff(message.member)) return;
  const user = await message.client.users.fetch(found[0]).catch(() => null);
  const name = get().anon ? 'Support Anonyme' : message.author.username;
  try {
    await relay(user, message, name, YELLOW, text);
  } catch {
    return message.reply(box('Impossible de contacter ce membre (MP fermés ou serveur quitté).'));
  }
  await relay(message.channel, message, message.author.username, YELLOW, text);
  await message.delete().catch(() => {});
}

// Renvoie true si le message a été traité par le modmail
async function onMessage(message, prefix) {
  if (!findByChannel(message.channelId) || !get().noCmd || message.content.startsWith(prefix)) return false;
  await staffReply(message, message.content);
  return true;
}

async function onCommand(message, cmd, args) {
  const raw = message.content.replace(/^\S+\s*/, '');
  if (cmd === 'reply') return raw || message.attachments.size ? staffReply(message, raw) : message.reply(require('./owner').withPrefix('Utilisation : `+reply <message>`', message.guild?.id));
  const found = findByChannel(message.channelId);
  if (found && (isStaff(message.member) || permctx.isBypass())) await close(message.client, found[0], message.author, args.join(' '));
}

async function onInteraction(i) {
  const [action, a, b] = i.customId.slice(3).split(':');
  const d = get();

  if (action === 'cancel') {
    pending.delete(i.user.id);
    return i.update(box('Envoi annulé.', RED));
  }
  if (action === 'send') {
    const first = pending.get(i.user.id);
    if (!first) return i.update(box('Trop tard pour celui-là : renvoie ton message.', RED));
    pending.delete(i.user.id);
    await i.deferUpdate();
    const error = await createTicket(i.user);
    if (error) return i.editReply(box(error, RED));
    await relay(i.client.channels.cache.get(d.tickets[i.user.id].channelId), first, i.user.username, BLUE);
    return i.editReply(box('Ton message est arrivé au staff. Écris ici, tout lui est transmis.\n-# Pour fermer : le bouton ci-dessous, ou écris `closemail`.', BLUE, [closeRow(i.user.id)]));
  }
  if (action === 'close' || action === 'reason') {
    if (i.user.id !== a && !isStaff(i.member)) return i.reply(ephemeral("Tu n'as pas la permission de fermer ce modmail."));
    if (!d.tickets[a]) return i.reply(ephemeral('Ce modmail est déjà fermé.'));
    if (action === 'close') return i.showModal(modal(`mm_reason:${a}`, 'Clôture du modmail', [['Raison de la clôture du modmail', paragraph('reason', false, { max: 1000 })]]));
    await i.reply(ephemeral('Modmail fermé.'));
    return close(i.client, a, i.user, i.fields.getTextInputValue('reason'));
  }

  // Panneau : le dernier segment est l'auteur de la commande
  const uid = b ?? a;
  if (i.user.id !== uid) return i.reply(ephemeral("Ce menu ne t'appartient pas."));
  if (!canConfig(i.guild, i.member, uid)) return i.reply(ephemeral("Tu n'as pas la permission de configurer le modmail."));
  let view = 'main';
  if (action === 'view') view = a;
  else if (action === 'source') {
    const g = i.client.guilds.cache.get(i.values[0]);
    if (!g || !adminIn(g, uid, i.member)) return i.reply(ephemeral('Serveur non autorisé.'));
    if (g.id !== d.guildId) Object.assign(d, structuredClone(DEFAULTS), { guildId: g.id, tickets: d.tickets });
  } else if (i.guild.id !== d.guildId) {
    return i.update(panel(i.guild, uid, 'main', i.member));
  } else if (action === 'category') d.categoryId = i.values[0] || null;
  else if (action === 'logs') d.logId = i.values[0] || null;
  else if (action === 'on') for (const [k] of SWITCHES) d[k] = i.values.includes(k);
  else if (action === 'toggle') d[a] = !d[a]; // bouton d’un ancien panneau
  else if (action === 'role') { d.roles[a] = i.values; view = 'roles'; }
  else if (action === 'clear') { d.roles = structuredClone(DEFAULTS.roles); view = 'roles'; }
  else if (action === 'reset') Object.assign(d, structuredClone(DEFAULTS), { guildId: d.guildId, tickets: d.tickets });
  save();
  return i.update(panel(i.guild, uid, view, i.member));
}

async function onLeave(member) {
  const d = get();
  if (d.closeOnLeave && member.guild.id === d.guildId && d.tickets[member.id]) {
    await close(member.client, member.id, member.client.user, 'Le membre a quitté le serveur');
  }
}

module.exports = { open, onDM, onMessage, onCommand, onInteraction, onLeave };
