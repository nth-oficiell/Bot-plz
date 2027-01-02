// Le signalement vocal : signaler, la carte dans le salon de l'équipe, les décisions, l'invitation en vocal.
const { LabelBuilder, FileUploadBuilder, ModalBuilder, PermissionFlagsBits: P, TextInputBuilder, TextInputStyle } = require('discord.js');
const reglages = require('./reglages');
const data = require('./data');
const run = require('./run');
const kit = require('./kit');
const o = require('./outils');
const pieces = require('./pieces');
const images = require('./images');

const ETATS = { attente: 'En attente', traite: 'Traité', refuse: 'Refusé', troll: 'Troll', sanction: 'Sanctionné' };
const FAIT = { traite: 'Traité', refuse: 'Refusé', troll: 'Marqué troll', sanction: 'Sanctionné' };

function actif(guild) {
  const g = o.reg(guild.id);
  if (!g.sig_on) run.refus('Le signalement est désactivé sur ce serveur.');
  return g;
}
// Les raisons de ne pas pouvoir signaler, avant même de savoir qui.
function libre(guild, par) {
  const g = actif(guild), d = data.get(guild.id), t = d.trolls[par], depuis = Date.now() - (d.last[par] || 0);
  if (t?.until > Date.now()) run.refus(`Tu ne peux plus signaler pour l’instant, à cause de signalements abusifs.`, `Tu pourras de nouveau ${kit.stamp(t.until, 'R')}.`);
  if (depuis < g.sig_delai * 60000) run.refus('Tu as fait un signalement il y a peu.', `Réessaie ${kit.stamp(d.last[par] + g.sig_delai * 60000, 'R')}.`);
  return g;
}

async function signaler(client, guild, auteur, cibleId, raison, preuve) {
  const g = libre(guild, auteur.id);
  if (cibleId === auteur.id) run.refus('Tu ne peux pas te signaler.');
  const cible = await o.membre(guild, cibleId);
  if (!cible) run.refus('Ce membre n’est pas sur le serveur.');
  if (cible.user.bot) run.refus('On ne signale pas un bot.');
  const vocal = guild.voiceStates.cache.get(cible.id)?.channelId || null;
  if (g.sig_vocal && !vocal) run.refus('Ce membre n’est pas en vocal.');
  raison = String(raison || '').trim().slice(0, 500);
  if (g.sig_raison && !raison) run.refus('Il faut écrire une raison.');
  const proofs = pieces.verifie(preuve ? [preuve].flat() : []);
  if (!o.salon(guild, g.sig_salon)) run.refus('Le salon des signalements n’est pas réglé.', 'Préviens un membre de l’équipe.');

  // Pris tout de suite : deux envois au même moment ne passent pas.
  const d = data.get(guild.id), avant = d.last[auteur.id];
  d.last[auteur.id] = Date.now();
  const r = data.ajoute(guild.id, 'sig', {
    state: 'attente', at: Date.now(), target: cible.id, reporter: auteur.id, voice: vocal,
    salonNom: vocal ? guild.channels.cache.get(vocal)?.name || '' : '', reason: raison, proofs: proofs.map(p => ({ name: p.name })), ch: g.sig_salon,
  });
  try {
    const vue = await rendu(client, guild, r, true);
    const sent = await o.envoyer(guild, g.sig_salon, pieces.joints(vue.payload, [...vue.neufs, ...proofs]), 'des signalements');
    r.msg = sent.id; data.save();
  } catch (e) {
    delete d.sig[r.n]; d.last[auteur.id] = avant; data.save();
    throw e;
  }
  return r;
}

const personne = async (guild, id) => {
  const m = await o.membre(guild, id);
  return { name: m?.displayName || 'Ancien membre', user: m?.user?.username || '', avatar: m?.displayAvatarURL?.({ extension: 'png', size: 128, forceStatic: true }) };
};
// La carte en image. En cas de panne du dessin, le message part avec le texte seul.
async function dessin(guild, r, cible, auteur) {
  try {
    const par = r.by ? await personne(guild, r.by) : null;
    const ligne = r.state === 'attente' ? `En attente depuis ${o.heure(r.at)}` : `${FAIT[r.state]} par ${images.net(par.name) || 'un agent'} le ${o.jour(r.doneAt)} à ${o.heure(r.doneAt)}${r.sanction ? ` : ${r.sanction.toLowerCase()}` : ''}`;
    return await images.carte({
      titre: o.texte(guild, `t_${r.state}`, cible.name), etat: r.state, neutre: o.reg(guild.id).couleur === 'neutre', ligne,
      cible, auteur, salon: r.salonNom, date: `${o.jour(r.at)} ${o.heure(r.at)}`, raison: r.reason,
      serveur: guild.name, numero: r.n, pied: o.texte(guild, 't_pied', cible.name),
    });
  } catch (e) { console.error('[tribunal] carte', e); return null; }
}

// Le message d'un signalement : { payload, neufs }. Les preuves à garder sont passées par `garde`.
async function rendu(client, guild, r, premier = false, presents = null) {
  const g = o.reg(guild.id), roles = g.sig_ping || [], cible = await personne(guild, r.target), auteur = await personne(guild, r.reporter);
  const png = await dessin(guild, r, cible, auteur), nom = `carte-${r.n}-${Date.now().toString(36)}.png`;
  const off = r.state !== 'attente';
  const preuves = presents ? pieces.galerie(r.proofs, presents) : r.proofs.map(p => `attachment://${p.name}`);
  const info = `-# <@${r.target}> · \`${r.target}\`${r.voice ? ` · <#${r.voice}>` : ''}`;
  const texte = png ? null : `## ${o.texte(guild, `t_${r.state}`, cible.name)}\n**Membre signalé :** <@${r.target}>\n**Signalé par :** <@${r.reporter}>${r.by ? `\n**${FAIT[r.state]} par :** <@${r.by}>` : ''}`;
  const longue = r.reason && (!png || r.reason.length > 110) ? `**Raison :** ${kit.clean(r.reason, 500).replace(/\n/g, ' ')}` : null;
  const payload = kit.fiche({
    above: roles.length ? roles.map(x => `<@&${x}>`).join(' ') : null,
    parts: [
      { text: texte, images: [...(png ? [`attachment://${nom}`] : []), ...preuves] },
    ],
    rows: [
      kit.buttons(kit.btn(`sig:traite:${r.n}`, 'Traiter', off), kit.btn(`sig:refuse:${r.n}`, 'Refuser', off), kit.btn(`sig:troll:${r.n}`, 'Troll', off), kit.btn(`sig:san:${r.n}`, 'Sanctionner', off)),
      r.voice ? kit.buttons(kit.link(o.lien(guild, r.voice), 'Aller au salon')) : null,
    ],
    foot: [info.slice(3), longue].filter(Boolean).join('\n'),
    ping: premier ? { roles } : undefined,
  });
  return { payload: o.brut(payload, longue && kit.clean(r.reason, 500).replace(/\n/g, ' ')), neufs: png ? [{ name: nom, data: png }] : [] };
}

// Redessine le message après une décision, en gardant les preuves.
const redessine = (client, guild, r, envoi) => o.file(`sig:${guild.id}:${r.n}`, async () => {
  const msg = await o.message(guild, r.ch, r.msg);
  if (!msg) return;
  const la = pieces.montres(msg), garder = r.proofs.map(p => p.name);
  const vue = await rendu(client, guild, r, false, la);
  await pieces.modifie(envoi || (p => msg.edit(p)), vue.payload, vue.neufs, msg, garder).catch(e => console.error('[tribunal] carte non modifiée', e.message));
});

// Une décision : la première gagne. Tout est fait avant le premier « await ».
function prendre(r, etat, agentId, sanction) {
  if (r.state !== 'attente') run.refus(`Ce signalement est déjà pris : ${ETATS[r.state].toLowerCase()}.`);
  Object.assign(r, { state: etat, by: agentId, doneAt: Date.now() }, sanction ? { sanction } : {});
  data.save();
}
const rendre = r => { r.state = 'attente'; delete r.by; delete r.doneAt; delete r.sanction; data.save(); };

// Compte un troll à la personne qui a signalé, et la bloque au-delà de la limite.
function troll(guild, userId) {
  const g = o.reg(guild.id), d = data.get(guild.id), t = (d.trolls[userId] ||= { count: 0, until: 0 });
  t.count++;
  if (g.sig_trolls && t.count >= g.sig_trolls) { t.count = 0; t.until = Date.now() + g.sig_blocage * 3600000; }
  data.save();
}
async function prevenir(client, guild, r) {
  if (!o.reg(guild.id).sig_mp) return;
  const suite = { traite: 'a été traité', refuse: 'a été refusé', troll: 'a été jugé abusif', sanction: 'a été traité : une sanction a été prise' }[r.state];
  await o.mp(client, r.reporter, `Ton signalement n° ${r.n} sur **${kit.clean(guild.name, 60)}** ${suite}.`);
}

// L'agent a-t-il le droit de toucher à ce signalement ?
function autorise(i, n) {
  const r = data.trouve(i.guild.id, 'sig', n);
  if (!r) run.refus('Ce signalement n’existe plus.');
  if (!o.agent(i)) run.refus('Seule l’équipe traite les signalements.');
  if (r.target === i.user.id) run.refus('Ce signalement te vise : un autre agent doit le traiter.');
  if (r.reporter === i.user.id) run.refus('C’est ton signalement : un autre agent doit le traiter.');
  return r;
}
const permises = (i, cible) => o.SANCTIONS.filter(([k, , perm]) => (cible || k === 'ban') && !o.interdit(i.client, i.guild, i.member, cible, perm));

run.on('sig', async (i, [act, n]) => {
  const r = autorise(i, n);
  if (r.state !== 'attente') run.refus(`Ce signalement est déjà pris : ${ETATS[r.state].toLowerCase()}.`);
  if (act === 'san') {
    const cible = await o.membre(i.guild, r.target), l = permises(i, cible);
    if (!l.length) run.refus(cible && o.interdit(i.client, i.guild, i.member, cible, 'BanMembers') || 'Tu ne peux donner aucune sanction à ce membre.');
    return i.reply(kit.quiet(kit.fiche({ parts: [`Quelle sanction pour <@${r.target}> ?`], rows: [kit.menu(`sigs:${r.n}`, 'Choisis une sanction', l.map(([k, nom]) => [k, nom]))] })));
  }
  if (!['traite', 'refuse', 'troll'].includes(act)) return;
  prendre(r, act, i.user.id);
  if (act === 'troll') troll(i.guild, r.reporter);
  await i.deferUpdate();
  await redessine(i.client, i.guild, r, p => i.editReply(p));
  await prevenir(i.client, i.guild, r);
});

async function appliquer(guild, cible, cibleId, [cle, , , minutes], raison) {
  if (cle === 'ban') return require('./fiches').bannir(guild, cibleId, raison);
  if (minutes) return cible.timeout(minutes * 60000, raison.reason);
  if (cle === 'kick') return cible.kick(raison.reason);
  if (!cible.voice?.channelId) run.refus('Ce membre n’est plus en vocal.');
  return cle === 'deco' ? cible.voice.disconnect(raison.reason) : cible.voice.setMute(true, raison.reason);
}
run.on('sigs', async (i, [n]) => {
  const r = autorise(i, n), s = o.SANCTIONS.find(x => x[0] === i.values[0]);
  const cible = await o.membre(i.guild, r.target);
  if (!s || (!cible && s[0] !== 'ban')) run.refus('Ce membre n’est plus sur le serveur.');
  const non = o.interdit(i.client, i.guild, i.member, cible, s[2]);
  if (non) run.refus(non);
  prendre(r, 'sanction', i.user.id, s[1]);
  await i.deferUpdate();
  try {
    await appliquer(i.guild, cible, r.target, s, {
      by: i.user.id, origine: `signalement n° ${r.n}`, reason: `Signalement n° ${r.n} par ${i.user.username} : ${r.reason || 'sans raison'}`.slice(0, 500),
      raison: r.reason || `Signalement n° ${r.n}`, preuves: { ch: r.ch, msg: r.msg, noms: r.proofs.map(p => p.name) }, liens: [o.lien(i.guild, r.ch, r.msg)],
    });
  } catch (e) {
    rendre(r);
    return i.editReply(kit.note(e instanceof run.Refus ? e.message : 'Discord a refusé la sanction.', e instanceof run.Refus ? e.detail : globalThis.__glowWhy?.(e)));
  }
  await redessine(i.client, i.guild, r);
  await prevenir(i.client, i.guild, r);
  return i.editReply(kit.note(`C’est fait : ${s[1].toLowerCase()}.`));
});

// ---------- Les commandes ----------
run.def('signaler', {
  cat: 'Signalements', desc: 'Signaler un membre en vocal à l’équipe', hidden: true, defer: true,
  opts: [{ n: 'membre', t: 'user', d: 'Le membre à signaler', req: true }, { n: 'raison', t: 'text', d: 'Ce qui se passe', max: 500 }, { n: 'preuve', t: 'file', d: 'Une image ou une vidéo' }],
  async run(ctx) {
    const r = await signaler(ctx.client, ctx.guild, ctx.member, ctx.args.membre, ctx.args.raison, ctx.args.preuve);
    // Avec le préfixe, le message reste visible de tous : il est retiré une fois la preuve envoyée.
    await ctx.message?.delete().catch(() => {});
    return ctx.say(kit.note('Ton signalement est envoyé à l’équipe.', ctx.message ? null : `Signalement n° ${r.n}`));
  },
});
run.def('signalements', {
  cat: 'Signalements', desc: 'Voir les signalements en attente', level: 'equipe', hidden: true,
  run(ctx) {
    const l = data.liste(ctx.guild.id, 'sig').filter(r => r.state === 'attente');
    const ligne = r => `n° ${r.n} · <@${r.target}> · ${kit.stamp(r.at, 'R')}${r.msg ? ` · [voir](${o.lien(ctx.guild, r.ch, r.msg)})` : ''}`;
    if (!l.length) return ctx.say(kit.note('Aucun signalement en attente.'));
    return ctx.say(kit.fiche({ title: 'Signalements en attente', sub: kit.plural(l.length, 'signalement'), parts: [l.slice(0, 15).map(ligne).join('\n')], foot: l.length > 15 ? 'Les 15 plus anciens sont montrés.' : null }));
  },
});

// ---------- Le panneau et le formulaire ----------
const panneau = guild => kit.fiche({
  title: 'Signaler quelqu’un', sub: kit.clean(o.texte(guild, 't_tribunal'), 80),
  parts: ['Insultes, harcèlement ou contenu choquant en vocal ? Préviens l’équipe sans quitter le salon.\n-# La personne signalée ne saura pas que c’est toi. Les signalements abusifs sont sanctionnés.'],
  rows: [kit.buttons(kit.btn('psig:go', 'Signaler quelqu’un'))],
});
function formulaire(cibleId, g) {
  const raison = new TextInputBuilder().setCustomId('raison').setStyle(TextInputStyle.Paragraph).setRequired(Boolean(g.sig_raison)).setMaxLength(500);
  return new ModalBuilder().setCustomId(`psig:form:${cibleId}`).setTitle('Signaler un membre').addLabelComponents(
    new LabelBuilder().setLabel('Ce qui se passe').setTextInputComponent(raison),
    new LabelBuilder().setLabel('Preuve (image ou vidéo)').setFileUploadComponent(new FileUploadBuilder().setCustomId('preuve').setMinValues(0).setMaxValues(1).setRequired(false)),
  );
}
run.on('psig', async (i, [act, a]) => {
  if (act === 'go') {
    libre(i.guild, i.user.id);
    return i.reply(kit.quiet(kit.fiche({ parts: ['Qui veux-tu signaler ?'], rows: [kit.users('psig:qui', 'Choisis un membre')] })));
  }
  if (act === 'qui') {
    if (!i.values[0]) return i.deferUpdate();
    return i.showModal(formulaire(i.values[0], libre(i.guild, i.user.id)));
  }
  await i.deferReply({ flags: 64 });
  const r = await signaler(i.client, i.guild, i.member, a, i.fields.getTextInputValue('raison'), [...(i.fields.getUploadedFiles?.('preuve')?.values() || [])][0]);
  return i.editReply(kit.note('Ton signalement est envoyé à l’équipe.', `Signalement n° ${r.n}`));
});

// ---------- L'invitation dans le chat d'un vocal ----------
const invitations = new Map(); // serveur:membre -> le message envoyé, retiré quand la personne part
const ATTENTE = { ms: 1500 };
async function vocal(avant, apres) {
  if (avant.channelId === apres.channelId) return;
  const m = apres.member || avant.member, guild = apres.guild;
  if (!m || m.user.bot) return;
  const key = `${guild.id}:${m.id}`, vieux = invitations.get(key);
  if (vieux) { invitations.delete(key); await vieux.delete().catch(() => {}); }
  const g = o.reg(guild.id), la = apres.channelId;
  if (!la || !g.sig_on || !g.inv_on || !g.inv_salons.includes(la)) return;
  // Le temps que les vocaux temporaires déplacent la personne.
  await new Promise(ok => setTimeout(ok, ATTENTE.ms));
  if (guild.voiceStates.cache.get(m.id)?.channelId !== la) return;
  const d = data.get(guild.id);
  if (Date.now() - (d.inv[m.id] || 0) < g.inv_delai * 60000) return;
  const ch = o.salon(guild, la);
  if (!ch?.permissionsFor?.(guild.members.me)?.has([P.ViewChannel, P.SendMessages])) return;
  d.inv[m.id] = Date.now(); data.save();
  const p = kit.fiche({
    parts: [`<@${m.id}>, un problème dans ce vocal ? Préviens l’équipe sans le quitter.\n-# La personne signalée ne saura pas que c’est toi.`],
    rows: [kit.buttons(kit.btn('psig:go', 'Signaler quelqu’un'))], ping: { users: [m.id] },
  });
  const sent = await ch.send(p).catch(e => (console.error('[tribunal] invitation', e.message), null));
  if (!sent) return;
  if (guild.voiceStates.cache.get(m.id)?.channelId !== la) return void sent.delete().catch(() => {});
  invitations.set(key, sent);
}

// ---------- La relance ----------
async function relance(guild, now = Date.now()) {
  const g = o.reg(guild.id);
  if (!g.sig_on || !g.sig_relance) return;
  for (const r of data.liste(guild.id, 'sig')) {
    if (r.state !== 'attente' || r.relance || !r.msg || now - r.at < g.sig_relance * 60000) continue;
    r.relance = true; data.save();
    const roles = g.sig_ping || [];
    const p = kit.note(`${roles.map(x => `<@&${x}>`).join(' ')} Le signalement n° ${r.n} attend toujours : [le voir](${o.lien(guild, r.ch, r.msg)}).`.trim());
    await o.salon(guild, r.ch)?.send({ ...p, allowedMentions: { parse: [], roles } }).catch(e => console.error('[tribunal] relance', e.message));
  }
}

module.exports = { signaler, panneau, vocal, relance, rendu, ATTENTE, ETATS };
