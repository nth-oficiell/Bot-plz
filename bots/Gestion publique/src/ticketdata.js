const { PermissionFlagsBits, ButtonStyle, ChannelType } = require('discord.js');
const store = require('./store');
const owners = require('./owners');
const buyers = require('./buyers');

const KEY = 'tickets';

const SETTINGS = {
  autoclaim: false, closeOnLeave: false, claimButton: true, closeButton: true, transcriptDm: false,
  rating: false, allowLinks: true, allowSpam: true, autoDelete: false, placeholder: 'Fais un choix', defaultCategory: null,
  maxOpen: 1,
};
const PANEL = {
  channelId: null, mode: 'auto', messageId: null, type: 'select', claimMode: 'off',
  requiredRoles: [], forbiddenRoles: [], container: [], sent: null,
};
// Limites de la version publique
const LIMITS = { options: 3, motifs: 3 };
const newOption = () => ({
  id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
  category: null, emoji: '🎫', text: 'Ouvrir un ticket', description: '', color: 'grey', logChannel: null,
  mentionRoles: [], name: '⏰ · (memberName)',
  openMessage: 'Merci d’avoir contacté l’équipe.\nExplique ton problème, puis attends une réponse.',
  accessRoles: [], motifs: [],
});

const COLORS = {
  grey: { label: 'Gris', style: ButtonStyle.Secondary },
  blue: { label: 'Bleu', style: ButtonStyle.Primary },
  green: { label: 'Vert', style: ButtonStyle.Success },
  red: { label: 'Rouge', style: ButtonStyle.Danger },
};

function get(guildId) {
  const d = store.get(guildId, KEY, { settings: {}, panel: {}, options: [], tickets: {}, stars: {}, count: 0 });
  for (const [k, v] of Object.entries(SETTINGS)) if (d.settings[k] === undefined) d.settings[k] = structuredClone(v);
  for (const [k, v] of Object.entries(PANEL)) if (d.panel[k] === undefined) d.panel[k] = structuredClone(v);
  // Fonctions réservées à la version payante : toujours désactivées
  Object.assign(d.settings, { autoclaim: false, transcriptDm: false, rating: false });
  Object.assign(d.panel, { mode: 'auto', messageId: null, claimMode: 'off', container: [] });
  return d;
}
const peek = (guildId) => store.peek(guildId, KEY);
const save = () => store.save();

const ADMIN = (m) =>
  owners.isOwner(m?.id) || buyers.isBuyer(m?.id) || m.permissions.has(PermissionFlagsBits.Administrator) || m.permissions.has(PermissionFlagsBits.ManageChannels);
function isStaff(member, option) {
  if (ADMIN(member)) return true;
  return !!option && (option.accessRoles || []).some((r) => member.roles.cache.has(r));
}

const isCustomEmoji = (e) => /^<a?:\w{2,32}:\d{17,20}>$/.test(e);
// Liste officielle des emojis (Node 20+), sinon ancien contrôle
let RGI = null;
try { RGI = new RegExp('^\\p{RGI_Emoji}$', 'v'); } catch { RGI = /^\p{Extended_Pictographic}(\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*$/u; }
const validEmoji = (e) => isCustomEmoji(e) || RGI.test(e);
// Renvoie l'emoji accepté par Discord (ajoute le sélecteur manquant, ex : ❤ -> ❤️) ou null
const fixEmoji = (e) => [e, `${e}\uFE0F`].find(validEmoji) || null;

const channelName = (tpl, member, n = 1) =>
  tpl.replace(/\((num[ée]ro|number)\)/gi, String(n).padStart(4, '0')).replace(/\(memberName\)/gi, member.user.username).replace(/\(memberId\)/gi, member.id).replace(/\(memberTag\)/gi, member.user.tag).slice(0, 100);

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function collectText(components, out = []) {
  for (const c of components || []) {
    if (c.type === 10 && c.content) out.push(c.content);
    if (c.components) collectText(c.components, out);
    if (c.accessory) collectText([c.accessory], out);
  }
  return out;
}

// Un emoji perso s'affiche en image au lieu de son code.
const withEmojis = (html) => html.replace(/&lt;(a?):(\w{2,32}):(\d{17,20})&gt;/g, (m, a, name, id) => `<img class="e" src="https://cdn.discordapp.com/emojis/${id}.${a ? 'gif' : 'png'}?size=48" alt=":${name}:">`);

// Genere le transcript HTML d'un salon de ticket (jusqu'a 2000 messages)
async function buildTranscript(channel) {
  const all = [];
  let before;
  for (let i = 0; i < 20; i++) {
    const batch = await channel.messages.fetch({ limit: 100, before }).catch(() => null);
    if (!batch || !batch.size) break;
    all.push(...batch.values());
    before = batch.last().id;
    if (batch.size < 100) break;
  }
  all.reverse();
  const rows = all.map((m) => {
    const texts = [];
    if (m.cleanContent) texts.push(m.cleanContent);
    for (const e of m.embeds) texts.push([e.title, e.description, ...(e.fields || []).map((f) => `${f.name} : ${f.value}`)].filter(Boolean).join('\n'));
    texts.push(...collectText(m.components.map((c) => c.toJSON())));
    const atts = [...m.attachments.values()].map((a) => `<a href="${escapeHtml(a.url)}">${escapeHtml(a.name)}</a>`).join('<br>');
    const time = m.createdAt.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' });
    return `<div class="m"><img src="${escapeHtml(m.author.displayAvatarURL({ size: 64, extension: 'png' }))}" width="40" height="40"><div><b>${escapeHtml(m.author.username)}</b>${m.author.bot ? ' <span class="b">APP</span>' : ''} <span class="t">${escapeHtml(time)}</span><div class="c">${withEmojis(escapeHtml(texts.join('\n\n'))).replace(/\n/g, '<br>')}</div>${atts ? `<div class="c">${atts}</div>` : ''}</div></div>`;
  });
  const html = `<html><head><meta charSet="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>${escapeHtml(channel.name)}</title><style>body{background:#1e1f22;color:#dbdee1;font-family:sans-serif;margin:0;padding:16px}h2{margin:0 0 16px}.m{display:flex;gap:12px;margin:10px 0}.m img{border-radius:50%}.m .e{width:1.35em;height:1.35em;border-radius:0;vertical-align:-.3em}.t{color:#949ba4;font-size:12px}.b{background:#5865f2;color:#fff;border-radius:3px;font-size:10px;padding:1px 4px}.c{margin-top:2px;white-space:normal;word-break:break-word}a{color:#00a8fc}</style></head><body><h2>${escapeHtml(channel.name)}</h2>${rows.join('') || '<i>Aucun message</i>'}</body></html>`;
  return { buffer: Buffer.from(html, 'utf8'), name: `transcript-${channel.id}.html`, count: all.length };
}

module.exports = {
  KEY, SETTINGS, LIMITS, newOption, COLORS, get, peek, save, isStaff, ADMIN, validEmoji, fixEmoji, channelName, buildTranscript, ChannelType,
};
