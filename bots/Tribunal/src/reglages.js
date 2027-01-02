// Les réglages d'un serveur : décrits une seule fois dans src/schema.js, réglables sur Discord (/config) et sur le site.
// schema = [{ id, title, desc, fields: [{ key, label, type, def, hint, … }] }]
//   types : bool, role, roles, channel (kinds), channels, category, number (min, max, unit : « min », « s », « h », « j », « pts »), text (max), long (max), choice (ch : [[valeur, nom]]), image
//   Une valeur vide est null, '' ou [] ; `def` est la valeur d'un serveur neuf.
const { ChannelType } = require('discord.js');
const kit = require('./kit');
const run = require('./run');
const schema = require('./schema');

const FIELDS = Object.fromEntries(schema.flatMap(s => s.fields.map(f => [f.key, { ...f, section: s.id }])));
const copy = v => (Array.isArray(v) ? [...v] : v);
const store = require('./store').open('reglages.json', () => Object.fromEntries(Object.values(FIELDS).map(f => [f.key, copy(f.def ?? (['roles', 'channels'].includes(f.type) ? [] : f.type === 'bool' ? false : ['text', 'long'].includes(f.type) ? '' : null))])));
const get = gid => store.get(gid);
const listeners = new Set(); // (guild, clé) => … : appelé après chaque changement
const changed = fn => listeners.add(fn);

const KINDS = { text: [ChannelType.GuildText, ChannelType.GuildAnnouncement], voice: [ChannelType.GuildVoice, ChannelType.GuildStageVoice], category: [ChannelType.GuildCategory], any: [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.GuildForum] };
const kindOf = f => (f.type === 'category' ? KINDS.category : KINDS[f.kinds || 'text']);

// Vérifie une valeur : { v } ou { error }.
function parse(f, raw) {
  const s = typeof raw === 'string' ? raw.trim() : raw;
  if (f.type === 'bool') return { v: s === true || s === 'true' };
  if (f.type === 'number') {
    const n = typeof s === 'number' ? s : /^-?\d{1,9}$/.test(String(s ?? '').replace(/\s/g, '')) ? Number(String(s).replace(/\s/g, '')) : NaN;
    if (!Number.isInteger(n) || n < (f.min ?? 0) || n > (f.max ?? 1e9)) return { error: `**${f.label}** : un nombre entre ${kit.nf(f.min ?? 0)} et ${kit.nf(f.max ?? 1e9)}.` };
    return { v: n };
  }
  if (f.type === 'text' || f.type === 'long') return { v: String(s ?? '').slice(0, f.max || (f.type === 'long' ? 1500 : 100)) };
  if (f.type === 'image') return !s ? { v: null } : /^https:\/\/\S{4,500}$/.test(s) ? { v: s } : { error: `**${f.label}** : un lien qui commence par https://.` };
  if (f.type === 'choice') return f.ch.some(([v]) => v === s) ? { v: s } : { error: `**${f.label}** : choix inconnu.` };
  if (f.type === 'roles' || f.type === 'channels') return { v: [...new Set(Array.isArray(s) ? s : [])].filter(x => /^\d{17,20}$/.test(x)).slice(0, f.max || 20) };
  return { v: /^\d{17,20}$/.test(s || '') ? s : null };
}
function set(guild, key, raw) {
  const f = FIELDS[key], { v, error } = f ? parse(f, raw) : { error: 'Ce réglage n’existe pas.' };
  if (error) return error;
  get(guild.id)[key] = v; store.save();
  for (const fn of listeners) { try { Promise.resolve(fn(guild, key)).catch(e => console.error('[réglages]', e.message)); } catch (e) { console.error('[réglages]', e.message); } }
  return null;
}
// La valeur telle qu'on la montre : « Oui », « @Rôle », « 10 min ».
function show(f, v) {
  if (f.type === 'bool') return v ? 'Oui' : 'Non';
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return f.empty || 'Non réglé';
  if (f.type === 'role') return `<@&${v}>`;
  if (f.type === 'roles') return v.map(x => `<@&${x}>`).join(' ');
  if (f.type === 'channel' || f.type === 'category') return `<#${v}>`;
  if (f.type === 'channels') return v.map(x => `<#${x}>`).join(' ');
  if (f.type === 'choice') return f.ch.find(([x]) => x === v)?.[1] || v;
  if (f.type === 'number') return `${kit.nf(v)}${f.unit ? ` ${f.unit}` : ''}`;
  if (f.type === 'image') return `[voir l’image](${v})`;
  return kit.clean(v, 120).replace(/\n/g, ' ');
}
// Le même, pour la ligne grise d'une option de menu (les mentions n'y marchent pas).
function plain(guild, f, v) {
  const name = x => guild.roles.cache.get(x)?.name || guild.channels.cache.get(x)?.name || 'supprimé';
  if (['role', 'channel', 'category'].includes(f.type) && v) return name(v);
  if (['roles', 'channels'].includes(f.type) && v?.length) return v.map(name).join(', ');
  return f.type === 'image' && v ? 'Image réglée' : show(f, v);
}

// ---------- Le panneau /config ----------
function home(guild, by, client) {
  const g = get(guild.id);
  const parts = schema.map(s => {
    const done = s.fields.filter(f => ['role', 'roles', 'channel', 'channels', 'category'].includes(f.type)), miss = done.filter(f => f.need && (!g[f.key] || g[f.key].length === 0));
    const sw = s.fields.find(f => f.key === s.power);
    return `**${s.title}${sw ? ` :** ${g[sw.key] ? 'activé' : 'désactivé'}` : '**'}\n-# ${miss.length && (!sw || g[sw.key]) ? `À régler : ${miss.map(f => f.label.toLowerCase()).join(', ')}` : s.desc}`;
  });
  return kit.fiche({
    title: 'Réglages', sub: `Tout se règle ici pour **${kit.clean(guild.name, 60)}**.`, side: client?.user?.displayAvatarURL?.({ extension: 'png', size: 128 }),
    parts: [parts.join('\n')],
    rows: [kit.menu(`cfg:part:${by}`, 'Choisis ce que tu veux régler', schema.map(s => [s.id, s.title, s.desc]))],
    foot: `Pour tout installer d’un coup : \`${run.usage(run.C.setupall)}\``,
  });
}
function control(guild, by, f) {
  const v = get(guild.id)[f.key], id = `cfg:val:${by}:${f.key}`, ask = `Choisis : ${f.label.toLowerCase()}`;
  if (f.type === 'role') return kit.roles(id, ask, v);
  if (f.type === 'roles') return kit.roles(id, ask, v, { max: Math.min(f.max || 20, 25) });
  if (f.type === 'channel' || f.type === 'category') return kit.channels(id, ask, v, { types: kindOf(f) });
  if (f.type === 'channels') return kit.channels(id, ask, v, { max: Math.min(f.max || 20, 25), types: kindOf(f) });
  if (f.type === 'choice') return kit.menu(id, ask, f.ch, v);
  return null;
}
function part(guild, by, sid, key, said) {
  const s = schema.find(x => x.id === sid) || schema[0], g = get(guild.id), f = FIELDS[key];
  const lines = s.fields.map(x => `**${x.label} :** ${show(x, g[x.key])}`).join('\n');
  return kit.fiche({
    title: s.title, sub: s.desc,
    parts: [lines, f?.hint && control(guild, by, f) ? `-# ${f.hint}` : null, said ? said : null],
    rows: [
      kit.menu(`cfg:edit:${by}:${s.id}`, 'Choisis ce que tu veux changer', s.fields.map(x => [x.key, x.label, kit.cut(plain(guild, x, g[x.key]), 90)]), f?.key),
      f ? control(guild, by, f) : null,
      kit.buttons(kit.btn(`cfg:home:${by}`, 'Retour'), f && kit.btn(`cfg:reset:${by}:${f.key}`, `Remettre « ${kit.cut(f.label, 50)} » par défaut`)),
    ],
  });
}
const ask = (by, f, v) => kit.form(`cfg:form:${by}:${f.key}`, f.label, [{ id: 'v', label: f.type === 'number' && f.unit ? `En ${f.unit}` : f.type === 'image' ? 'Lien de l’image' : 'Nouvelle valeur', hint: f.hint, value: v === null || v === undefined ? '' : String(v), long: f.type === 'long', max: f.type === 'number' ? 9 : f.type === 'image' ? 500 : f.max || (f.type === 'long' ? 1500 : 100) }]);

run.on('cfg', async (i, [act, by, a]) => {
  run.mine(i, by);
  if (!run.allowed(run.C.config, { i, client: i.client, guild: i.guild, member: i.member, user: i.user })) run.refus('Tu n’as plus accès aux réglages du bot.');
  const redraw = p => i.update(p);
  if (act === 'home') return redraw(home(i.guild, by, i.client));
  if (act === 'part') return redraw(part(i.guild, by, i.values[0]));
  if (act === 'edit') {
    const f = FIELDS[i.values[0]];
    if (!f) return redraw(part(i.guild, by, a));
    if (f.type === 'bool') { set(i.guild, f.key, !get(i.guild.id)[f.key]); return redraw(part(i.guild, by, f.section)); }
    if (control(i.guild, by, f)) return redraw(part(i.guild, by, f.section, f.key));
    return i.showModal(ask(by, f, get(i.guild.id)[f.key]));
  }
  const f = FIELDS[a];
  if (!f) run.refus('Ce réglage n’existe plus.');
  let raw;
  if (act === 'reset') raw = copy(f.def ?? (f.type === 'bool' ? false : ['roles', 'channels'].includes(f.type) ? [] : ''));
  else if (act === 'form') raw = i.fields.getTextInputValue('v');
  else raw = ['roles', 'channels'].includes(f.type) ? i.values : i.values[0] || null;
  const error = act === 'reset' && f.type === 'number' && f.def == null ? (get(i.guild.id)[f.key] = null, store.save(), null) : set(i.guild, f.key, raw);
  return redraw(part(i.guild, by, f.section, control(i.guild, by, f) ? f.key : null, error));
});

// ---------- Le site ----------
// Les mêmes réglages, au format des pages du panel (utils/botsettings.js).
const SITE = { role: 'role', roles: 'roles', channel: 'channel', channels: 'channels', category: 'channel', number: 'number', text: 'text', long: 'textarea', choice: 'select', bool: 'bool', image: 'url' };
function siteSections(guild) {
  const g = get(guild.id);
  return schema.map(s => ({
    id: s.id, group: s.group, title: s.title, desc: s.desc,
    fields: s.fields.map(f => ({
      key: f.key, label: f.unit ? `${f.label} (${f.unit})` : f.label, type: SITE[f.type], value: copy(g[f.key]), hint: f.hint,
      ...(f.type === 'number' ? { min: f.min ?? 0, max: f.max ?? 1e9 } : {}),
      ...(f.type === 'choice' ? { options: f.ch.map(([value, label]) => ({ value, label })) } : {}),
      ...(['text', 'long'].includes(f.type) ? { maxLength: f.max || (f.type === 'long' ? 1500 : 100) } : {}),
      ...(['roles', 'channels'].includes(f.type) ? { maxItems: f.max || 20 } : {}),
      ...(f.type === 'category' ? { source: 'category' } : ['voice', 'any'].includes(f.kinds) ? { source: f.kinds } : {}),
    })),
  }));
}
// Renvoie la première phrase d'erreur, ou null. Rien n'est changé si une valeur est refusée.
function siteSave(guild, values) {
  const mine = Object.entries(values).filter(([k]) => FIELDS[k]);
  for (const [k, v] of mine) { const { error } = parse(FIELDS[k], v ?? ''); if (error && !(FIELDS[k].type === 'number' && v == null)) return error.replace(/\*\*/g, ''); }
  for (const [k, v] of mine) set(guild, k, v ?? '');
  return null;
}

module.exports = { get, set, changed, show, home, part, siteSections, siteSave, FIELDS, save: store.save };
