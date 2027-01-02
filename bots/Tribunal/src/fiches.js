// Les fiches de preuves : après chaque ban, une fiche numérotée à justifier, puis jugée.
const {
  AuditLogEvent, FileUploadBuilder, LabelBuilder, ModalBuilder, PermissionFlagsBits: P, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const reglages = require('./reglages');
const data = require('./data');
const run = require('./run');
const kit = require('./kit');
const o = require('./outils');
const pieces = require('./pieces');

const ATTENTE = { audit: 900, reponse: 2000, groupe: 3000 };
const RAFALE = 10, MINUTE = 60000, RETARD_MAX = 7 * 86400000;
const dors = ms => new Promise(ok => setTimeout(ok, ms));
const justifiee = f => Boolean(f.reason && f.proofs.length);
// Une fiche validée ne se change plus, sauf celle d'un ban fait par ce bot : elle naît validée, à compléter.
const ouverte = f => f.state === 'attente' || (f.state === 'valide' && f.how === 'tribunal');
const auteurDe = f => (f.by ? `<@${f.by}>` : 'auteur inconnu');

// ---------- La fiche ----------
function origine(f) {
  if (f.how === 'main') return 'ban à la main (clic droit)';
  if (f.how === 'cmd') return `commande${f.cmd ? ` \`${kit.clean(f.cmd, 30)}\`` : ''} (bot ${kit.clean(f.botName, 40)})`;
  if (f.how === 'raison') return `par le bot ${kit.clean(f.botName, 40)}, d’après la raison du journal`;
  if (f.how === 'bot') return `par le bot ${kit.clean(f.botName, 40)}`;
  if (f.how === 'tribunal') return f.origine;
  return 'auteur inconnu : il me manque « Voir les logs du serveur »';
}
function etat(guild, f) {
  const g = o.reg(guild.id), quand = f.judgedAt && kit.stamp(f.judgedAt, 'R');
  if (f.state === 'valide') return `**Validé** par <@${f.judge}> ${quand} : le ban reste effectif.`;
  if (f.state === 'refuse') return `**Non validé** par <@${f.judge}> ${quand}${f.rate ? ' : je n’ai pas pu débannir, fais-le à la main.' : g.fic_refus_deban ? ' : le membre est débanni.' : ' : le ban reste en place.'}`;
  if (f.state === 'expire') return f.rate ? `**Temps dépassé** ${quand} : je n’ai pas pu débannir, fais-le à la main.` : `**Temps dépassé** ${quand} : le membre est débanni.`;
  if (f.state === 'debanni') return `**Débanni à la main**${f.judge ? ` par <@${f.judge}>` : ''} ${quand}.`;
  if (justifiee(f)) return '**Justifiée** : un juge doit la valider ou non.';
  if (f.group) return `**À justifier** : une raison et au moins une preuve.\n-# Plus de ${RAFALE} bans en une minute : pas de débannissement automatique pour cette fiche.`;
  if (f.retard) return '**Temps dépassé** : cette fiche attend toujours une raison et une preuve.';
  if (!f.due) return '**À justifier** : une raison et au moins une preuve.';
  return `**À justifier avant** ${kit.stamp(f.due, 't')} (${kit.stamp(f.due, 'R')}) : une raison et au moins une preuve.\n-# ${g.fic_deban ? 'Sans justification à temps, le membre est débanni automatiquement.' : 'Passé ce délai, un rappel est envoyé.'}`;
}
function membres(f) {
  if (!f.group) return `**Membre :** \`${kit.clean(f.tag, 40).replace(/`/g, '')}\` · <@${f.user}> · \`${f.user}\``;
  const l = f.group.slice(0, 25).map(m => `<@${m.id}> \`${m.id}\``).join('\n');
  return `**Membres bannis :** ${kit.nf(f.group.length)}\n${l}${f.group.length > 25 ? `\n-# et ${kit.nf(f.group.length - 25)} autres` : ''}`;
}

// presents : les fichiers que le message porte ou portera.
function rendu(guild, f, presents, premier = false) {
  const t = k => o.texte(guild, k, f.tag), sous = t('t_sous'), image = o.reg(guild.id).t_image, edit = ouverte(f);
  const raison = f.reason && kit.clean(f.reason, 1000), tapee = f.typed && kit.clean(f.typed, 300).replace(/\n/g, ' ');
  const liens = f.proofs.filter(p => p.url).map((p, k) => `[Lien ${k + 1}](${p.url})`).join('\n');
  const preuves = [
    f.proofs.length ? `**Preuve(s) :** ${f.proofs.length}` : '**Preuve(s) :**\n*à ajouter : image, vidéo ou lien*',
    liens || null,
    f.liens?.length ? `-# [Voir l’origine](${f.liens[0]})` : null,
    tapee ? `-# Raison tapée dans la commande : ${tapee}` : null,
  ].filter(Boolean).join('\n');
  const fichiers = presents ? pieces.galerie(f.proofs, presents) : f.proofs.filter(p => p.name).map(p => `attachment://${p.name}`);
  const p = kit.fiche({
    above: f.by ? `<@${f.by}>` : null,
    title: kit.clean(t('t_fiche'), 100), sub: sous ? kit.clean(sous, 300) : null,
    side: kit.btn(`fic:look:${f.n}`, 'Personnaliser'),
    parts: [
      `${membres(f)}\n-# Par ${auteurDe(f)} · ${origine(f)} · ${kit.stamp(f.at)} · fiche n° ${f.n}`,
      image ? { images: [image] } : null,
      { text: `**Raison :**\n${raison || '*à remplir*'}`, side: edit ? kit.btn(`fic:rai:${f.n}`, raison ? 'Modifier' : 'Ajouter une raison') : null },
      { text: preuves, side: edit ? kit.btn(`fic:pre:${f.n}`, 'Ajouter une preuve') : null, images: fichiers },
      etat(guild, f),
    ],
    rows: [kit.buttons(
      f.state === 'attente' && kit.btn(`fic:ok:${f.n}`, 'Valider', !justifiee(f)),
      f.state === 'attente' && kit.btn(`fic:no:${f.n}`, 'Ne pas valider'),
      f.by && !f.isBot && kit.btn(`fic:warn:${f.n}`, 'Avertir l’auteur', Boolean(f.averti)),
    )],
    ping: premier && f.by && !f.isBot ? { users: [f.by] } : undefined,
  });
  // Sans bouton (fiche close), un texte « side » absent reste un simple texte.
  return o.brut(p, raison, tapee, sous);
}

// Redessine le message ; `neufs` sont des fichiers à ajouter. Renvoie false si Discord refuse.
const redessine = (guild, f, neufs = []) => o.file(`fic:${guild.id}:${f.n}`, async () => {
  const msg = await o.message(guild, f.ch, f.msg);
  if (!msg) return false;
  const la = pieces.montres(msg), presents = new Set([...la.keys(), ...neufs.map(x => x.name)]);
  return pieces.modifie(p => msg.edit(p), rendu(guild, f, presents), neufs, msg, f.proofs.map(p => p.name)).then(() => true, e => (console.error('[tribunal] fiche non modifiée', e.message), false));
});

// Prévient les juges, une seule fois.
async function annonce(guild, f) {
  if (f.state !== 'attente' || !justifiee(f) || f.ping) return;
  f.ping = true; data.save();
  const roles = o.reg(guild.id).fic_juges || [], qui = f.group ? `de ${f.group.length} membres` : `de <@${f.user}>`;
  const p = kit.note(`${roles.map(x => `<@&${x}>`).join(' ')} **Fiche n° ${f.n} justifiée** : ban ${qui} par ${auteurDe(f)}, à valider ou non · [voir la fiche](${o.lien(guild, f.ch, f.msg)}).`.trim());
  await o.salon(guild, f.ch)?.send({ ...p, allowedMentions: { parse: [], roles } }).catch(e => console.error('[tribunal] juges', e.message));
}

// Envoie une fiche neuve. Les preuves venues d'un autre message y sont recopiées.
async function publier(guild, f, source) {
  const ch = o.salon(guild, o.reg(guild.id).fic_salon);
  if (!ch) return;
  let neufs = [];
  if (source) {
    const la = pieces.montres(await o.message(guild, source.ch, source.msg));
    neufs = source.noms.filter(n => la.has(n)).map(n => ({ name: n, url: la.get(n).url }));
    f.proofs = [...neufs.map(x => ({ name: x.name })), ...f.proofs].slice(0, pieces.MAX);
  }
  try {
    const sent = await ch.send(pieces.joints(rendu(guild, f, null, true), neufs));
    f.ch = ch.id; f.msg = sent.id;
  } catch (e) {
    console.error('[tribunal] fiche non envoyée', e.message);
    f.proofs = f.proofs.filter(p => p.url);
    f.due = null; // sans fiche à remplir, personne n'est débanni
  }
  data.save();
}

// ---------- Qui a banni ? ----------
const vus = new Map(); // serveur -> messages récents qui parlent de ban
const PAS_BAN = /unban|deban|débann|banner|banni[eè]re|banlist|demandeban/i;
const textes = c => JSON.stringify((c || []).map(x => (x.toJSON ? x.toJSON() : x)));
// Appelé pour chaque message : les commandes de ban des autres bots, et leurs réponses.
function voir(message) {
  if (!message.guild) return;
  let x;
  if (message.author?.bot) {
    const qui = message.interactionMetadata?.user?.id;
    if (!qui) return;
    const cmd = message.interaction?.commandName, texte = `${message.content || ''} ${textes(message.components)} ${textes(message.embeds)}`;
    if (cmd ? !/ban/i.test(cmd) || PAS_BAN.test(cmd) : !/bann?/i.test(texte)) return;
    x = { qui, bot: message.author.id, cmd: cmd ? `/${cmd}` : null, texte };
  } else {
    const [mot = '', ...reste] = String(message.content || '').trim().split(/\s+/);
    if (!/ban/i.test(mot) || PAS_BAN.test(mot) || mot.length > 30) return;
    x = { qui: message.author.id, cmd: mot, texte: reste.join(' ') };
  }
  const l = (vus.get(message.guild.id) || []).filter(v => Date.now() - v.at < 30000);
  l.push({ ...x, at: Date.now() });
  vus.set(message.guild.id, l.slice(-50));
}
// La commande récente (20 s) qui vise ce membre : celle du bot qui a banni d'abord.
function commande(gid, userId, botId) {
  const l = (vus.get(gid) || []).filter(v => Date.now() - v.at < 20000 && v.qui !== userId && (!v.bot || v.bot === botId));
  return l.reverse().find(v => v.texte.includes(userId)) || l.find(v => v.bot === botId && v.cmd) || null;
}

async function journal(guild, type, targetId) {
  if (!guild.members.me?.permissions.has(P.ViewAuditLog)) return null;
  for (let essai = 0; essai < 3; essai++) {
    const logs = await guild.fetchAuditLogs({ type, limit: 25 }).catch(() => null);
    const e = [...(logs?.entries?.values() || [])].find(x => x.targetId === targetId && Date.now() - x.createdTimestamp < 30000);
    if (e?.executorId) return e;
    await dors(ATTENTE.audit);
  }
  return null;
}

// { by, how, bot, botName, cmd, typed, isBot }
async function auteur(guild, userId) {
  const e = await journal(guild, AuditLogEvent.MemberBanAdd, userId);
  if (!e) return { by: null, how: 'inconnu' };
  const u = e.executor || await guild.client.users.fetch(e.executorId).catch(() => null);
  const raison = String(e.reason || '').trim();
  if (!u?.bot) return { by: e.executorId, how: 'main', typed: raison };
  const bot = { bot: u.id, botName: u.username };
  let c = commande(guild.id, userId, u.id);
  if (!c) { await dors(ATTENTE.reponse); c = commande(guild.id, userId, u.id); } // la réponse du bot arrive parfois après le ban
  if (c) return { ...bot, by: c.qui, how: 'cmd', cmd: c.cmd, typed: raison || c.texte.replace(/<@!?\d+>|\d{17,20}|\[.*$/g, '').trim().slice(0, 300) };
  for (const id of raison.match(/\d{17,20}/g) || []) {
    if (id === userId || id === u.id) continue;
    const m = await o.membre(guild, id);
    if (m && !m.user.bot) return { ...bot, by: id, how: 'raison', typed: raison };
  }
  return { ...bot, by: u.id, how: 'bot', typed: raison, isBot: true };
}
async function ignore(guild, a) {
  const g = o.reg(guild.id), ids = String(g.fic_ignores_ids || '').match(/\d{17,20}/g) || [];
  for (const id of [a.by, a.bot]) {
    if (!id) continue;
    if (ids.includes(id)) return true;
    if (g.fic_ignores.length && o.a(await o.membre(guild, id), g.fic_ignores)) return true;
  }
  return false;
}

// ---------- Les bans ----------
const prevus = new Map(); // bans faits par ce bot : serveur:membre -> d'où ils viennent
// info : { by, origine, reason, raison, preuves: { ch, msg, noms }, liens }
async function bannir(guild, userId, info) {
  const key = `${guild.id}:${userId}`;
  prevus.set(key, { ...info, at: Date.now() });
  try { await guild.members.ban(userId, { reason: info.reason }); } catch (e) { prevus.delete(key); throw e; }
}

const rafales = new Map(); // serveur:auteur -> { heures des bans, fiche de groupe }
function rafale(gid, by) {
  const key = `${gid}:${by}`, r = rafales.get(key) || { t: [], n: 0 }, now = Date.now();
  r.t = r.t.filter(x => now - x < MINUTE);
  if (!r.t.length) r.n = 0;
  r.t.push(now);
  rafales.set(key, r);
  return r;
}
const retouches = new Map();
// Une fiche de groupe n'est redessinée qu'après une pause : jamais une fois par ban.
function plusTard(guild, f) {
  const key = `${guild.id}:${f.n}`;
  if (retouches.has(key)) return;
  const t = setTimeout(() => { retouches.delete(key); redessine(guild, f).catch(e => console.error('[tribunal] fiche', e.message)); }, ATTENTE.groupe);
  t.unref?.();
  retouches.set(key, t);
}

const neuve = (guild, x) => data.ajoute(guild.id, 'fic', { state: 'attente', at: Date.now(), reason: '', proofs: [], ...x });
const traites = new Set();
async function surBan(ban) {
  const guild = ban.guild, user = ban.user, g = o.reg(guild.id), key = `${guild.id}:${user.id}`;
  const prevu = prevus.get(key);
  prevus.delete(key);
  if (!g.fic_on || !o.salon(guild, g.fic_salon) || traites.has(key)) return;
  traites.add(key);
  try {
    if (prevu && Date.now() - prevu.at < MINUTE) {
      // Un ban fait par ce bot : la fiche est déjà remplie et validée.
      const f = neuve(guild, { user: user.id, tag: user.username, by: prevu.by, how: 'tribunal', origine: prevu.origine, reason: prevu.raison, state: 'valide', judge: prevu.by, judgedAt: Date.now(), liens: prevu.liens });
      return await publier(guild, f, prevu.preuves);
    }
    const a = await auteur(guild, user.id);
    if (await ignore(guild, a)) return;
    const r = a.by ? rafale(guild.id, a.by) : null;
    if (r && r.t.length > RAFALE) {
      const m = { id: user.id, tag: user.username };
      if (r.n) {
        const f = data.trouve(guild.id, 'fic', r.n);
        if (f?.state === 'attente') { f.group.push(m); data.save(); return plusTard(guild, f); }
      }
      const f = neuve(guild, { user: user.id, tag: user.username, ...a, group: [m] });
      r.n = f.n;
      // Dans la file de la fiche : les bans suivants la redessinent une fois qu'elle est partie.
      await o.file(`fic:${guild.id}:${f.n}`, () => publier(guild, f));
      return plusTard(guild, f);
    }
    // Le délai ne court que si quelqu'un peut justifier : un ban fait seul par un bot (anti-raid), ou d'auteur inconnu, reste en place.
    const limite = g.fic_delai && a.by && !a.isBot;
    return await publier(guild, neuve(guild, { user: user.id, tag: user.username, ...a, due: limite ? Date.now() + g.fic_delai * MINUTE : null }));
  } finally { traites.delete(key); }
}

async function surDeban(ban) {
  const guild = ban.guild, id = ban.user.id;
  const l = data.liste(guild.id, 'fic').filter(f => f.user === id && !f.group && f.state === 'attente');
  if (!l.length) return;
  const e = await journal(guild, AuditLogEvent.MemberBanRemove, id);
  for (const f of l) {
    if (f.state !== 'attente') continue;
    Object.assign(f, { state: 'debanni', judge: e?.executorId || null, judgedAt: Date.now() }); data.save();
    await redessine(guild, f);
  }
}

async function debannir(guild, f, raison) {
  let ok = true;
  for (const id of f.group ? f.group.map(m => m.id) : [f.user]) {
    await guild.bans.remove(id, raison).catch(e => { if (e.code !== 10026) ok = false; }); // 10026 : déjà débanni
  }
  f.rate = !ok; data.save();
}

// Les délais : rappel à mi-temps, puis débannissement. Repris après un redémarrage, tout est dans les données.
async function echeances(guild, now = Date.now()) {
  const g = o.reg(guild.id);
  if (!g.fic_on) return;
  for (const f of data.liste(guild.id, 'fic')) {
    if (f.state !== 'attente' || !f.due || justifiee(f) || f.retard) continue;
    const ping = async text => {
      const p = kit.note(`${f.by && !f.isBot ? `<@${f.by}> ` : ''}${text} · [voir la fiche](${o.lien(guild, f.ch, f.msg)}).`);
      await o.salon(guild, f.ch)?.send({ ...p, allowedMentions: { parse: [], users: f.by && !f.isBot ? [f.by] : [] } }).catch(e => console.error('[tribunal] rappel', e.message));
    };
    if (now < f.due) {
      if (g.fic_rappel && !f.rappele && now >= (f.at + f.due) / 2) {
        f.rappele = true; data.save();
        await ping(`La fiche n° ${f.n} attend ${!f.reason && !f.proofs.length ? 'une raison et une preuve' : f.reason ? 'une preuve' : 'une raison'} avant ${kit.stamp(f.due, 't')}`);
      }
      continue;
    }
    // Très en retard (bot arrêté ou fiches coupées pendant des jours) : plus de débannissement surprise.
    if (g.fic_deban && now - f.due < RETARD_MAX) {
      // L'état d'abord : le débannissement déclenche guildBanRemove.
      Object.assign(f, { state: 'expire', judgedAt: now }); data.save();
      await debannir(guild, f, `Fiche n° ${f.n} non justifiée à temps`);
    } else {
      f.retard = true; data.save();
      await ping(`Le temps est dépassé pour la fiche n° ${f.n}`);
    }
    await redessine(guild, f);
  }
}

// ---------- Les boutons ----------
const peutRemplir = (i, f) => i.user.id === f.by || o.juge(i.client, i.guild, i.member);
function fiche(i, n) {
  const f = data.trouve(i.guild.id, 'fic', n);
  if (!f) run.refus('Cette fiche n’existe plus.');
  return f;
}
const clos = f => { if (!ouverte(f)) run.refus('Cette fiche est close.'); };
const remplir = (i, f) => { if (!peutRemplir(i, f)) run.refus('Seuls l’auteur du ban et les juges remplissent cette fiche.'); clos(f); };
function juger(i, f) {
  if (!o.juge(i.client, i.guild, i.member)) run.refus('Seuls les juges décident.');
  if (f.state !== 'attente') run.refus('Cette fiche est déjà jugée.');
  if (f.by === i.user.id && !o.reg(i.guild.id).fic_soi) run.refus('Un autre juge doit décider de ta propre fiche.');
}
const gerant = i => { if (o.rang(i.client, i.guild, i.member) < 2) run.refus('Seuls les gérants personnalisent les fiches.'); };

const champ = (id, label, value, max, long, need) => {
  const t = new TextInputBuilder().setCustomId(id).setStyle(long ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(Boolean(need)).setMaxLength(max);
  if (value) t.setValue(String(value).slice(0, max));
  return new LabelBuilder().setLabel(label).setTextInputComponent(t);
};
const formPreuve = f => new ModalBuilder().setCustomId(`fic:fpre:${f.n}`).setTitle(`Preuve, fiche n° ${f.n}`).addLabelComponents(
  new LabelBuilder().setLabel('Images ou vidéos').setFileUploadComponent(new FileUploadBuilder().setCustomId('fichiers').setMinValues(0).setMaxValues(Math.max(1, Math.min(10, pieces.MAX - f.proofs.length))).setRequired(false)),
  champ('lien', 'Ou un lien', '', 200),
);

async function ajouterPreuve(i, f) {
  const url = i.fields.getTextInputValue('lien').trim();
  if (url && !/^https?:\/\/[^\s()<>]{4,190}$/.test(url)) run.refus('Le lien doit commencer par https:// et tenir en 200 caractères.');
  const neufs = pieces.verifie(i.fields.getUploadedFiles('fichiers'), f.proofs.length + (url ? 1 : 0));
  if (!url && !neufs.length) run.refus('Ajoute un fichier ou un lien.');
  if (url && f.proofs.filter(p => p.url).length >= 5) run.refus('Cinq liens au plus.');
  await i.deferReply({ flags: 64 });
  const ajout = [...neufs.map(x => ({ name: x.name })), ...(url ? [{ url }] : [])];
  f.proofs.push(...ajout); data.save();
  if (!(await redessine(i.guild, f, neufs))) {
    f.proofs = f.proofs.filter(p => !ajout.includes(p)); data.save();
    return i.editReply(kit.note('Je n’ai pas pu ajouter la preuve à la fiche.', 'Vérifie que la fiche existe toujours et que je peux joindre des fichiers dans ce salon.'));
  }
  await annonce(i.guild, f);
  return i.editReply(kit.note('La preuve est ajoutée.'));
}

run.on('fic', async (i, [act, n]) => {
  if (act === 'look' || act === 'flook') gerant(i);
  const f = fiche(i, n);
  if (act === 'rai') { remplir(i, f); return i.showModal(new ModalBuilder().setCustomId(`fic:frai:${f.n}`).setTitle(`Raison, fiche n° ${f.n}`).addLabelComponents(champ('raison', 'Raison du ban', f.reason, 1000, true, true))); }
  if (act === 'pre') { remplir(i, f); if (f.proofs.length >= pieces.MAX) run.refus(`${pieces.MAX} preuves au plus.`); return i.showModal(formPreuve(f)); }
  if (act === 'frai') {
    remplir(i, f);
    const raison = i.fields.getTextInputValue('raison').trim().slice(0, 1000);
    if (!raison) run.refus('La raison est vide.');
    f.reason = raison; data.save();
    await i.deferUpdate();
    await redessine(i.guild, f);
    return annonce(i.guild, f);
  }
  if (act === 'fpre') { remplir(i, f); return ajouterPreuve(i, f); }
  if (act === 'ok' || act === 'no') {
    juger(i, f);
    if (act === 'ok' && !justifiee(f)) run.refus('Il manque une raison ou une preuve.');
    Object.assign(f, { state: act === 'ok' ? 'valide' : 'refuse', judge: i.user.id, judgedAt: Date.now() }); data.save();
    await i.deferUpdate();
    if (act === 'no' && o.reg(i.guild.id).fic_refus_deban) await debannir(i.guild, f, `Fiche n° ${f.n} non validée par ${i.user.username}`);
    return redessine(i.guild, f);
  }
  if (act === 'warn') {
    if (!o.juge(i.client, i.guild, i.member)) run.refus('Seuls les juges avertissent.');
    if (f.by === i.user.id) run.refus('Tu ne peux pas t’avertir.');
    if (!f.by || f.isBot) run.refus('Il n’y a personne à avertir sur cette fiche.');
    if (f.averti) run.refus('L’auteur a déjà été averti pour cette fiche.');
    const d = data.get(i.guild.id), l = (d.warns[f.by] ||= []);
    f.averti = true; l.push({ at: Date.now(), by: i.user.id, fiche: f.n }); data.save();
    await i.deferReply({ flags: 64 });
    const ok = await o.mp(i.client, f.by, `Tu as reçu un avertissement sur **${kit.clean(i.guild.name, 60)}** pour la fiche n° ${f.n}.`, `Avertissement ${l.length}. Pense à justifier tes bans.`);
    await redessine(i.guild, f);
    return i.editReply(kit.note(`<@${f.by}> est averti (${kit.plural(l.length, 'avertissement')}).`, ok ? null : 'Ses messages privés sont fermés : il n’a pas été prévenu.'));
  }
  if (act === 'look') {
    const g = o.reg(i.guild.id);
    return i.showModal(new ModalBuilder().setCustomId(`fic:flook:${f.n}`).setTitle('Personnaliser les fiches').addLabelComponents(
      champ('t_fiche', 'Titre', g.t_fiche, 80), champ('t_sous', 'Texte sous le titre', g.t_sous, 300, true), champ('t_image', 'Image (lien https://)', g.t_image, 500),
    ));
  }
  if (act === 'flook') {
    const erreurs = ['t_fiche', 't_sous', 't_image'].map(k => reglages.set(i.guild, k, i.fields.getTextInputValue(k))).filter(Boolean);
    return o.seul(i, erreurs[0] || 'C’est enregistré.', 'Les prochaines fiches suivent ces textes.');
  }
});

// ---------- La commande ----------
run.def('fiche', {
  cat: 'Bannissements', desc: 'Retrouver une fiche de ban', hidden: true,
  opts: [{ n: 'numero', t: 'int', d: 'Le numéro de la fiche', req: true, min: 1 }],
  run(ctx) {
    const f = data.trouve(ctx.guild.id, 'fic', ctx.args.numero);
    if (!f) run.refus('Il n’y a pas de fiche avec ce numéro.');
    if (ctx.user.id !== f.by && o.rang(ctx.client, ctx.guild, ctx.member) < 1 && !o.juge(ctx.client, ctx.guild, ctx.member)) run.refus('Cette fiche est réservée à l’équipe, aux juges et à son auteur.');
    return ctx.say(o.brut(kit.fiche({
      title: `Fiche n° ${f.n}`,
      parts: [`${membres(f)}\n-# Par ${auteurDe(f)} · ${origine(f)} · ${kit.stamp(f.at)}`, `**Raison :** ${f.reason ? kit.clean(f.reason, 600) : '*à remplir*'}\n**Preuve(s) :** ${f.proofs.length}`, etat(ctx.guild, f)],
      rows: f.msg ? [kit.buttons(kit.link(o.lien(ctx.guild, f.ch, f.msg), 'Voir la fiche'))] : [],
    }), f.reason && kit.clean(f.reason, 600)));
  },
});

module.exports = { voir, surBan, surDeban, echeances, bannir, rendu, justifiee, ATTENTE };
