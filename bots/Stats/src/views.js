// Les écrans en containers (Components V2), sans couleur ni emoji.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, SectionBuilder, SeparatorBuilder, SeparatorSpacingSize, TextDisplayBuilder, ThumbnailBuilder } = require('discord.js');
const t = require('./tracker');

const V2 = MessageFlags.IsComponentsV2;
const nf = n => Number(n || 0).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ');
const hours = s => `${(s / 3600).toLocaleString('fr-FR', { maximumFractionDigits: s >= 36000 ? 0 : s >= 3600 ? 1 : 2 })} h`;
const msgs = n => `${nf(n)} message${n > 1 ? 's' : ''}`;
const date = ts => new Date(ts).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' });
const now = () => new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(' ', ' à ');
const short = key => `${key.slice(8, 10)}/${key.slice(5, 7)}`;
const BARS = '▁▂▃▄▅▆▇█';
const spark = vals => { const max = Math.max(...vals); return vals.map(v => (max ? BARS[Math.min(7, Math.round((v / max) * 7))] : BARS[0])).join(''); };
const chan = (guild, id) => (guild.channels.cache.has(id) ? `<#${id}>` : 'salon supprimé');

const td = s => new TextDisplayBuilder().setContent(s);
const sep = (big = false) => new SeparatorBuilder().setDivider(true).setSpacing(big ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small);
function tabs(prefix, list, current) {
  return new ActionRowBuilder().addComponents(list.map(([id, label]) => new ButtonBuilder().setCustomId(`${prefix}:${id}`).setLabel(label).setStyle(id === current ? ButtonStyle.Primary : ButtonStyle.Secondary)));
}
function head(c, text, image) {
  if (image) c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(td(text)).setThumbnailAccessory(new ThumbnailBuilder().setURL(image)));
  else c.addTextDisplayComponents(td(text));
}
const foot = (c, gid) => c.addSeparatorComponents(sep()).addTextDisplayComponents(td(`-# Période : 14 derniers jours. Données au ${now()} (heure de Paris).${t.since(gid) ? ` Comptées depuis le ${date(`${t.since(gid)}T12:00:00Z`)}.` : ''}`));

// Rang d'un membre (1 = premier) sur une colonne (0 messages, 1 vocal), ou null s'il n'a rien.
function rank(all, uid, i) {
  const mine = all[uid]?.[i] || 0;
  if (!mine) return null;
  return 1 + Object.values(all).filter(a => a[i] > mine).length;
}
const top = (all, i, n) => Object.entries(all).filter(([, a]) => a[i] > 0).sort((a, b) => b[1][i] - a[1][i]).slice(0, n);

// ---------- Stats d'un membre ----------
const USER_TABS = [['g', 'Général'], ['m', 'Messages'], ['v', 'Vocal'], ['r', 'Classements']];

function user(member, page = 'g') {
  const g = member.guild, uid = member.id, gid = g.id;
  const name = member.displayName || member.user.username;
  const c = new ContainerBuilder();
  const d1 = t.users(gid, 1)[uid] || [0, 0], d7 = t.users(gid, 7)[uid] || [0, 0], all14 = t.users(gid, 14), d14 = all14[uid] || [0, 0];
  const s = t.series(gid, 14, uid);

  if (page === 'g') {
    head(c, [
      `## Stats de ${name}`,
      `@${member.user.username} sur ${g.name}`,
      `Compte créé le **${date(member.user.createdTimestamp)}**`,
      member.joinedTimestamp ? `Arrivé le **${date(member.joinedTimestamp)}**` : null,
      `Série : **${t.streak(gid, uid)} jour${t.streak(gid, uid) > 1 ? 's' : ''}** d’affilée`,
    ].filter(Boolean).join('\n'), member.displayAvatarURL({ extension: 'png', size: 256 }));
    const rm = rank(all14, uid, 0), rv = rank(all14, uid, 1);
    const total = nf(g.memberCount);
    c.addSeparatorComponents(sep()).addTextDisplayComponents(td([
      '### Classements',
      `Messages : ${rm ? `**#${nf(rm)}** sur ${total}` : 'pas classé'}`,
      `Vocal : ${rv ? `**#${nf(rv)}** sur ${total}` : 'pas classé'}`,
    ].join('\n')));
    c.addSeparatorComponents(sep()).addTextDisplayComponents(td([
      '### Messages',
      `1 jour : **${msgs(d1[0])}**`, `7 jours : **${msgs(d7[0])}**`, `14 jours : **${msgs(d14[0])}**`,
    ].join('\n')));
    c.addTextDisplayComponents(td([
      '### Vocal',
      `1 jour : **${hours(d1[1])}**`, `7 jours : **${hours(d7[1])}**`, `14 jours : **${hours(d14[1])}**`,
    ].join('\n')));
    const uc = t.userChannels(gid, uid, 14);
    const favM = top(uc, 0, 1)[0], favV = top(uc, 1, 1)[0];
    c.addSeparatorComponents(sep()).addTextDisplayComponents(td([
      '### Salons favoris',
      favM ? `Écrit : ${chan(g, favM[0])}, ${msgs(favM[1][0])}` : 'Écrit : aucun message pour l’instant',
      favV ? `Vocal : ${chan(g, favV[0])}, ${hours(favV[1][1])}` : 'Vocal : pas encore de vocal',
    ].join('\n')));
    c.addSeparatorComponents(sep()).addTextDisplayComponents(td([
      '### Activité',
      `Messages \`${spark(s.map(x => x[1]))}\``,
      `Vocal       \`${spark(s.map(x => x[2]))}\``,
      `-# Du ${short(s[0][0])} au ${short(s[s.length - 1][0])}, un trait par jour.`,
    ].join('\n')));
  } else if (page === 'm' || page === 'v') {
    const i = page === 'm' ? 0 : 1, show = i ? x => hours(x) : x => msgs(x);
    head(c, `## ${i ? 'Vocal' : 'Messages'} de ${name}\n14 jours : **${show(d14[i])}**, 7 jours : **${show(d7[i])}**, aujourd’hui : **${show(d1[i])}**`, member.displayAvatarURL({ extension: 'png', size: 256 }));
    c.addSeparatorComponents(sep()).addTextDisplayComponents(td(['### Jour par jour', ...[...s].reverse().map(x => `${short(x[0])} : ${x[i + 1] ? `**${show(x[i + 1])}**` : '-'}`)].join('\n')));
    const list = top(t.userChannels(gid, uid, 14), i, 5);
    c.addSeparatorComponents(sep()).addTextDisplayComponents(td(['### Salons', ...(list.length ? list.map(([id, a], n) => `${n + 1}. ${chan(g, id)} : **${show(a[i])}**`) : ['Rien pour l’instant.'])].join('\n')));
  } else {
    head(c, `## Classements\nSur les 14 derniers jours, ${g.name}`, member.displayAvatarURL({ extension: 'png', size: 256 }));
    for (const [i, title, show] of [[0, 'Messages', msgs], [1, 'Vocal', hours]]) {
      const list = top(all14, i, 10), r = rank(all14, uid, i);
      c.addSeparatorComponents(sep()).addTextDisplayComponents(td([`### ${title}`, ...(list.length ? list.map(([id, a], n) => `${n + 1}. <@${id}> : **${show(a[i])}**`) : ['Personne pour l’instant.']),
        `-# Place de ${name} : ${r ? `#${nf(r)}` : 'pas classé'}`].join('\n')));
    }
  }
  foot(c, gid);
  c.addActionRowComponents(tabs(`st:u:${uid}`, USER_TABS, page));
  return { components: [c], flags: V2, allowedMentions: { parse: [] } };
}

// ---------- Stats du serveur ----------
const GUILD_TABS = [['g', 'Général'], ['r', 'Classements'], ['s', 'Salons']];

function guild(g, page = 'g') {
  const gid = g.id, c = new ContainerBuilder();
  const u1 = t.users(gid, 1), u7 = t.users(gid, 7), u14 = t.users(gid, 14);
  const tot = all => Object.values(all).reduce((a, x) => [a[0] + x[0], a[1] + x[1]], [0, 0]);
  const T1 = tot(u1), T7 = tot(u7), T14 = tot(u14);
  const s = t.series(gid, 14);
  const icon = g.iconURL({ extension: 'png', size: 256 });

  if (page === 'g') {
    const bots = g.members.cache.filter(m => m.user.bot).size;
    const inVoice = g.voiceStates.cache.filter(v => v.channelId && !v.member?.user?.bot).size;
    head(c, [
      `## Stats de ${g.name}`,
      `Créé le **${date(g.createdTimestamp)}**`,
      `Membres : **${nf(g.memberCount)}**${g.members.cache.size >= g.memberCount ? ` (${nf(g.memberCount - bots)} humains, ${nf(bots)} bots)` : ''}`,
      `En vocal maintenant : **${nf(inVoice)}**`,
    ].join('\n'), icon);
    c.addSeparatorComponents(sep()).addTextDisplayComponents(td(['### Messages', `1 jour : **${msgs(T1[0])}**`, `7 jours : **${msgs(T7[0])}**`, `14 jours : **${msgs(T14[0])}**`].join('\n')));
    c.addTextDisplayComponents(td(['### Vocal', `1 jour : **${hours(T1[1])}**`, `7 jours : **${hours(T7[1])}**`, `14 jours : **${hours(T14[1])}**`].join('\n')));
    const active = n => Object.values(n).filter(a => a[0] || a[1]).length;
    c.addSeparatorComponents(sep()).addTextDisplayComponents(td(['### Membres actifs', `Aujourd’hui : **${nf(active(u1))}**`, `7 jours : **${nf(active(u7))}**`, `14 jours : **${nf(active(u14))}**`].join('\n')));
    c.addSeparatorComponents(sep()).addTextDisplayComponents(td([
      '### Activité',
      `Messages \`${spark(s.map(x => x[1]))}\``,
      `Vocal       \`${spark(s.map(x => x[2]))}\``,
      `-# Du ${short(s[0][0])} au ${short(s[s.length - 1][0])}, un trait par jour.`,
    ].join('\n')));
  } else if (page === 'r') {
    head(c, `## Classements de ${g.name}\nSur les 14 derniers jours`, icon);
    for (const [i, title, show] of [[0, 'Messages', msgs], [1, 'Vocal', hours]]) {
      const list = top(u14, i, 10);
      c.addSeparatorComponents(sep()).addTextDisplayComponents(td([`### ${title}`, ...(list.length ? list.map(([id, a], n) => `${n + 1}. <@${id}> : **${show(a[i])}**`) : ['Personne pour l’instant.'])].join('\n')));
    }
  } else {
    head(c, `## Salons de ${g.name}\nSur les 14 derniers jours`, icon);
    const ch = t.channels(gid, 14);
    for (const [i, title, show] of [[0, 'Salons écrits', msgs], [1, 'Salons vocaux', hours]]) {
      const list = top(ch, i, 10);
      c.addSeparatorComponents(sep()).addTextDisplayComponents(td([`### ${title}`, ...(list.length ? list.map(([id, a], n) => `${n + 1}. ${chan(g, id)} : **${show(a[i])}**`) : ['Rien pour l’instant.'])].join('\n')));
    }
  }
  foot(c, gid);
  c.addActionRowComponents(tabs('st:t', GUILD_TABS, page));
  return { components: [c], flags: V2, allowedMentions: { parse: [] } };
}

function help(prefix) {
  const c = new ContainerBuilder().addTextDisplayComponents(td([
    '## Commandes',
    `\`${prefix}u [membre]\` : tes stats, ou celles d’un membre (messages, vocal, classements, salons favoris).`,
    `\`${prefix}t\` : les stats du serveur.`,
    `\`${prefix}help\` : cette liste.`,
    '-# Les mêmes commandes existent en / : /stats, /serveur, /help.',
  ].join('\n')));
  return { components: [c], flags: V2 };
}

const note = text => ({ components: [new ContainerBuilder().addTextDisplayComponents(td(text))], flags: V2 | MessageFlags.Ephemeral });

module.exports = { user, guild, help, note, V2 };
