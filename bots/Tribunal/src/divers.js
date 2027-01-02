// dossier, tribunal (l'état), panneau et debloquer.
const { PermissionFlagsBits: P } = require('discord.js');
const data = require('./data');
const run = require('./run');
const kit = require('./kit');
const o = require('./outils');
const signalement = require('./signalement');
const demandes = require('./demandes');
const classement = require('./classement');

const compte = (l, noms) => noms.map(([k, nom]) => [l.filter(x => x.state === k).length, nom]).filter(([n]) => n).map(([n, nom]) => `${n} ${nom}`).join(', ');
const detail = (l, noms) => (l.length ? `${l.length} (${compte(l, noms)})` : 'aucun');
const ETATS_SIG = [['attente', 'en attente'], ['traite', 'traités'], ['refuse', 'refusés'], ['troll', 'trolls'], ['sanction', 'sanctionnés']];
const ETATS_DEM = [['attente', 'en attente'], ['accepte', 'acceptées'], ['refuse', 'refusées']];
const ETATS_FIC = [['attente', 'à juger'], ['valide', 'validées'], ['refuse', 'non validées'], ['expire', 'expirées'], ['debanni', 'débannies à la main']];

async function dossier(ctx, id) {
  const gid = ctx.guild.id, d = data.get(gid), m = await o.membre(ctx.guild, id), tri = k => data.liste(gid, k);
  const contre = tri('sig').filter(x => x.target === id), faits = tri('sig').filter(x => x.reporter === id);
  const fiches = tri('fic').filter(x => x.user === id || x.group?.some(g => g.id === id)), dem = tri('dem').filter(x => x.user === id);
  const miennes = tri('fic').filter(x => x.by === id), bloque = d.trolls[id]?.until > Date.now();
  const derniers = fiches.slice(-5).map(x => `n° ${x.n}${x.msg ? ` [voir](${o.lien(ctx.guild, x.ch, x.msg)})` : ''}`).join(', ');
  const lui = [
    `**Signalements reçus :** ${detail(contre, ETATS_SIG)}`,
    `**Signalements faits :** ${detail(faits, ETATS_SIG)}`,
    bloque ? `**Bloqué pour trolls :** jusqu’au ${kit.stamp(d.trolls[id].until)}` : null,
    `**Fiches de ban :** ${detail(fiches, ETATS_FIC)}${derniers ? `\n-# ${derniers}` : ''}`,
    `**Demandes de ban contre :** ${detail(dem, ETATS_DEM)}`,
  ].filter(Boolean).join('\n');
  const c = classement.chiffres(gid, 'toujours').agents.find(([x]) => x === id)?.[1], warns = d.warns[id] || [];
  const equipe = m && o.rang(ctx.client, ctx.guild, m) >= 1;
  const agent = equipe || c || miennes.length || warns.length ? [
    '**Côté équipe**',
    `**Signalements traités :** ${c ? `${c.n}, en ${kit.span(c.temps / c.n)} en moyenne` : 'aucun'}`,
    `**Fiches à son nom :** ${detail(miennes, ETATS_FIC)}`,
    `**Demandes de ban faites :** ${detail(tri('dem').filter(x => x.by === id), ETATS_DEM)}`,
    `**Avertissements :** ${warns.length || 'aucun'}`,
  ].join('\n') : null;
  return kit.fiche({ title: 'Dossier', sub: `<@${id}> · \`${id}\``, side: m?.displayAvatarURL?.({ extension: 'png', size: 128 }), parts: [lui, agent] });
}
run.def('dossier', {
  cat: 'Tribunal', desc: 'Voir le dossier d’un membre ou d’un agent', level: 'equipe', hidden: true, defer: true,
  opts: [{ n: 'membre', t: 'user', d: 'La personne (ou son identifiant)', req: true }],
  run: async ctx => ctx.say(await dossier(ctx, ctx.args.membre)),
});

// ---------- L'état des quatre parties ----------
const VOIR = [['ViewChannel', 'Voir le salon'], ['SendMessages', 'Envoyer des messages'], ['AttachFiles', 'Joindre des fichiers']];
function manque(guild, salonId, perms, salons = true) {
  const out = [], moi = guild.members.me, ch = o.salon(guild, salonId);
  if (salons && !salonId) out.push('choisir le salon');
  else if (salons && !ch) out.push('le salon n’existe plus');
  else if (ch) {
    const la = ch.permissionsFor?.(moi), non = VOIR.filter(([k]) => !la?.has(P[k])).map(([, n]) => n);
    if (non.length) out.push(`dans <#${ch.id}> : ${non.join(', ')}`);
  }
  const non = perms.filter(([k]) => !moi?.permissions.has(P[k])).map(([, n]) => n);
  if (non.length) out.push(`permissions : ${non.join(', ')}`);
  return out;
}
function tribunal(guild) {
  const g = o.reg(guild.id);
  const partie = (nom, on, non) => `**${nom} :** ${!on ? 'désactivé' : non.length ? 'à compléter' : 'prêt'}${on && non.length ? `\n-# ${non.join(' · ')}` : ''}`;
  const sig = manque(guild, g.sig_salon, [['BanMembers', 'Bannir'], ['KickMembers', 'Expulser'], ['ModerateMembers', 'Exclure temporairement'], ['MoveMembers', 'Déplacer des membres'], ['MuteMembers', 'Rendre muet']]);
  if (!g.sig_ping.length) sig.push('aucun rôle à mentionner');
  const fic = manque(guild, g.fic_salon, [['ViewAuditLog', 'Voir les logs du serveur'], ['BanMembers', 'Bannir']]);
  if (!g.fic_salon) fic.push('en attendant, la fiche arrive là où la commande de ban est tapée');
  if (!g.fic_juges.length) fic.push('aucun rôle de juge (les gérants jugent)');
  return kit.fiche({
    title: kit.clean(o.texte(guild, 't_tribunal'), 100), sub: g.equipe.length ? `Équipe : ${g.equipe.map(x => `<@&${x}>`).join(' ')}` : 'Aucun rôle d’équipe : seuls les gérants traitent.',
    parts: [[
      partie('Signalement vocal', g.sig_on, sig),
      partie('Classement des agents', g.cls_on, manque(guild, g.cls_salon, [])),
      partie('Demandes de bannissement', g.dem_on, manque(guild, g.dem_salon, [['BanMembers', 'Bannir']])),
      partie('Fiches de preuves', g.fic_on, fic),
    ].join('\n')],
    foot: (g.sig_on && sig.length) || [g.cls_on && g.cls_salon, g.dem_on && g.dem_salon, g.fic_on && g.fic_salon].some(x => x === null) ? `Pour installer ce qui manque : \`${run.usage(run.C.setupall)}\`` : null,
  });
}
run.def('tribunal', { cat: 'Tribunal', desc: 'Voir ce qui est prêt et ce qui manque', level: 'gerant', hidden: true, run: ctx => ctx.say(tribunal(ctx.guild)) });

run.def('panneau', {
  cat: 'Tribunal', desc: 'Poster un panneau avec son bouton', level: 'gerant', hidden: true,
  opts: [{ n: 'panneau', t: 'choice', d: 'Quel panneau', req: true, ch: [['signalement', 'Signalement'], ['ban', 'Demande de ban']] }],
  async run(ctx) {
    const p = ctx.args.panneau === 'ban' ? demandes.panneau(ctx.guild) : signalement.panneau(ctx.guild);
    try { await ctx.channel.send(p); } catch { run.refus('Je ne peux pas écrire dans ce salon.'); }
    return ctx.say(kit.note('Le panneau est posté.'));
  },
});

run.def('debloquer', {
  cat: 'Signalements', desc: 'Rendre le droit de signaler à un membre', level: 'gerant', hidden: true,
  opts: [{ n: 'membre', t: 'user', d: 'Le membre bloqué pour trolls', req: true }],
  run(ctx) {
    const d = data.get(ctx.guild.id), t = d.trolls[ctx.args.membre];
    if (!(t?.until > Date.now())) run.refus('Ce membre n’est pas bloqué.');
    delete d.trolls[ctx.args.membre]; data.save();
    return ctx.say(kit.note(`<@${ctx.args.membre}> peut de nouveau signaler.`));
  },
});

module.exports = { dossier, tribunal };
