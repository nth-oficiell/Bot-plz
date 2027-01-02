// Le classement des agents, en image : à la demande et dans un salon, mis à jour tout seul.
const { AttachmentBuilder } = require('discord.js');
const data = require('./data');
const run = require('./run');
const kit = require('./kit');
const o = require('./outils');
const images = require('./images');

const PERIODES = { semaine: ['7 derniers jours', 7], mois: ['30 derniers jours', 30], toujours: ['depuis le début', 0] };
const PAUSE = 10 * 60000, MAX_AGE = 50 * 60000, MINI = 3;

// { total, agents: [[id, { n, temps }]] } sur la période, temps = somme des secondes avant décision.
function chiffres(gid, periode, now = Date.now()) {
  const jours = (PERIODES[periode] || PERIODES.mois)[1], depuis = jours ? now - jours * 86400000 : 0, out = new Map();
  let total = 0;
  for (const r of data.liste(gid, 'sig')) {
    if (r.state === 'attente' || !r.by || !(r.doneAt >= depuis)) continue;
    const a = out.get(r.by) || { n: 0, temps: 0 };
    a.n++; a.temps += Math.max(0, (r.doneAt - r.at) / 1000); total++;
    out.set(r.by, a);
  }
  return { total, agents: [...out] };
}
const tri = c => ({
  actifs: [...c.agents].sort((a, b) => b[1].n - a[1].n || a[1].temps / a[1].n - b[1].temps / b[1].n).slice(0, 10),
  rapides: c.agents.filter(([, a]) => a.n >= MINI).sort((a, b) => a[1].temps / a[1].n - b[1].temps / b[1].n).slice(0, 10),
});

async function image(guild, periode, now = Date.now()) {
  const c = chiffres(guild.id, periode, now), t = tri(c), vus = new Map();
  for (const [id] of [...t.actifs, ...t.rapides]) {
    const m = await o.membre(guild, id);
    vus.set(id, { name: m?.displayName || 'Ancien membre', avatar: m?.displayAvatarURL?.({ extension: 'png', size: 128, forceStatic: true }) });
  }
  return images.classement({
    periode: (PERIODES[periode] || PERIODES.mois)[0], total: c.total, agents: c.agents.length,
    actifs: t.actifs.map(([id, a]) => ({ ...vus.get(id), val: kit.nf(a.n) })),
    rapides: t.rapides.map(([id, a]) => ({ ...vus.get(id), val: kit.span(a.temps / a.n), detail: kit.plural(a.n, 'signalement') })),
    date: now, serveur: guild.name, pied: o.texte(guild, 't_pied'),
  });
}
const vue = png => ({ ...kit.fiche({ parts: [{ images: ['attachment://classement.png'] }] }), files: [new AttachmentBuilder(png, { name: 'classement.png' })], attachments: [] });

// Met à jour le message du salon : au plus toutes les 10 minutes, et seulement si les chiffres ont changé.
const maj = (guild, now = Date.now()) => o.file(`cls:${guild.id}`, async () => {
  const g = o.reg(guild.id), ch = o.salon(guild, g.cls_salon);
  if (!g.cls_on || !ch) return;
  const d = data.get(guild.id), s = d.cls, periode = g.cls_periode;
  const etat = JSON.stringify([periode, guild.name, g.t_pied, chiffres(guild.id, periode, now).agents.map(([id, a]) => [id, a.n, Math.round(a.temps)]).sort()]);
  if (s.ch === ch.id && s.msg && (s.etat === etat || now - s.at < PAUSE)) return;
  const payload = vue(await image(guild, periode, now));
  const avant = s.msg ? await o.message(guild, s.ch, s.msg) : null;
  if (avant && s.ch === ch.id && now - avant.createdTimestamp < MAX_AGE) await avant.edit(payload);
  else {
    s.msg = (await ch.send({ ...payload, flags: kit.V2 | o.SILENCE })).id;
    s.ch = ch.id;
    await avant?.delete().catch(() => {});
  }
  s.at = now; s.etat = etat; data.save();
});

run.def('agents', {
  cat: 'Signalements', desc: 'Voir le classement des agents', level: 'equipe', defer: true,
  opts: [{ n: 'periode', t: 'choice', d: 'Sur quelle période', ch: [['semaine', '7 jours'], ['mois', '30 jours'], ['toujours', 'Toujours']] }],
  async run(ctx) { return ctx.say(vue(await image(ctx.guild, ctx.args.periode || o.reg(ctx.guild.id).cls_periode))); },
});

module.exports = { chiffres, maj, image, PERIODES };
