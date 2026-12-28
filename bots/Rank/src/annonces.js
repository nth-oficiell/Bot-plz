// Ce que le bot raconte après un changement : salon de logs, annonce, message privé, et la liste du staff tenue à jour.
const store = require('./store');
const ui = require('./ui');

const DEFAULT = 'Félicitations {membre}, tu passes **{rang}** ({categorie}).';
const quiet = p => Promise.resolve(p).catch(() => {});
const channel = (guild, id) => { const ch = id && guild.channels.cache.get(id); return ch?.send ? ch : null; };

function changed(guild, target, c, { from, to, up, until, by, reason, more = { add: [], out: [] } }) {
  const g = store.get(guild.id), name = id => guild.roles.cache.get(id)?.name || 'Rôle supprimé';
  const log = channel(guild, g.log), roles = ids => ui.short(ids.map(id => `<@&${id}>`).join(', '), 900);
  if (log) {
    quiet(log.send(ui.screen({
      title: !to ? 'Rang enlevé' : !from ? 'Rang donné' : up ? 'Montée de rang' : from === to ? 'Durée du rang changée' : 'Descente de rang',
      blocks: [[`**Membre :** <@${target.id}> (\`${target.id}\`)`, `**Catégorie :** ${c.name}`, `**Avant :** ${from ? `<@&${from}>` : 'aucun rang'}`, `**Maintenant :** ${to ? `<@&${to}>` : 'aucun rang'}`,
        more.add.length ? `**Rôles ajoutés en plus :** ${roles(more.add)}` : null, more.out.length ? `**Rôles enlevés en plus :** ${roles(more.out)}` : null,
        `**Par :** ${by ? `<@${by}>` : 'le bot'}`, until ? `**Jusqu’au :** ${ui.when(until, 'f')}` : null, reason ? `**Raison :** ${reason}` : null].filter(Boolean).join('\n')],
    })));
  }
  const ann = up && by && channel(guild, g.ann);
  if (ann) {
    const vars = { membre: `<@${target.id}>`, rang: name(to), categorie: c.name, serveur: guild.name };
    const text = (g.annText || DEFAULT).replace(/\{(membre|rang|categorie|serveur)\}/g, (_, k) => vars[k]);
    quiet(ann.send({ ...ui.note(text), allowedMentions: { parse: [], users: [target.id] } }));
  }
  if (g.dm && !target.user.bot && from !== to) {
    const text = to ? `Tu es maintenant **${name(to)}** (${c.name}) sur **${guild.name}**${until ? `, jusqu’au ${ui.when(until, 'f')}` : ''}.` : `Tu n’es plus **${name(from)}** (${c.name}) sur **${guild.name}**.`;
    quiet(target.send(ui.note(`${text}${reason ? `\n**Raison :** ${reason}` : ''}`)));
  }
  refresh(guild);
}

// ---------- La liste du staff, dans un salon ----------
// Du plus haut rang au plus bas, chaque membre à son rang le plus haut seulement.
function ladder(guild, c, max = 3000) {
  const members = [...guild.members.cache.values()], { level } = require('./ranks');
  return ui.lines([...c.roles].reverse().map(id => {
    const at = c.roles.indexOf(id), list = members.filter(m => level(m, c) === at);
    const shown = list.slice(0, 30).map(m => `<@${m.id}>`).join(', ');
    return `<@&${id}> (${list.length})${list.length ? `\n${shown}${list.length > 30 ? ` et ${list.length - 30} autres` : ''}` : ''}`;
  }), max);
}
function board(guild) {
  const cats = store.get(guild.id).cats.filter(c => c.roles.length);
  return ui.screen({
    title: `Les rangs de ${guild.name}`,
    blocks: cats.length ? cats.map(c => `### ${c.name}${c.desc ? `\n-# ${c.desc}` : ''}\n${ladder(guild, c, Math.floor(3300 / cats.length))}`) : ['Aucun rang pour l’instant.'],
    foot: 'Mise à jour automatique',
  });
}
async function post(guild, ch) {
  await guild.members.fetch().catch(() => {});
  const g = store.get(guild.id), old = g.board, msg = await ch.send(board(guild));
  g.board = { ch: ch.id, msg: msg.id };
  store.save();
  if (old) quiet(guild.channels.cache.get(old.ch)?.messages?.delete(old.msg));
}
function removeBoard(guild) {
  const g = store.get(guild.id), old = g.board;
  g.board = null;
  store.save();
  if (old) quiet(guild.channels.cache.get(old.ch)?.messages?.delete(old.msg));
}
// Une seule mise à jour pour plusieurs changements rapprochés.
const waiting = new Map();
function refresh(guild) {
  if (!store.get(guild.id).board || waiting.has(guild.id)) return;
  const t = setTimeout(() => { waiting.delete(guild.id); update(guild).catch(e => console.warn('[rank] liste', e.message)); }, 4000);
  t.unref?.();
  waiting.set(guild.id, t);
}
async function update(guild) {
  const g = store.get(guild.id), at = g.board;
  if (!at) return;
  const ch = guild.channels.cache.get(at.ch);
  try { if (ch) return await ch.messages.edit(at.msg, board(guild)); } catch (e) { if (e.code !== 10008 && e.code !== 10003) throw e; }
  if (g.board === at) { g.board = null; store.save(); } // salon ou message supprimé
}

module.exports = { DEFAULT, changed, ladder, board, post, removeBoard, refresh, update };
