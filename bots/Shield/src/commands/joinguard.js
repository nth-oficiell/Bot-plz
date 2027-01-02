const jg = require('../utils/joinguard');
const { box, text, payload, errorPayload, e, sep, footer, okPayload } = require('../utils/ui');
const botconfig = require('../utils/botconfig');

function view(guildId) {
  const c = jg.config(guildId);
  const p = botconfig.prefix();
  return payload(footer(text(sep(text(box(), `## ${e('protection')}Anti-raid des arrivées`)), [
    `**État :** ${c.enabled ? 'Activé' : 'Désactivé'}`,
    `**Âge minimum du compte :** ${c.minAgeDays ? `${c.minAgeDays} jour(s)` : 'aucun'}`,
    `**Vague d’arrivées :** ${c.vague ? `${c.massCount} membres en ${c.massSeconds} s` : 'pas surveillée'}`,
    `**Sanction :** ${c.action === 'ban' ? 'Ban' : 'Kick'} · protection active ${c.raidMinutes} min après une vague`,
    '',
    `-# \`${p}joinguard on\` · \`${p}joinguard age 7\` · \`${p}joinguard vague 10 10\` · \`${p}joinguard sanction ban\` · \`${p}joinguard duree 5\``,
  ].join('\n'))));
}

module.exports = {
  name: 'joinguard',
  description: 'Anti-raid des arrivées : comptes trop récents et vagues de membres',
  access: 'owner',
  args: [
    { name: 'option', type: 'string', description: 'Réglage à changer (vide = voir)', choices: [
      { name: 'Activer', value: 'on' }, { name: 'Désactiver', value: 'off' },
      { name: 'Âge minimum (jours)', value: 'age' }, { name: 'Vague (membres secondes)', value: 'vague' },
      { name: 'Sanction (kick ou ban)', value: 'sanction' }, { name: 'Durée de protection (minutes)', value: 'duree' },
    ] },
    { name: 'valeur', type: 'string', description: 'Nouvelle valeur', rest: true },
  ],
  async run(ctx) {
    const gid = ctx.guild.id;
    const opt = (ctx.args.option || '').toLowerCase();
    const val = String(ctx.args.valeur || '').trim().split(/\s+/).filter(Boolean);
    const L = jg.LIMITS;
    const num = (v, [lo, hi]) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
    if (!opt) return ctx.reply(view(gid));
    if (opt === 'on' || opt === 'off') { jg.setConfig(gid, { enabled: opt === 'on', ...(opt === 'on' ? { vague: true } : {}) }); return ctx.reply(view(gid)); }
    if (opt === 'age') {
      const n = num(val[0], L.minAgeDays);
      if (n === null) return ctx.reply(errorPayload(`Donne un nombre de jours entre ${L.minAgeDays[0]} et ${L.minAgeDays[1]} (0 = pas de limite).`));
      jg.setAge(gid, n); return ctx.reply(view(gid));
    }
    if (opt === 'vague') {
      const c = num(val[0], L.massCount), s = num(val[1], L.massSeconds);
      if (c === null || s === null) return ctx.reply(errorPayload(`Exemple : \`vague 10 10\` = 10 membres en 10 secondes (membres ${L.massCount[0]}-${L.massCount[1]}, secondes ${L.massSeconds[0]}-${L.massSeconds[1]}).`));
      jg.setConfig(gid, { massCount: c, massSeconds: s, vague: true }); return ctx.reply(view(gid));
    }
    if (opt === 'sanction') {
      if (!jg.ACTIONS.includes(val[0])) return ctx.reply(errorPayload('Sanction : `kick` ou `ban`.'));
      jg.setConfig(gid, { action: val[0] }); return ctx.reply(view(gid));
    }
    if (opt === 'duree') {
      const n = num(val[0], L.raidMinutes);
      if (n === null) return ctx.reply(errorPayload(`Donne un nombre de minutes entre ${L.raidMinutes[0]} et ${L.raidMinutes[1]}.`));
      jg.setConfig(gid, { raidMinutes: n }); return ctx.reply(view(gid));
    }
    return ctx.reply(errorPayload('Option inconnue : on, off, age, vague, sanction ou duree.'));
  },
};
