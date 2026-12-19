const db = require('../utils/db');
const { rank, isSystem } = require('../utils/perms');
const { box, text, sep, payload, errorPayload, e } = require('../utils/ui');

const ts = (t) => `<t:${Math.floor(t / 1000)}:F>`;

const blacklist = {
  name: 'blacklist',
  description: 'Blacklister un membre, il est banni',
  access: 'blacklist',
  args: [
    { name: 'membre', type: 'user', required: true, description: 'Membre à blacklister' },
    { name: 'raison', type: 'string', rest: true, description: 'Raison' },
  ],
  async run(ctx) {
    const target = ctx.args.membre;
    if (target.id === ctx.user.id || target.id === ctx.client.user.id) return ctx.reply(errorPayload('Cible invalide.'));
    const tm = await ctx.guild.members.fetch(target.id).catch(() => null);
    if (tm && rank(tm) >= ctx.rank && ctx.rank < 3) return ctx.reply(errorPayload('Tu ne peux pas blacklister un membre de rang égal ou supérieur.'));
    const g = db.guild(ctx.guild.id);
    const reason = ctx.args.raison || 'Aucune raison';
    g.blacklist[target.id] = { by: ctx.user.id, reason, at: Date.now() };
    db.save();
    const err = await ctx.guild.members.ban(target.id, { reason: `Blacklist par ${ctx.user.tag} : ${reason}`, deleteMessageSeconds: 0 }).then(() => null, (x) => x.message);
    const c = box(0xed4245);
    text(c, `### ${e('blacklist')}Blacklist\n**Membre :** <@${target.id}> (${target.id})\n**Raison :** ${reason}\n**Par :** <@${ctx.user.id}>${err ? `\n**Ban :** échec (${err}), il sera banni s'il rejoint` : ''}`);
    return ctx.reply(payload(c));
  },
};

const unbl = {
  name: 'unbl', slash: false,
  description: 'Retirer une blacklist que vous avez posée',
  access: 'blacklist',
  args: [{ name: 'membre', type: 'user', required: true, description: 'Membre' }],
  async run(ctx) {
    const g = db.guild(ctx.guild.id);
    const entry = g.blacklist[ctx.args.membre.id];
    if (!entry) return ctx.reply(errorPayload("Ce membre n'est pas blacklisté."));
    if (entry.by !== ctx.user.id && !isSystem(ctx.user.id)) return ctx.reply(errorPayload("Tu ne peux retirer que les blacklists que tu as posées."));
    delete g.blacklist[ctx.args.membre.id];
    db.save();
    await ctx.guild.bans.remove(ctx.args.membre.id, 'Retrait de blacklist').catch(() => {});
    return ctx.reply(payload(text(box(0x57f287), `${e('ok')}<@${ctx.args.membre.id}> n'est plus blacklisté et a été débanni.`)));
  },
};

const blinfo = {
  name: 'blinfo', slash: false,
  description: "Détail d'une blacklist",
  access: 'blacklist',
  args: [{ name: 'membre', type: 'user', required: true, description: 'Membre' }],
  async run(ctx) {
    const entry = db.guild(ctx.guild.id).blacklist[ctx.args.membre.id];
    if (!entry) return ctx.reply(errorPayload("Ce membre n'est pas blacklisté."));
    return ctx.reply(payload(text(box(0xed4245), `### ${e('blacklist')}Blacklist · <@${ctx.args.membre.id}>\n**ID :** ${ctx.args.membre.id}\n**Raison :** ${entry.reason}\n**Posée par :** <@${entry.by}>\n**Date :** ${ts(entry.at)}`)));
  },
};

const bllist = {
  name: 'bllist', slash: false,
  description: 'Toutes les blacklists du serveur',
  access: 'blacklist',
  args: [],
  async run(ctx) {
    const rows = Object.entries(db.guild(ctx.guild.id).blacklist);
    const c = box(0xed4245);
    text(c, `### ${e('blacklist')}Blacklists du serveur · ${rows.length}`);
    sep(c);
    const lines = rows.slice(0, 30).map(([id, b]) => `<@${id}> (${id}) · ${b.reason.slice(0, 60)}`);
    text(c, lines.length ? lines.join('\n') + (rows.length > 30 ? `\n-# … et ${rows.length - 30} autres` : '') : 'Aucune blacklist.');
    return ctx.reply(payload(c));
  },
};

module.exports = [blacklist, unbl, blinfo, bllist];
