// Tickets du support vus depuis le panel : liste, lecture, réponse et fermeture.
const { data, save } = require('./db');
const T = require('./ticket');
const { ContainerBuilder, MessageFlags } = require('discord.js');
const { text: td } = require('./ui');

const chOf = (client, id) => client?.channels?.cache?.get(String(id)) || null;
const nameOf = (client, id) => { const u = client?.users?.cache?.get(id); return u ? (u.globalName || u.username) : id; };

function list(client) {
  return Object.entries(data.tickets || {})
    .filter(([cid]) => chOf(client, cid))
    .map(([cid, t]) => ({ channelId: cid, id: t.id, type: T.TYPES[t.type]?.label || t.type, user: nameOf(client, t.userId), userId: t.userId,
      title: t.fields?.title || '', createdAt: t.createdAt, claimedBy: t.claimedBy ? nameOf(client, t.claimedBy) : null }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

function textOf(m) {
  const parts = [m.content || ''];
  for (const c of m.components || []) for (const x of [c, ...(c.components || [])]) if (x.content) parts.push(x.content);
  for (const e of m.embeds || []) parts.push([e.title, e.description].filter(Boolean).join('\n'));
  for (const a of m.attachments?.values?.() || []) parts.push(`[fichier] ${a.name}`);
  // Les emojis perso ne s'affichent pas sur le site : on garde leur nom, sauf ceux ajoutés devant les titres.
  return parts.filter(Boolean).join('\n').replace(/<a?:glow_\w+:\d+> ?/g, '').replace(/<a?:(\w+):\d+>/g, ':$1:').slice(0, 1800);
}

async function messages(client, cid) {
  const ch = chOf(client, cid);
  if (!ch || !data.tickets?.[cid]) return { ok: false, error: 'Ce ticket n’existe plus.' };
  const got = await ch.messages.fetch({ limit: 40 }).catch(() => null);
  if (!got) return { ok: false, error: 'Le bot ne peut pas lire ce salon.' };
  const items = [...got.values()].reverse().map(m => ({ author: m.member?.displayName || m.author.globalName || m.author.username, bot: m.author.bot, at: m.createdTimestamp, text: textOf(m) }));
  return { ok: true, ticket: list(client).find(t => t.channelId === cid), messages: items };
}

async function reply(client, cid, text, actor) {
  const ch = chOf(client, cid);
  const body = String(text || '').trim();
  if (!ch || !data.tickets?.[cid]) return { ok: false, error: 'Ce ticket n’existe plus.' };
  if (!body) return { ok: false, error: 'Écris un message.' };
  if (body.length > 1800) return { ok: false, error: 'Message trop long (1 800 caractères au plus).' };
  const sent = await ch.send({ components: [new ContainerBuilder().addTextDisplayComponents(td(`**${actor.name}** (depuis le panel) :\n${body}`))], flags: MessageFlags.IsComponentsV2, allowedMentions: { users: [data.tickets[cid].userId] } }).catch(e => ({ err: e }));
  if (sent?.err) return { ok: false, error: 'Le bot n’a pas pu écrire dans ce salon.' };
  return { ok: true, message: 'Réponse envoyée.' };
}

async function close(client, cid, actor) {
  const ch = chOf(client, cid);
  const t = data.tickets?.[cid];
  if (!ch || !t) return { ok: false, error: 'Ce ticket n’existe plus.' };
  await T.logClosed(client, t, { id: actor.id });
  const ok = await ch.delete(`Fermé depuis le panel par ${actor.name}`).then(() => true).catch(() => false);
  if (!ok) return { ok: false, error: 'Le bot n’a pas pu supprimer le salon (permission Gérer les salons).' };
  delete data.tickets[cid]; save();
  return { ok: true, message: `Ticket ${t.id} fermé.` };
}

module.exports = { list, messages, reply, close, _t: { textOf } };
