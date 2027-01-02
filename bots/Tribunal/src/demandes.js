// Les demandes de bannissement : un membre de l'équipe demande, quelqu'un d'autre accepte ou refuse.
const data = require('./data');
const run = require('./run');
const kit = require('./kit');
const o = require('./outils');
const pieces = require('./pieces');

const TITRE = { attente: 'Bannissement demandé', accepte: 'Bannissement accepté', refuse: 'Bannissement refusé' };

function actives(guild) {
  const g = o.reg(guild.id);
  if (!g.dem_on) run.refus('Les demandes de bannissement sont désactivées sur ce serveur.');
  return g;
}

function rendu(guild, x, presents, premier = false) {
  const g = o.reg(guild.id), roles = g.dem_ping || [], ouvert = x.state === 'attente';
  const raison = kit.clean(x.reason, 1000), why = x.why && kit.clean(x.why, 500);
  const fin = x.state === 'accepte' ? `**Accepté par :** <@${x.judge}> ${kit.stamp(x.doneAt, 'R')}`
    : x.state === 'refuse' ? `**Refusé par :** <@${x.judge}> ${kit.stamp(x.doneAt, 'R')}${why ? `\n**Motif :** ${why}` : ''}` : null;
  const preuves = presents ? pieces.galerie(x.proofs, presents) : x.proofs.map(p => `attachment://${p.name}`);
  return o.brut(kit.fiche({
    above: roles.length ? roles.map(r => `<@&${r}>`).join(' ') : null,
    title: TITRE[x.state], sub: kit.clean(o.texte(guild, 't_tribunal', x.tag), 80),
    parts: [
      `**Utilisateur concerné :** <@${x.user}>${x.tag ? ` · \`${x.tag}\`` : ''} · \`${x.user}\`\n**Demandeur :** <@${x.by}>\n-# ${kit.stamp(x.at)} · demande n° ${x.n}`,
      `**Raison :**\n${raison}`,
      preuves.length ? { text: '**Preuves :**', images: preuves } : '**Preuves :** *aucune*',
      fin,
    ],
    rows: ouvert ? [kit.buttons(kit.btn(`dem:ok:${x.n}`, 'Accepter'), kit.btn(`dem:no:${x.n}`, 'Refuser'))] : [],
    ping: premier ? { roles } : undefined,
  }), raison, why);
}

async function demander(client, guild, auteur, userId, raison, preuve) {
  const g = actives(guild);
  if (userId === auteur.id) run.refus('Tu ne peux pas demander ton propre bannissement.');
  if (userId === guild.ownerId || userId === client.user.id) run.refus('Cette personne ne peut pas être bannie.');
  raison = String(raison || '').trim().slice(0, 1000);
  if (!raison) run.refus('Il faut une raison.');
  if (data.liste(guild.id, 'dem').some(x => x.user === userId && x.state === 'attente')) run.refus('Une demande est déjà en attente pour cette personne.');
  if (await guild.bans.fetch({ user: userId, force: true }).catch(() => null)) run.refus('Cette personne est déjà bannie.');
  const proofs = pieces.verifie(preuve ? [preuve] : []);
  const u = await client.users.fetch(userId).catch(() => null);
  if (!u) run.refus('Je ne trouve personne avec cet identifiant.');
  const x = data.ajoute(guild.id, 'dem', { state: 'attente', at: Date.now(), user: userId, tag: u.username, by: auteur.id, reason: raison, proofs: proofs.map(p => ({ name: p.name })), ch: g.dem_salon });
  try {
    const sent = await o.envoyer(guild, g.dem_salon, pieces.joints(rendu(guild, x, null, true), proofs), 'des demandes de ban');
    x.msg = sent.id; data.save();
  } catch (e) { delete data.get(guild.id).dem[x.n]; data.save(); throw e; }
  return x;
}

// Qui décide : gérant, juge, quelqu'un qui peut bannir (ou l'équipe, si elle peut sanctionner avec le bot).
function decideur(i, n) {
  const x = data.trouve(i.guild.id, 'dem', n);
  if (!x) run.refus('Cette demande n’existe plus.');
  if (x.state !== 'attente') run.refus('Cette demande a déjà été tranchée.');
  const peut = o.juge(i.client, i.guild, i.member) || i.member.permissions?.has?.('BanMembers') || (o.reg(i.guild.id).equipe_sanctionne && o.a(i.member, o.reg(i.guild.id).equipe));
  if (!peut) run.refus('Tu n’as pas la permission de trancher cette demande.');
  if (x.user === i.user.id) run.refus('Cette demande te vise.');
  return x;
}

const redessine = (guild, x, envoi) => o.file(`dem:${guild.id}:${x.n}`, async () => {
  const msg = await o.message(guild, x.ch, x.msg);
  if (!msg) return;
  await pieces.modifie(envoi || (p => msg.edit(p)), rendu(guild, x, pieces.montres(msg)), [], msg, x.proofs.map(p => p.name)).catch(e => console.error('[tribunal] demande non modifiée', e.message));
});

async function prevenir(client, guild, x) {
  if (!o.reg(guild.id).dem_mp) return;
  await o.mp(client, x.by, `Ta demande de bannissement n° ${x.n} sur **${kit.clean(guild.name, 60)}** a été ${x.state === 'accepte' ? 'acceptée' : 'refusée'}.`, x.why ? kit.clean(x.why, 300).replace(/\n/g, ' ') : null);
}

async function accepter(i, x) {
  const g = o.reg(i.guild.id);
  if (x.by === i.user.id && !g.dem_soi) run.refus('Tu ne peux pas accepter ta propre demande.');
  const cible = await o.membre(i.guild, x.user);
  const non = o.interdit(i.client, i.guild, i.member, cible, 'BanMembers', true);
  if (non) run.refus(non);
  if (x.state !== 'attente') run.refus('Cette demande a déjà été tranchée.');
  Object.assign(x, { state: 'accepte', judge: i.user.id, doneAt: Date.now() }); data.save();
  await i.deferUpdate();
  try {
    await require('./fiches').bannir(i.guild, x.user, {
      by: i.user.id, origine: `demande de ban n° ${x.n}`, reason: `Demande n° ${x.n} acceptée par ${i.user.username} : ${x.reason}`.slice(0, 500),
      raison: x.reason, preuves: { ch: x.ch, msg: x.msg, noms: x.proofs.map(p => p.name) }, liens: [o.lien(i.guild, x.ch, x.msg)],
    });
  } catch (e) {
    x.state = 'attente'; delete x.judge; delete x.doneAt; data.save();
    return i.followUp(kit.quiet(kit.note('Je n’ai pas pu bannir cette personne.', globalThis.__glowWhy?.(e) || 'Il me faut « Bannir des membres » et un rôle au-dessus du sien.')));
  }
  await redessine(i.guild, x, p => i.editReply(p));
  await prevenir(i.client, i.guild, x);
}

run.on('dem', async (i, [act, n]) => {
  const x = decideur(i, n);
  if (act === 'ok') return accepter(i, x);
  if (act === 'no') return i.showModal(kit.form(`dem:form:${x.n}`, 'Refuser la demande', [{ id: 'why', label: 'Motif (facultatif)', long: true, max: 500 }]));
  if (act !== 'form') return;
  Object.assign(x, { state: 'refuse', judge: i.user.id, doneAt: Date.now(), why: i.fields.getTextInputValue('why').trim().slice(0, 500) }); data.save();
  await i.deferUpdate();
  await redessine(i.guild, x, p => i.editReply(p));
  await prevenir(i.client, i.guild, x);
});

run.def('demandeban', {
  cat: 'Bannissements', desc: 'Demander le bannissement de quelqu’un', level: 'equipe', hidden: true, defer: true,
  opts: [{ n: 'membre', t: 'user', d: 'La personne (ou son identifiant)', req: true }, { n: 'raison', t: 'text', d: 'Pourquoi', req: true }, { n: 'preuve', t: 'file', d: 'Une image ou une vidéo' }],
  async run(ctx) {
    const x = await demander(ctx.client, ctx.guild, ctx.member, ctx.args.membre, ctx.args.raison, ctx.args.preuve);
    await ctx.message?.delete().catch(() => {});
    return ctx.say(kit.note('Ta demande est envoyée.', `Demande n° ${x.n}`));
  },
});

// ---------- Le panneau ----------
const panneau = guild => kit.fiche({
  title: 'Demander un bannissement', sub: kit.clean(o.texte(guild, 't_tribunal'), 80),
  parts: ['Réservé à l’équipe. Une autre personne accepte ou refuse la demande.\n-# Pour joindre une image, ou viser quelqu’un qui a quitté le serveur, utilise la commande.'],
  rows: [kit.buttons(kit.btn('pban:go', 'Faire une demande'))],
});
run.on('pban', async (i, [act, a]) => {
  actives(i.guild);
  if (!o.agent(i)) run.refus('Seule l’équipe peut faire une demande.');
  if (act === 'go') return i.reply(kit.quiet(kit.fiche({ parts: ['Qui faut-il bannir ?'], rows: [kit.users('pban:qui', 'Choisis un membre')] })));
  if (act === 'qui') {
    if (!i.values[0]) return i.deferUpdate();
    return i.showModal(kit.form(`pban:form:${i.values[0]}`, 'Demande de bannissement', [{ id: 'raison', label: 'Raison', long: true, need: true, max: 1000 }]));
  }
  await i.deferReply({ flags: 64 });
  const x = await demander(i.client, i.guild, i.member, a, i.fields.getTextInputValue('raison'));
  return i.editReply(kit.note('Ta demande est envoyée.', `Demande n° ${x.n}`));
});

module.exports = { demander, panneau, rendu };
