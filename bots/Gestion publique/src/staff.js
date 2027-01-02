// Staff : notes sur les membres (+note, +notes), sanctions en cours (+sanctions) et mode raid doux (+raidmode).
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, MessageFlags, PermissionFlagsBits, StringSelectMenuBuilder } = require('discord.js');
const pages = require('./pages');
const { card, V2, modal, short } = require('./ui');
const store = require('./store');
const { fiche, clean } = require('./kit');
const logs = require('./logs');
const ensemble = require('./ensemble');

const BLUE = 0x5865F2, RED = 0xED4245, GREEN = 0x57F287, YELLOW = 0xFEE75C;
const secret = (t, color = RED) => ({ components: [card(color, [t])], flags: V2 | MessageFlags.Ephemeral });
const btn = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const isMod = i => i.memberPermissions?.has(PermissionFlagsBits.ModerateMembers);
const isAdmin = i => i.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
const ts = ms => `<t:${Math.floor(ms / 1000)}:R>`;

// ---------- Notes ----------
const NOTES = gid => store.get(gid, 'notes', {});

// Les plus récentes d’abord, 10 par page.
function notesCard(gid, uid, note, page = 0) {
  const all = NOTES(gid)[uid] || [], t = pages.tranche(all.map((n, k) => ({ ...n, num: k + 1 })).reverse(), page, 10);
  const rows = t.list.length ? [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`st_ndel:${uid}`).setPlaceholder('Choisis la note à supprimer')
    .addOptions(t.list.map(n => ({ label: n.text.slice(0, 100), description: `Note ${n.num}`, value: String(n.at) }))))] : [];
  const nav = pages.nav(p => `st_npage:${uid}:${p}`, t);
  return card(BLUE, [
    '## Notes du staff',
    `**Membre :** <@${uid}>`,
    t.list.length ? t.list.map(n => `**${n.num}.** ${clean(n.text, 280)}\n-# par <@${n.by}> ${ts(n.at)}`).join('\n') : '*aucune note*',
    pages.numero(t) || null,
    note ? `-# ${note}` : null,
  ], nav ? [...rows, nav] : rows);
}

async function addNote(i) {
  if (!isMod(i)) return i.reply(secret('Il faut la permission « Exclure temporairement des membres ».'));
  const user = i.options.getUser('membre');
  const text = (i.options.getString('texte') || '').trim();
  if (!text) return i.reply(secret('Écris le texte de la note.'));
  const all = NOTES(i.guildId);
  (all[user.id] ??= []).push({ by: i.user.id, at: Date.now(), text: text.slice(0, 500) });
  if (all[user.id].length > 50) all[user.id].shift();
  store.save();
  return i.reply({ components: [notesCard(i.guildId, user.id, 'Note ajoutée. Seul le staff peut la voir avec la commande notes.')], flags: V2 | MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
}

async function showNotes(i) {
  if (!isMod(i)) return i.reply(secret('Il faut la permission « Exclure temporairement des membres ».'));
  const user = i.options.getUser('membre');
  return i.reply({ components: [notesCard(i.guildId, user.id)], flags: V2 | MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
}

// ---------- Sanctions en cours ----------
const muteRoleOf = guild => {
  const id = store.peek(guild.id, 'moderation')?.muteRoleId;
  return (id && guild.roles.cache.get(id)) || guild.roles.cache.find(r => ['muet', 'muted', 'mute'].includes(r.name.toLowerCase())) || null;
};

async function active(guild) {
  const out = [];
  const bans = require('./tempbans').items(guild.id);
  for (const b of Object.values(bans)) out.push({ kind: 'ban', id: b.userId, label: 'Ban temporaire', until: b.until, reason: b.reason });
  await guild.members.fetch().catch(() => {});
  const role = muteRoleOf(guild);
  for (const m of guild.members.cache.values()) {
    if (role && m.roles.cache.has(role.id)) out.push({ kind: 'mute', id: m.id, label: 'Muet (rôle)' });
    if (m.communicationDisabledUntilTimestamp > Date.now()) out.push({ kind: 'to', id: m.id, label: 'Exclusion temporaire', until: m.communicationDisabledUntilTimestamp });
  }
  return out;
}

async function sanctionsCard(guild, note, page = 0) {
  const list = await active(guild), t = pages.tranche(list, page);
  const users = new Map();
  await ensemble(t.list.filter(s => s.kind === 'ban'), async s => { users.set(s.id, (await guild.client.users.fetch(s.id)).username); });
  const name = s => users.get(s.id) || guild.members.cache.get(s.id)?.user.username || s.id;
  const rows = list.length ? [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('st_lift').setPlaceholder('Choisis la sanction à lever')
    .addOptions(t.list.map(s => ({ label: `${name(s)} : ${s.label}`.slice(0, 100), value: `${s.kind}:${s.id}` }))))] : [];
  const nav = pages.nav(p => `st_spage:${p}`, t);
  if (nav) rows.push(nav);
  rows.push(new ActionRowBuilder().addComponents(btn('st_sref', 'Actualiser')));
  return card(list.length ? YELLOW : GREEN, [
    '## Sanctions en cours',
    list.length ? t.list.map(s => `**${s.label}** : <@${s.id}>${s.until ? `, fin ${ts(s.until)}` : ''}${s.reason ? `\n-# ${clean(s.reason, 100).replace(/\n/g, ' ')}` : ''}`).join('\n') : 'Aucune sanction en cours.',
    pages.numero(t) || null,
    note ? `-# ${note}` : null,
  ], rows);
}

async function sanctions(i) {
  if (!isMod(i)) return i.reply(secret('Il faut la permission « Exclure temporairement des membres ».'));
  if (i.deferReply) await i.deferReply().catch(() => {});
  const body = { components: [await sanctionsCard(i.guild)], flags: V2, allowedMentions: { parse: [] } };
  return i.deferred ? i.editReply(body) : i.reply(body);
}

async function lift(i, value) {
  const [kind, uid] = value.split(':');
  const why = `Levée par ${i.user.tag}`;
  if (kind === 'ban') {
    if (!i.memberPermissions?.has(PermissionFlagsBits.BanMembers)) return 'Il faut la permission « Bannir des membres ».';
    // Débannir d’abord : refusé, le ban temporaire reste programmé. 10026 : il n’était déjà plus banni.
    const no = await i.guild.members.unban(uid, why).then(() => false, e => e?.code !== 10026);
    if (no) return 'Je n’ai pas pu le débannir : il me faut la permission « Bannir des membres ».';
    require('./tempbans').cancel(i.guildId, uid);
    await logs.record(i.guild, { type: 'unban', userId: uid, moderatorId: i.user.id, reason: why }).catch(() => {});
    return 'Ban levé.';
  }
  const m = await i.guild.members.fetch(uid).catch(() => null);
  if (!m) return 'Ce membre n’est plus sur le serveur.';
  const refused = 'Je n’ai pas pu : mon rôle doit être au-dessus du sien, avec la permission qui convient.';
  if (kind === 'mute') { const r = muteRoleOf(i.guild); return r ? m.roles.remove(r, why).then(() => 'Mute levé.', () => refused) : 'Le rôle muet n’existe plus.'; }
  return m.timeout(null, why).then(() => 'Exclusion levée.', () => refused);
}

// ---------- Mode raid doux ----------
const RM = gid => store.get(gid, 'softraid', { on: false, joins: 8, seconds: 30, minutes: 10, slow: 10, active: null });
const waves = new Map(); // guild -> [{id, at}]
const ends = new Map();

function raidCard(gid, note) {
  const r = RM(gid);
  return fiche({
    title: 'Mode raid doux', sub: '-# Les salons ralentissent et les nouveaux attendent. Personne n’est expulsé ni banni.',
    parts: [
      { text: `**État :** ${r.on ? 'activé' : 'désactivé'}`, side: btn('st_rtoggle', r.on ? 'Désactiver' : 'Activer') },
      { text: `**Déclenché par :** ${r.joins} arrivées en ${r.seconds} s\n**Durée :** ${r.minutes} min\n**Lenteur des salons :** ${r.slow} s entre deux messages`, side: btn('st_redit', 'Modifier') },
      r.active ? { text: `**Raid en cours :** fin ${ts(r.active.until)}, ${r.active.held.length} membre${r.active.held.length > 1 ? 's' : ''} en attente`, side: btn('st_rstop', 'Arrêter') } : null,
    ],
    foot: note || undefined,
  }).components[0];
}

async function raidmode(i) {
  if (!isAdmin(i)) return i.reply(secret('Il faut la permission « Gérer le serveur ».'));
  return i.reply({ components: [raidCard(i.guildId)], flags: V2 });
}

async function hold(member, r) {
  const ms = Math.max(60_000, r.active.until - Date.now());
  await member.timeout(Math.min(ms, 28 * 86400_000), 'Mode raid doux').catch(() => {});
  if (!r.active.held.includes(member.id)) r.active.held.push(member.id);
}

function arm(client, gid) {
  const r = store.peek(gid, 'softraid');
  if (!r?.active) return;
  clearTimeout(ends.get(gid));
  const t = setTimeout(() => stop(client, gid).catch(() => {}), Math.max(0, r.active.until - Date.now()));
  t.unref?.();
  ends.set(gid, t);
}

async function start(guild, recent) {
  const r = RM(guild.id);
  r.active = { until: Date.now() + r.minutes * 60_000, prev: {}, held: [] };
  for (const ch of guild.channels.cache.values()) {
    if (ch.type !== ChannelType.GuildText || (ch.rateLimitPerUser || 0) >= r.slow) continue;
    r.active.prev[ch.id] = ch.rateLimitPerUser || 0;
    await ch.setRateLimitPerUser(r.slow, 'Mode raid doux').catch(() => { delete r.active.prev[ch.id]; });
  }
  for (const id of recent) { const m = guild.members.cache.get(id); if (m) await hold(m, r); }
  store.save();
  arm(guild.client, guild.id);
  await logs.sendLog(guild, 'Mode raid doux', `**${recent.length}** arrivées en ${r.seconds} s : salons ralentis et nouveaux membres en attente jusqu’à ${ts(r.active.until)}.`, null, 'raidlog').catch(() => {});
}

async function stop(client, gid) {
  const r = store.peek(gid, 'softraid');
  if (!r?.active || !client.token) return; // bot arrêté : ce sera fait au prochain démarrage
  const guild = client.guilds.cache.get(gid);
  if (guild) {
    for (const [id, n] of Object.entries(r.active.prev)) await guild.channels.cache.get(id)?.setRateLimitPerUser(n, 'Fin du mode raid doux').catch(() => {});
    for (const id of r.active.held) await guild.members.cache.get(id)?.timeout(null, 'Fin du mode raid doux').catch(() => {});
    await logs.sendLog(guild, 'Mode raid doux', 'Fin du mode raid doux : salons et membres remis comme avant.', null, 'raidlog').catch(() => {});
  }
  r.active = null;
  store.save();
  clearTimeout(ends.get(gid));
}

async function onJoin(member) {
  if (member.user.bot) return;
  const r = store.peek(member.guild.id, 'softraid');
  if (!r?.on) return;
  if (r.active) { await hold(member, r); store.save(); return; }
  const now = Date.now();
  const list = (waves.get(member.guild.id) || []).filter(x => now - x.at < r.seconds * 1000);
  list.push({ id: member.id, at: now });
  waves.set(member.guild.id, list);
  if (list.length >= r.joins) { waves.delete(member.guild.id); await start(member.guild, list.map(x => x.id)); }
}

function restore(client) {
  for (const gid of store.guildsWith('softraid')) arm(client, gid);
}

// ---------- Interactions ----------
async function onInteraction(i) {
  const [id, arg] = i.customId.split(':');
  if (id === 'st_ndel' || id === 'st_npage') {
    if (!isMod(i)) return i.reply(secret('Réservé au staff.'));
    let said, page = Number(i.customId.split(':')[2]) || 0;
    if (id === 'st_ndel') {
      // Par la date de la note, pas par sa place : un collègue a pu en supprimer une autre entre-temps.
      const list = NOTES(i.guildId)[arg] || [], at = list.findIndex(n => String(n.at) === i.values[0]);
      if (at >= 0) { list.splice(at, 1); store.save(); }
      said = at >= 0 ? 'Note supprimée.' : 'Cette note n’existe plus.';
    }
    return i.update({ components: [notesCard(i.guildId, arg, said, page)], flags: V2, allowedMentions: { parse: [] } });
  }
  if (id === 'st_spage') {
    if (!isMod(i)) return i.reply(secret('Réservé au staff.'));
    await i.deferUpdate().catch(() => {});
    return i.editReply({ components: [await sanctionsCard(i.guild, null, Number(arg))], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});
  }
  if (id === 'st_lift' || id === 'st_sref') {
    if (!isMod(i)) return i.reply(secret('Réservé au staff.'));
    await i.deferUpdate().catch(() => {});
    const note = id === 'st_lift' ? await lift(i, i.values[0]) : 'Liste à jour.';
    return i.editReply({ components: [await sanctionsCard(i.guild, note)], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});
  }
  if (!isAdmin(i)) return i.reply(secret('Il faut la permission « Gérer le serveur ».'));
  const r = RM(i.guildId);
  if (id === 'st_rtoggle') { r.on = !r.on; store.save(); return i.update({ components: [raidCard(i.guildId, r.on ? 'Mode raid doux activé.' : 'Mode raid doux désactivé.')], flags: V2 }); }
  if (id === 'st_rstop') {
    await i.deferUpdate(); // remettre salons et membres peut prendre plus de 3 secondes
    await stop(i.client, i.guildId);
    return i.editReply({ components: [raidCard(i.guildId, 'Raid arrêté, tout est remis comme avant.')], flags: V2 });
  }
  if (id === 'st_redit') return i.showModal(modal('st_rsave', 'Seuils du mode raid doux', [
    ['Nombre d’arrivées (3 à 50)', short('joins', true, { max: 2, value: r.joins })],
    ['En combien de secondes (5 à 300)', short('seconds', true, { max: 3, value: r.seconds })],
    ['Durée en minutes (1 à 120)', short('minutes', true, { max: 3, value: r.minutes })],
    ['Lenteur des salons en secondes (1 à 60)', short('slow', true, { max: 2, value: r.slow })],
  ]));
  if (id === 'st_rsave') {
    const num = (k, a, b) => { const n = parseInt(i.fields.getTextInputValue(k), 10); return Number.isFinite(n) ? Math.min(b, Math.max(a, n)) : r[k]; };
    Object.assign(r, { joins: num('joins', 3, 50), seconds: num('seconds', 5, 300), minutes: num('minutes', 1, 120), slow: num('slow', 1, 60) });
    store.save();
    return i.update({ components: [raidCard(i.guildId, 'Seuils enregistrés.')], flags: V2 });
  }
}

module.exports = { addNote, showNotes, sanctions, raidmode, onJoin, restore, onInteraction };
