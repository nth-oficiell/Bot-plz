// Ce que l'équipe fait dans un ticket : menu « Gérer », réponses toutes faites, « C'est réglé ? », relance du membre qui ne répond plus,
// liste des tickets ouverts et statistiques de l'équipe.
const { PermissionFlagsBits: P, FileBuilder } = require('discord.js');
const T = require('./ticketdata');
const permctx = require('./permctx');
const { fiche, note, quiet, menu, btn, buttons, link, users, form, clean, plural, span, stamp } = require('./kit');
const { brut } = require('./ui');

const HEURE = 3600_000, NO_MENTIONS = { parse: [] };
const WRITE = { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true, EmbedLinks: true };
const run = () => require('./ticketrun'); // chargé au moment voulu : les deux fichiers s'appellent l'un l'autre
const optionOf = (d, t) => d.options.find(o => o.id === t.optionId);

// Les mots remplacés dans une réponse toute faite.
const remplir = (texte, t, guild, staff) => texte.replace(/\((membre|memberName)\)/gi, `<@${t.userId}>`).replace(/\((staff|équipe|equipe)\)/gi, `<@${staff.id}>`).replace(/\((serveur|server)\)/gi, guild.name);

// ---------- Le menu « Gérer » du ticket ----------
function gerer(d) {
  return menu('tk_gerer', 'Gérer le ticket (équipe)', [
    d.settings.replies.length && ['reponse', 'Réponse toute faite', 'Envoyer un message déjà écrit'],
    ['regle', 'Demander si c’est réglé', 'Le membre confirme, et le ticket se ferme'],
    ['renommer', 'Renommer le ticket'],
    ['ajouter', 'Ajouter un membre', 'Il pourra lire et écrire ici'],
    ['retirer', 'Retirer un membre'],
    d.options.length > 1 && ['type', 'Changer de type', 'Passe à l’équipe et à la catégorie de cet autre type'],
    ['copie', 'Copie de la discussion', 'Un fichier, pour toi seul'],
  ].filter(Boolean));
}
// Un fichier joint à un container : Discord l'affiche seulement s'il y est posé.
const fichier = tr => {
  const p = note(`Copie de la discussion : ${plural(tr.count, 'message')}.`);
  p.components[0].addFileComponents(new FileBuilder().setURL(`attachment://${tr.name}`));
  return { ...p, files: [{ attachment: tr.buffer, name: tr.name }] };
};
// Le choix fait reste affiché dans le menu : sans ça, le même choix ne repart pas une deuxième fois.
const reposer = i => { i.message?.edit({ components: i.message.components.map(c => c.toJSON()), allowedMentions: NO_MENTIONS }).catch(() => {}); };

// Les membres ajoutés à la main : ni l'auteur, ni le bot, ni celui qui a pris le ticket.
const ajoutes = (channel, t) => [...channel.permissionOverwrites.cache.values()].filter(o => o.type === 1 && o.allow.has(P.ViewChannel) && ![t.userId, t.claimedBy, channel.client.user.id].includes(o.id)).map(o => o.id);

async function surGerer(i, d, t) {
  const dire = (texte, detail) => i.reply(quiet(note(texte, detail))), choix = i.values[0], channel = i.channel;
  reposer(i);
  if (choix === 'renommer') return i.showModal(form('tk_m_nom', 'Renommer le ticket', [{ id: 'nom', label: 'Nouveau nom', value: channel.name, need: true, max: 90 }]));
  if (choix === 'regle') {
    if (t.closed) return dire('Ce ticket est déjà fermé.');
    await Promise.all([dire('C’est demandé au membre.'), demander(channel, t)]);
    return;
  }
  const avec = (texte, row) => { const p = note(texte); p.components[0].addActionRowComponents(row); return i.reply(quiet(p)); };
  if (choix === 'reponse') {
    const list = d.settings.replies;
    if (!list.length) return dire('Aucune réponse toute faite.', 'Ajoute-les dans les réglages des tickets.');
    return avec('Quelle réponse veux-tu envoyer ?', menu('tk_rep', 'Choisis une réponse', list.map((r, n) => [n, r.name, r.text.replace(/\s+/g, ' ')])));
  }
  if (choix === 'ajouter') return avec('Qui veux-tu ajouter au ticket ?', users('tk_add', 'Choisis un ou plusieurs membres', [], { max: 5 }));
  if (choix === 'retirer') {
    const ids = ajoutes(channel, t).slice(0, 25);
    if (!ids.length) return dire('Personne n’a été ajouté à ce ticket.');
    return avec('Qui veux-tu retirer du ticket ?', menu('tk_del', 'Choisis un membre', ids.map(id => [id, i.guild.members.cache.get(id)?.displayName || id])));
  }
  if (choix === 'type') {
    const list = d.options.filter(o => o.id !== t.optionId);
    if (!list.length) return dire('Il n’y a pas d’autre type de ticket.');
    return avec('Quel type de ticket est-ce ?', menu('tk_type', 'Choisis le bon type', list.map(o => [o.id, o.text, o.description])));
  }
  if (choix === 'copie') {
    await i.deferReply({ flags: 64 });
    const tr = await T.buildTranscript(channel);
    return i.editReply(fichier(tr));
  }
}

// ---------- Les choix qui suivent ----------
async function envoyer(channel, t, reponse, staff) {
  const texte = remplir(reponse.text, t, channel.guild, staff);
  const p = { ...note(texte), allowedMentions: { users: [t.userId] } };
  p.components[0] = brut(p.components[0]); // écrit par le serveur : envoyé tel quel
  await channel.send(p);
  await vuStaff(channel, t, staff);
}
async function changerType(channel, d, t, neuf, staff) {
  const guild = channel.guild, avant = optionOf(d, t), ok = ids => (ids || []).filter(r => guild.roles.cache.has(r));
  const garder = new Set(ok(neuf.accessRoles));
  t.optionId = neuf.id;
  T.save();
  const parent = run().categorie(guild, d, neuf);
  // Le salon garde ses permissions : seuls les rôles de l'équipe changent.
  if (parent && parent !== channel.parentId) await channel.setParent(parent, { lockPermissions: false }).catch(() => {});
  await Promise.all([
    ...ok(avant?.accessRoles).filter(r => !garder.has(r)).map(r => channel.permissionOverwrites.delete(r).catch(() => {})),
    ...[...garder].map(r => channel.permissionOverwrites.edit(r, { ...WRITE, ManageMessages: true }).catch(() => {})),
  ]);
  const roles = ok(neuf.mentionRoles);
  await channel.send(fiche({
    above: roles.length ? roles.map(r => `<@&${r}>`).join(' ') : null, ping: { roles },
    title: 'Ticket transmis', sub: `Ce ticket est maintenant dans « ${clean(neuf.text, 80)} », par <@${staff.id}>`,
  })).catch(() => {});
  run().sendLog(guild, neuf, fiche({ title: 'Ticket transmis', parts: [`**Salon :** <#${channel.id}>\n**Auteur :** <@${t.userId}>\n**Avant :** ${clean(avant?.text || 'type supprimé', 80)}\n**Maintenant :** ${clean(neuf.text, 80)}\n**Par :** <@${staff.id}>`] }));
}

// ---------- « C'est réglé ? » et relance ----------
const question = (t, texte) => fiche({
  above: `<@${t.userId}>`, ping: { users: [t.userId] }, title: 'C’est réglé ?', sub: texte,
  rows: [buttons(btn('tk_ok', 'Oui, fermer le ticket'), btn('tk_non', 'Non, j’ai encore besoin d’aide'))],
});
const demander = (channel, t) => channel.send(question(t, 'Si ton problème est résolu, tu peux fermer le ticket. Sinon, dis-nous ce qu’il te manque.')).catch(() => {});

async function surReponse(i, t, staff, oui) {
  if (i.user.id !== t.userId && !staff) return i.reply(quiet(note('Seul l’auteur du ticket peut répondre.')));
  if (t.closed) return i.update(note('Ce ticket est fermé.'));
  if (oui) {
    await i.update(note(`<@${i.user.id}> a confirmé que c’est réglé.`));
    return run().closeTicket(i.guild, i.channel, i.member, 'Problème réglé');
  }
  vuMembre(t);
  return i.update(note(`<@${i.user.id}> a encore besoin d’aide.`, 'L’équipe te répond dès que possible.'));
}

// Un membre qui ne répond plus : rappelé, puis le ticket se ferme.
async function relancer(client) {
  const now = Date.now();
  for (const guild of client.guilds.cache.values()) {
    const s = T.peek(guild.id)?.settings;
    if (!s?.remindHours) continue;
    const d = T.get(guild.id);
    for (const [cid, t] of Object.entries(d.tickets)) {
      const channel = guild.channels.cache.get(cid);
      if (!channel || t.closed || t.last !== 'staff') continue;
      if (t.remindedAt) {
        if (now - t.remindedAt >= s.closeHours * HEURE) await run().closeTicket(guild, channel, null, 'Le membre ne répond plus').catch(e => console.error('[tickets]', e));
      } else if (now - t.lastAt >= s.remindHours * HEURE) {
        t.remindedAt = now;
        T.save();
        await channel.send(question(t, `On attend ta réponse. Sans nouvelle de toi, ce ticket se ferme ${stamp(now + s.closeHours * HEURE, 'R')}.`)).catch(() => {});
      }
    }
  }
}
let timer = null;
function start(client) {
  clearInterval(timer);
  timer = setInterval(() => relancer(client).catch(e => console.error('[tickets]', e)), 5 * 60_000);
  timer.unref?.();
}

// ---------- Qui a parlé en dernier ----------
function vuMembre(t) { t.last = 'membre'; t.lastAt = t.memberAt = Date.now(); t.remindedAt = null; T.save(); }
async function vuStaff(channel, t, staff) {
  const now = Date.now(), d = T.get(channel.guild.id);
  t.first ??= { by: staff.id, at: now };
  t.last = 'staff'; t.lastAt = now; t.remindedAt = null;
  T.save();
  // Prévenu en MP, s'il n'est plus là : pas à chaque message.
  if (!d.settings.dmReply || now - (t.memberAt || t.createdAt) < 5 * 60_000 || now - (t.dmAt || 0) < HEURE) return;
  t.dmAt = now;
  const member = await channel.guild.members.fetch(t.userId).catch(() => null);
  await member?.send(fiche({ title: 'On t’a répondu', sub: `Dans ton ticket sur **${clean(channel.guild.name, 100)}**`, rows: [buttons(link(channel.url, 'Aller au ticket'))] })).catch(() => {});
}

// Garde une ligne par ticket fermé, pour les statistiques.
const GARDES = 2000;
function noter(d, t) {
  d.history = (d.history || []).filter(h => h.c !== t.createdAt); // rouvert puis refermé : compté une seule fois
  d.history.push({ c: t.createdAt, at: Date.now(), by: t.claimedBy || t.first?.by || null, first: t.first ? t.first.at - t.createdAt : null, dur: Date.now() - t.createdAt, opt: t.optionId });
  if (d.history.length > GARDES) d.history.splice(0, d.history.length - GARDES);
}

// ---------- +ticketlist ----------
function ouverts(guild) {
  const d = T.get(guild.id);
  return Object.entries(d.tickets).filter(([cid, t]) => !t.closed && guild.channels.cache.has(cid)).map(([cid, t]) => ({ cid, t, attend: t.last !== 'staff', depuis: t.lastAt || t.createdAt }))
    .sort((a, b) => b.attend - a.attend || a.depuis - b.depuis);
}
const PAR_PAGE = 12;
function liste(guild, uid, page = 0) {
  const d = T.get(guild.id), all = ouverts(guild), n = Math.max(1, Math.ceil(all.length / PAR_PAGE)), at = Math.min(Math.max(0, page), n - 1), attendent = all.filter(x => x.attend).length;
  const ligne = ({ cid, t, attend, depuis }) => `- <#${cid}> de <@${t.userId}>\n-# ${clean(optionOf(d, t)?.text || 'Type supprimé', 60)}, ${attend ? `attend une réponse ${stamp(depuis, 'R')}` : `répondu ${stamp(depuis, 'R')}`}${t.claimedBy ? `, pris par <@${t.claimedBy}>` : ''}`;
  return fiche({
    title: 'Tickets ouverts', sub: all.length ? `${plural(all.length, 'ticket')}, ${attendent ? `dont ${attendent} ${attendent > 1 ? 'attendent' : 'attend'} une réponse` : 'aucun n’attend de réponse'}` : 'Aucun ticket ouvert pour l’instant',
    parts: all.length ? [all.slice(at * PAR_PAGE, (at + 1) * PAR_PAGE).map(ligne).join('\n')] : [],
    rows: n > 1 ? [buttons(btn(`tk_liste:${uid}:${at - 1}`, 'Précédent', !at), btn(`tk_liste:${uid}:${at + 1}`, 'Suivant', at === n - 1))] : [],
  });
}

// ---------- +ticketstats ----------
const PERIODES = [[7, '7 derniers jours'], [30, '30 derniers jours'], [90, '90 derniers jours']];
const moyenne = l => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
const duree = ms => (ms == null ? 'pas encore connu' : span(ms / 1000));
function stats(guild, uid, jours = 30) {
  const d = T.get(guild.id), depuis = Date.now() - jours * 24 * HEURE, list = (d.history || []).filter(h => h.at >= depuis), par = new Map();
  for (const h of list) if (h.by) { const x = par.get(h.by) || { n: 0, first: [] }; x.n++; if (h.first != null) x.first.push(h.first); par.set(h.by, x); }
  const note5 = id => { const m = moyenne(d.stars[id] || []); return m == null ? '' : `, note ${m.toFixed(1).replace('.', ',')}/5`; };
  const rang = [...par].sort((a, b) => b[1].n - a[1].n).slice(0, 10).map(([id, x], k) => `${k + 1}. <@${id}> : ${plural(x.n, 'ticket')}${x.first.length ? `, première réponse en ${duree(moyenne(x.first))}` : ''}${note5(id)}`);
  const live = ouverts(guild), attendent = live.filter(x => x.attend).length;
  return fiche({
    title: 'Statistiques des tickets', sub: PERIODES.find(p => p[0] === jours)?.[1],
    parts: [
      `**Ouverts en ce moment :** ${live.length}${live.length ? `, dont ${attendent} sans réponse de l’équipe` : ''}\n**Fermés :** ${list.length}\n**Première réponse :** ${duree(moyenne(list.filter(h => h.first != null).map(h => h.first)))}\n**Durée d’un ticket :** ${duree(moyenne(list.map(h => h.dur)))}`,
      { text: `**Équipe**\n${rang.length ? rang.join('\n') : 'Aucun ticket fermé sur cette période.'}`, rows: [menu(`tk_stats:${uid}`, 'Période', PERIODES, jours)] },
    ],
  });
}

// ---------- Aiguillage ----------
// Les pages ouvertes par une commande (hors d'un ticket). Renvoie true si c'est fait.
async function pages(i, head, args) {
  if (head !== 'tk_liste' && head !== 'tk_stats') return false;
  if (i.user.id !== args[0]) { await i.reply(quiet(note('Ouvre ta propre liste avec la commande.'))); return true; }
  await i.update(head === 'tk_liste' ? liste(i.guild, args[0], Number(args[1])) : stats(i.guild, args[0], Number(i.values[0])));
  return true;
}
// Dans un ticket. Renvoie true si c'est fait.
const A_MOI = new Set(['tk_gerer', 'tk_m_nom', 'tk_rep', 'tk_add', 'tk_del', 'tk_type', 'tk_ok', 'tk_non']);
async function dedans(i, head, { d, t, staff }) {
  if (!A_MOI.has(head)) return false;
  if (head === 'tk_ok' || head === 'tk_non') { await surReponse(i, t, staff, head === 'tk_ok'); return true; }
  if (!staff) { await i.reply(quiet(note('Ce menu est réservé à l’équipe.'))); return true; }
  const channel = i.channel, fini = (texte, detail) => i.update(note(texte, detail));
  if (head === 'tk_gerer') await surGerer(i, d, t);
  else if (head === 'tk_m_nom') {
    const nom = i.fields.getTextInputValue('nom').trim();
    await i.deferReply({ flags: 64 });
    // Discord n'accepte que deux changements de nom en dix minutes : on ne reste pas bloqué à attendre le troisième.
    const r = await Promise.race([channel.setName(nom).then(() => 'ok', e => e.message), new Promise(f => setTimeout(f, 4000, 'attente'))]);
    await i.editReply(r === 'ok' ? note(`Le ticket s’appelle maintenant \`${channel.name}\`.`) : r === 'attente' ? note('Discord limite les changements de nom.', 'Le nouveau nom arrive dans quelques minutes.') : note('Je n’ai pas pu le renommer.', r));
  } else if (head === 'tk_rep') {
    const r = d.settings.replies[Number(i.values[0])];
    if (!r) await fini('Cette réponse n’existe plus.');
    else await Promise.all([fini(`Réponse « ${clean(r.name, 80)} » envoyée.`), envoyer(channel, t, r, i.member)]);
  } else if (head === 'tk_add') {
    if (!i.values.length) await fini('Personne n’a été choisi.');
    else {
      await fini(`${i.values.map(id => `<@${id}>`).join(', ')} ${i.values.length > 1 ? 'ont été ajoutés' : 'a été ajouté'} au ticket.`);
      await Promise.all(i.values.map(id => channel.permissionOverwrites.edit(id, WRITE).catch(() => {})));
      await channel.send({ ...note(`<@${i.user.id}> a ajouté ${i.values.map(id => `<@${id}>`).join(', ')} au ticket.`), allowedMentions: { users: i.values } }).catch(() => {});
    }
  } else if (head === 'tk_del') {
    const id = i.values[0];
    if (!ajoutes(channel, t).includes(id)) await fini('Ce membre n’est plus dans le ticket.');
    else { await channel.permissionOverwrites.delete(id).catch(() => {}); await fini(`<@${id}> a été retiré du ticket.`); }
  } else if (head === 'tk_type') {
    const neuf = d.options.find(o => o.id === i.values[0]);
    if (!neuf) await fini('Ce type de ticket n’existe plus.');
    else { await fini(`Le ticket passe dans « ${clean(neuf.text, 80)} ».`); await changerType(channel, d, t, neuf, i.member); }
  }
  return true;
}
// +ticketlist et +ticketstats, hors d'un ticket. Renvoie true si c'est fait.
async function commande(message, cmd, args) {
  if (cmd !== 'ticketlist' && cmd !== 'ticketstats') return false;
  const { guild, member } = message, d = T.get(guild.id);
  if (!permctx.isBypass() && !T.ADMIN(member) && !d.options.some(o => T.isStaff(member, o))) return true;
  const jours = PERIODES.some(p => p[0] === Number(args[0])) ? Number(args[0]) : 30;
  await message.channel.send(cmd === 'ticketlist' ? liste(guild, member.id) : stats(guild, member.id, jours)).catch(() => {});
  return true;
}

module.exports = { gerer, pages, dedans, commande, start, relancer, vuMembre, vuStaff, noter, duree, liste, stats };
