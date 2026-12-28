// /backup comparer : ce qui change entre une sauvegarde et le serveur, avant de restaurer. Rien n'est modifié.
const { ChannelType } = require('discord.js');
const backup = require('./backup');

const MAX_NAMES = 12;
const key = s => String(s || '').trim().toLowerCase();
const s = n => (n > 1 ? 's' : '');
const isVoice = t => t === ChannelType.GuildVoice || t === ChannelType.GuildStageVoice;

// Ce qu'on compare pour chaque module. `id` : ce qui fait que deux éléments sont le même.
const KINDS = [
  { module: 'channels', one: 'salon', id: c => `${isVoice(c.type) ? 'v' : 't'}:${key(c.name)}`, show: c => (isVoice(c.type) ? c.name : `#${c.name}`) },
  { module: 'categories', one: 'catégorie', id: c => key(c.name), show: c => c.name },
  { module: 'roles', one: 'rôle', id: r => key(r.name), show: r => r.name },
  { module: 'emojis', one: 'émoji', id: e => key(e.name), show: e => `:${e.name}:` },
  { module: 'stickers', one: 'sticker', id: x => key(x.name), show: x => x.name },
  { module: 'bans', one: 'banni', id: b => b.id, show: b => `<@${b.id}>` },
];
const MODULES = [...KINDS.map(k => k.module), 'settings'];

const rights = list => JSON.stringify((list || []).filter(o => o.allow !== '0' || o.deny !== '0')
  .map(o => [o.everyone ? '@everyone' : o.memberId || key(o.roleName), o.allow, o.deny]).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
// Les différences entre deux éléments du même nom, en clair.
function changes(module, a, b) {
  const out = [];
  if (module === 'roles') {
    if (a.permissions !== b.permissions) out.push('permissions');
    if (a.color !== b.color) out.push('couleur');
    if (a.hoist !== b.hoist || a.mentionable !== b.mentionable) out.push('affichage');
  }
  if (module === 'channels' && a.type !== b.type) out.push('type');
  if (module === 'channels' || module === 'categories') {
    if (rights(a.permissionOverwrites) !== rights(b.permissionOverwrites)) out.push('permissions');
    if (key(a.parentName) !== key(b.parentName)) out.push('catégorie');
    if (['topic', 'nsfw', 'slowmode', 'bitrate', 'userLimit'].some(k => (a[k] || 0) !== (b[k] || 0))) out.push('réglages');
  }
  return out;
}

// Deux salons peuvent avoir le même nom : ils sont comparés un par un.
function pair(kind, saved, now) {
  const left = new Map();
  for (const x of now) { const id = kind.id(x); left.set(id, [...(left.get(id) || []), x]); }
  const back = [], changed = [];
  for (const x of saved) {
    const same = left.get(kind.id(x));
    if (!same?.length) { back.push(x); continue; }
    // Dans la même catégorie d'abord.
    const at = Math.max(0, same.findIndex(y => key(y.parentName) === key(x.parentName)));
    const diff = changes(kind.module, x, same.splice(at, 1)[0]);
    if (diff.length) changed.push([x, diff]);
  }
  return { back, changed, lost: [...left.values()].flat() };
}

const names = (list, show) => `${list.slice(0, MAX_NAMES).map(show).join(', ')}${list.length > MAX_NAMES ? ` et ${list.length - MAX_NAMES} de plus` : ''}`;

// Compare la sauvegarde avec le serveur. Renvoie les textes à afficher.
async function compare(guild, saved) {
  const data = backup.validateBackup(saved);
  const wanted = MODULES.filter(m => data.modules.includes(m));
  const { data: now, errors } = await backup.captureGuild(guild, wanted);
  const back = [], lost = [], changed = [];
  for (const kind of KINDS) {
    if (!now.modules.includes(kind.module)) continue;
    const r = pair(kind, data[kind.module], now[kind.module]);
    const line = list => `**${list.length} ${kind.one}${s(list.length)} :** ${names(list, kind.show)}`;
    if (r.back.length) back.push(line(r.back));
    // Les bannis du serveur ne sont pas retirés par une restauration.
    if (r.lost.length && kind.module !== 'bans') lost.push(line(r.lost));
    if (r.changed.length) changed.push(`**${r.changed.length} ${kind.one}${s(r.changed.length)} :** ${names(r.changed, ([x, d]) => `${kind.show(x)} (${d.join(', ')})`)}`);
  }
  if (now.modules.includes('settings') && data.settings) {
    const L = { name: 'nom', description: 'description', verificationLevel: 'niveau de vérification', defaultMessageNotifications: 'notifications', explicitContentFilter: 'filtre d’images', afkTimeout: 'délai AFK', afkChannelName: 'salon AFK', systemChannelName: 'salon système' };
    const diff = Object.keys(L).filter(k => (data.settings[k] ?? null) !== (now.settings?.[k] ?? null)).map(k => L[k]);
    if (diff.length) changed.push(`**Paramètres du serveur :** ${diff.join(', ')}`);
  }
  return { back, lost, changed, errors, same: !back.length && !lost.length && !changed.length, wipes: data.modules.includes('channels'), keepsMessages: data.modules.includes('messages') };
}

module.exports = { compare, pair, KINDS };
