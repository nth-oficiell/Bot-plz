// Salons bloqués : plus personne (sauf le staff) ne peut écrire. Les permissions d'avant sont gardées pour tout remettre.
const { PermissionFlagsBits: P } = require('discord.js');
const db = require('./db');

const active = (guildId) => Boolean(db.guild(guildId).lockdown);

// Cinq salons à la fois : assez vite, sans se faire freiner par Discord. Renvoie le nombre de réussites.
async function each(list, run) {
  const todo = [...list];
  let done = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let x = todo.shift(); x; x = todo.shift()) { try { await run(x); done++; } catch {} }
  }));
  return done;
}

async function on(guild, by) {
  const g = db.guild(guild.id), before = {}, todo = [];
  for (const c of guild.channels.cache.values()) {
    if (!c.isTextBased?.() || c.isThread?.() || !c.permissionOverwrites) continue;
    const o = c.permissionOverwrites.cache.get(guild.id);
    before[c.id] = o?.allow.has(P.SendMessages) ? 'allow' : o?.deny.has(P.SendMessages) ? 'deny' : 'none';
    if (before[c.id] !== 'deny') todo.push(c);
  }
  // Noté avant de commencer : si le bot redémarre au milieu, il sait quand même tout rouvrir.
  g.lockdown = before;
  db.save();
  const done = await each(todo, (c) => c.permissionOverwrites.edit(guild.id, { SendMessages: false }, { reason: `Salons bloqués par ${by}` }));
  if (!done && todo.length) { g.lockdown = null; db.save(); }
  return { done, total: todo.length };
}

async function off(guild, by) {
  const g = db.guild(guild.id), was = g.lockdown || {}, left = {};
  const todo = Object.keys(was).filter((id) => was[id] !== 'deny').map((id) => guild.channels.cache.get(id)).filter(Boolean);
  const done = await each(todo, async (c) => {
    try { await c.permissionOverwrites.edit(guild.id, { SendMessages: was[c.id] === 'allow' ? true : null }, { reason: `Salons rouverts par ${by}` }); } catch (e) { left[c.id] = was[c.id]; throw e; }
  });
  // Les salons pas rouverts restent notés : recommencer une fois la permission rendue suffit.
  g.lockdown = Object.keys(left).length ? left : null;
  db.save();
  return { done, total: todo.length };
}

// Deux clics de suite lançaient le blocage et la réouverture en même temps : des salons restaient fermés.
const busy = new Set();

// Bloque ou rouvre tout, et raconte ce qui s'est passé.
async function run(guild, want, by) {
  if (busy.has(guild.id)) return 'Je suis déjà en train de changer les salons, attends un instant.';
  if (want === active(guild.id)) return want ? 'Les salons sont déjà bloqués.' : 'Les salons ne sont pas bloqués.';
  busy.add(guild.id);
  const { done, total } = await (want ? on : off)(guild, by).finally(() => busy.delete(guild.id));
  const s = done > 1 ? 's' : '', missed = total - done;
  if (!done && total) return `Aucun salon n’a pu être ${want ? 'bloqué' : 'rouvert'} : donne-moi les permissions « Gérer les rôles » et « Gérer les salons », puis recommence.`;
  return `**${done}** salon${s} ${want ? 'bloqué' : 'rouvert'}${s}.${missed ? ` ${missed} pas changé${missed > 1 ? 's' : ''} : il me manque la permission dessus.` : ''}`;
}

module.exports = { active, run };
