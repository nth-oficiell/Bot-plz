// Le panneau de Shield : l'accueil dit l'état de chaque partie, puis on en règle une à la fois.
const { ChannelType } = require('discord.js');
const db = require('../utils/db');
const jg = require('../utils/joinguard');
const mots = require('../utils/mots');
const doux = require('../utils/raiddoux');
const captcha = require('../utils/captcha');
const lockdown = require('../utils/lockdown');
const protections = require('../utils/protections');
const trust = require('../utils/trust');
const { hasAccess } = require('../utils/perms');
const MODS = require('../settings/modules');
const { FLAGS, PUNISHMENTS } = require('../settings/protections');
const { thresholdLabel, sanctionLabel, parseDuration, durationInput, SANCTIONS } = require('../utils/ui');
const { fiche, note, quiet, menu, btn, buttons, roles, channels, users, form, plural } = require('../utils/kit');

const TEXT = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const onOff = (on) => (on ? 'activé' : 'désactivé');
const back = (uid) => btn(`panel:home:${uid}`, 'Retour');
const toggle = (id, on) => btn(id, on ? 'Désactiver' : 'Activer');
const KICK = { kick: 'Expulsion', ban: 'Bannissement' };

// Coupé entre deux mots : coupé au milieu, le dernier s’affichait en clair.
function hidden(words) {
  let out = '', n = 0;
  for (const w of words) {
    const next = `${out}${n ? ', ' : ''}||${w}||`;
    if (next.length > 2500) return `${out} et ${words.length - n} autres`;
    out = next; n++;
  }
  return out;
}

// ---------- Les parties ----------
// state : une ligne pour l'accueil. view : la fiche. do : les actions de la fiche (renvoie une phrase à montrer, ou rien).
const SECTIONS = {
  secur: {
    label: 'Sécurités du serveur', hint: 'Bots ajoutés, salons, rôles, bans, webhooks, liens', owner: true,
    state: (g) => { const s = protections.read(g.id), on = FLAGS.filter(([k]) => s.flags[k]).length + (s.antiscam ? 1 : 0) + (s.antilink !== 'off' ? 1 : 0); return `${on} allumées sur ${FLAGS.length + 2}`; },
    view: (g, uid) => require('./protections').view(g, uid),
  },
  spam: {
    label: 'Anti-spam', hint: 'Flood, messages répétés, mentions, caractères',
    state: (g) => { const l = Object.values(db.guild(g.id).modules); return `${l.filter((m) => m.enabled).length} modules allumés sur ${Object.keys(MODS).length}`; },
    view: (g, uid) => fiche({
      title: 'Anti-spam', sub: 'Le message est effacé et son auteur est sanctionné.', side: back(uid),
      parts: [Object.entries(MODS).map(([id, d]) => { const m = db.guild(g.id).modules[id]; return `**${d.label} :** ${m.enabled ? `${thresholdLabel(m)}, ${sanctionLabel(m.punishment).toLowerCase()}` : 'désactivé'}`; }).join('\n')],
      rows: [menu(`panel:mod:${uid}`, 'Choisis un module à régler', Object.entries(MODS).map(([id, d]) => [id, d.label, d.desc]))],
    }),
  },
  mots: {
    label: 'Mots interdits', hint: 'Effacés, puis exclusions de plus en plus longues', owner: true,
    state: (g) => { const n = mots.words(g.id).length; return n ? plural(n, 'mot') : 'aucun'; },
    view(g, uid) {
      const l = mots.words(g.id);
      return fiche({
        title: 'Mots interdits', side: back(uid),
        parts: [
          { text: `**Mots (${l.length}) :** ${l.length ? hidden(l) : '*aucun*'}`, side: btn(`panel:motadd:${uid}`, 'Ajouter') },
          `**Sanctions sur 24 h**\n${mots.TIERS.map(([, t], n) => `${n + 1}. ${t}`).join('\n')}\n-# Le staff et les personnes de confiance ne sont pas concernés.`,
        ],
        rows: l.length ? [menu(`panel:motdel:${uid}`, 'Retirer des mots', l.slice(0, 25).map((w) => [w, w]), null, { max: 25 }), buttons(btn(`panel:motvide:${uid}`, 'Tout retirer'))] : [],
      });
    },
  },
  arrivees: {
    label: 'Arrivées', hint: 'Comptes trop récents et vagues de membres', owner: true,
    state: (g) => { const c = jg.config(g.id), l = [c.minAgeDays && `comptes de moins de ${plural(c.minAgeDays, 'jour')} refusés`, c.vague && 'vagues surveillées'].filter(Boolean); return c.enabled && l.length ? l.join(', ') : 'désactivé'; },
    view(g, uid) {
      const c = jg.config(g.id);
      return fiche({
        title: 'Arrivées', side: back(uid),
        parts: [
          { text: `**État :** ${onOff(c.enabled)}`, side: toggle(`panel:jgon:${uid}`, c.enabled) },
          { text: `**Âge minimum du compte :** ${c.minAgeDays ? plural(c.minAgeDays, 'jour') : '*aucun*'}\n-# Un compte plus récent est refusé, avec un message privé pour lui expliquer.`, side: btn(`panel:jgage:${uid}`, 'Modifier') },
          { text: `**Vagues :** ${c.vague ? `${c.massCount} membres en ${c.massSeconds} s, protection pendant ${c.raidMinutes} min` : 'pas surveillées'}`, side: btn(`panel:jgvague:${uid}`, 'Modifier') },
        ],
        rows: [menu(`panel:jgact:${uid}`, 'Sanction', Object.entries(KICK).map(([k, l]) => [k, `Sanction : ${l}`]), c.action)],
      });
    },
  },
  doux: {
    label: 'Mode raid doux', hint: 'Ralentit tout pendant une vague, sans expulser personne', owner: true,
    state: (g) => { const r = doux.config(g.id); return r.active ? 'en cours' : onOff(r.on); },
    view(g, uid) {
      const r = doux.config(g.id);
      return fiche({
        title: 'Mode raid doux', side: back(uid),
        sub: 'Pendant une vague d’arrivées, les salons ralentissent et les nouveaux attendent. Personne n’est expulsé.',
        parts: [
          { text: `**État :** ${onOff(r.on)}${r.active ? `\n**Raid en cours :** fin <t:${Math.floor(r.active.until / 1000)}:R>, ${plural(r.active.held.length, 'membre')} en attente` : ''}`, side: toggle(`panel:rdon:${uid}`, r.on) },
          { text: `**Départ :** ${r.joins} arrivées en ${r.seconds} s\n**Durée :** ${r.minutes} min\n**Salons :** un message toutes les ${r.slow} s`, side: btn(`panel:rdedit:${uid}`, 'Modifier') },
        ],
        rows: r.active ? [buttons(btn(`panel:rdstop:${uid}`, 'Arrêter maintenant'))] : [],
      });
    },
  },
  captcha: {
    label: 'Vérification par image', hint: 'Un code à recopier pour accéder au serveur', owner: true,
    state: (g) => { const c = captcha.config(g.id); return c ? `dans <#${c.channel}>, donne <@&${c.role}>` : 'pas installée'; },
    view(g, uid) {
      const c = captcha.config(g.id), d = draft(g.id, uid);
      return fiche({
        title: 'Vérification par image', side: back(uid),
        sub: 'Le membre clique sur un bouton, recopie le code de l’image et reçoit un rôle.',
        parts: [
          { text: `**En place :** ${c ? `dans <#${c.channel}>, donne <@&${c.role}>` : '*pas encore*'}`, side: c ? btn(`panel:capdel:${uid}`, 'Retirer') : null },
          { text: '**Installer le message**\n-# Choisis le rôle et le salon, puis envoie.', rows: [
            roles(`panel:caprole:${uid}`, 'Rôle donné après la vérification', g.roles.cache.has(d.role) ? d.role : null),
            channels(`panel:capsalon:${uid}`, 'Salon du message', g.channels.cache.has(d.channel) ? d.channel : null, { types: TEXT }),
            buttons(btn(`panel:capsend:${uid}`, 'Envoyer le message', !d.role || !d.channel)),
          ] },
        ],
      });
    },
  },
  confiance: {
    label: 'Personnes de confiance', hint: 'Jamais sanctionnées par les protections', owner: true,
    state: (g) => { const n = trust.list(g.id).length; return n ? plural(n, 'personne') : 'aucune'; },
    view(g, uid) {
      const l = trust.list(g.id);
      return fiche({
        title: 'Personnes de confiance', side: back(uid),
        sub: 'Le propriétaire du serveur, les owners du bot et les autres bots Glow le sont toujours.',
        parts: [l.length ? [...l.slice(0, 25).map(([id, mods]) => `<@${id}> : ${mods}`), ...(l.length > 25 ? [`-# Et ${l.length - 25} autres : \`${require('../utils/botconfig').prefix()}bypass remove @membre\` pour en retirer.`] : [])].join('\n') : '*Personne pour le moment.*'],
        rows: [
          users(`panel:tradd:${uid}`, 'Ajouter quelqu’un', null, { max: 10 }),
          l.length && menu(`panel:trdel:${uid}`, 'Retirer quelqu’un', l.slice(0, 25).map(([id, mods]) => [id, g.members.cache.get(id)?.displayName || id, mods]), null, { max: Math.min(25, l.length) }),
        ],
      });
    },
  },
  salons: {
    label: 'Bloquer les salons', hint: 'Plus personne n’écrit, sauf le staff', owner: true,
    state: (g) => (lockdown.active(g.id) ? 'bloqués' : 'ouverts'),
    view: (g, uid) => fiche({
      title: 'Bloquer les salons', side: back(uid),
      sub: 'Plus personne n’écrit, sauf ceux qui ont une permission à eux. Tout est remis comme avant à la réouverture.',
      parts: [{ text: `**Salons :** ${lockdown.active(g.id) ? 'bloqués' : 'ouverts'}`, side: btn(`panel:lock:${uid}`, lockdown.active(g.id) ? 'Tout rouvrir' : 'Tout bloquer') }],
    }),
  },
  logs: {
    label: 'Salon de logs', hint: 'Où Shield raconte ce qu’il fait', owner: true,
    state: (g) => logs(g) || 'à choisir',
    view: (g, uid) => fiche({
      title: 'Salon de logs', side: back(uid),
      parts: [`**Salon :** ${logs(g) || '*à choisir*'}`],
      rows: [channels(`panel:log:${uid}`, 'Choisis le salon de logs', g.channels.cache.has(db.guild(g.id).logChannel) ? db.guild(g.id).logChannel : null, { types: TEXT })],
    }),
  },
};
const logs = (g) => { const id = db.guild(g.id).logChannel; return id && g.channels.cache.has(id) ? `<#${id}>` : null; };

// Le rôle et le salon choisis avant d'envoyer la vérification.
const drafts = new Map();
function draft(gid, uid) {
  const k = `${gid}:${uid}`;
  if (!drafts.has(k)) { if (drafts.size > 500) drafts.clear(); const c = captcha.config(gid); drafts.set(k, { role: c?.role || null, channel: c?.channel || null }); }
  return drafts.get(k);
}

function home(g, uid, said) {
  const s = protections.read(g.id), line = (k) => `**${SECTIONS[k].label} :** ${SECTIONS[k].state(g)}`;
  return fiche({
    title: 'Protection du serveur', sub: said,
    parts: [
      ['secur', 'spam', 'mots', 'arrivees', 'doux', 'captcha'].map(line).join('\n'),
      [`**Punition :** ${PUNISHMENTS[s.punition]}`, `**Serveur :** ${s.locked ? 'verrouillé, les nouveaux membres sont expulsés' : 'ouvert'}`, `**Salons :** ${SECTIONS.salons.state(g)}`, line('confiance'), line('logs')].join('\n'),
    ],
    rows: [menu(`panel:go:${uid}`, 'Choisis ce que tu veux régler', Object.entries(SECTIONS).map(([k, x]) => [k, x.label, x.hint]))],
  });
}

function moduleView(g, uid, id) {
  const d = MODS[id], m = db.guild(g.id).modules[id];
  return fiche({
    title: d.label, sub: d.desc, side: btn(`panel:spam:${uid}`, 'Retour'),
    parts: [
      { text: `**État :** ${onOff(m.enabled)}`, side: toggle(`panel:tog:${uid}:${id}`, m.enabled) },
      { text: `**Seuil :** ${thresholdLabel(m)}`, side: btn(`panel:thr:${uid}:${id}`, 'Modifier') },
      `**Sanction :** ${sanctionLabel(m.punishment)}${d.solo ? '' : '\n-# Ce module ne sanctionne jamais seul : il faut un deuxième signal.'}`,
    ],
    rows: [menu(`panel:pun:${uid}:${id}`, 'Sanction', Object.entries(SANCTIONS).map(([k, l]) => [k, l, k === 'mute' ? 'Exclusion temporaire, la durée est demandée' : undefined]), m.punishment.type),
      m.punishment.type === 'mute' && buttons(btn(`panel:durer:${uid}:${id}`, 'Changer la durée'))],
  });
}
const duration = (id, uid, m) => form(`panel:dur:${uid}:${id}`, `Exclusion, ${MODS[id].label}`, [{ id: 'v', label: 'Durée', hint: 'Par exemple : 30m, 1h, 2d (28 jours au plus)', value: m.punishment.type === 'mute' ? durationInput(m.punishment.duration) : '1h', need: true, max: 10 }]);
const number = (i, k, [lo, hi]) => { const n = Number(i.fields.getTextInputValue(k).trim()); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
const range = ([lo, hi]) => `Entre ${lo} et ${hi}`;

// Chaque action renvoie la fiche à montrer, { say } pour une phrase à part, ou rien si elle a déjà répondu (fenêtre).
const ACTIONS = {
  home: (i, g, uid) => home(g, uid),
  go: (i, g, uid) => SECTIONS[i.values[0]].view(g, uid),
  spam: (i, g, uid) => SECTIONS.spam.view(g, uid),
  mod: (i, g, uid) => moduleView(g, uid, i.values[0]),
  sel: (i, g, uid) => moduleView(g, uid, i.values[0]), // panneaux ouverts avant la mise à jour
  tog(i, g, uid, id) { const m = db.guild(g.id).modules[id]; m.enabled = !m.enabled; db.save(); return moduleView(g, uid, id); },
  thr(i, g, uid, id) {
    const m = db.guild(g.id).modules[id];
    i.showModal(form(`panel:thrm:${uid}:${id}`, `Seuil, ${MODS[id].label}`, [
      { id: 'count', label: m.seconds == null ? 'Nombre de répétitions' : 'Nombre de messages', hint: range([2, id === 'chars' ? 500 : 100]), value: String(m.count), need: true, max: 3 },
      ...(m.seconds == null ? [] : [{ id: 'seconds', label: 'En combien de secondes', hint: range([1, 3600]), value: String(m.seconds), need: true, max: 4 }]),
    ]));
  },
  thrm(i, g, uid, id) {
    const m = db.guild(g.id).modules[id], max = id === 'chars' ? 500 : 100;
    const count = number(i, 'count', [2, max]), seconds = m.seconds == null ? null : number(i, 'seconds', [1, 3600]);
    if (count === null || (m.seconds != null && seconds === null)) return { say: `Donne un nombre entre 2 et ${max}${m.seconds == null ? '' : ', et des secondes entre 1 et 3600'}.` };
    m.count = count;
    if (seconds !== null) m.seconds = seconds;
    db.save();
    return moduleView(g, uid, id);
  },
  pun(i, g, uid, id) {
    const m = db.guild(g.id).modules[id], type = i.values[0];
    if (!SANCTIONS[type]) return moduleView(g, uid, id);
    if (type === 'mute') return void i.showModal(duration(id, uid, m));
    m.punishment = { type };
    db.save();
    return moduleView(g, uid, id);
  },
  durer: (i, g, uid, id) => void i.showModal(duration(id, uid, db.guild(g.id).modules[id])),
  dur(i, g, uid, id) {
    const ms = parseDuration(i.fields.getTextInputValue('v'));
    if (!ms) return { say: 'Cette durée ne va pas. Exemples : 30m, 1h, 2d (28 jours au plus).' };
    db.guild(g.id).modules[id].punishment = { type: 'mute', duration: ms };
    db.save();
    return moduleView(g, uid, id);
  },
};
// Réservées aux owners du bot, comme les commandes des protections.
const OWNER = {
  log(i, g, uid) { db.guild(g.id).logChannel = i.values[0] || null; db.save(); return SECTIONS.logs.view(g, uid); },
  motadd: (i, g, uid) => void i.showModal(form(`panel:motok:${uid}`, 'Mots interdits', [{ id: 'v', label: 'Mots à ajouter', hint: 'Séparés par des virgules', long: true, need: true, max: 1500 }])),
  motok(i, g, uid) { mots.add(g.id, i.fields.getTextInputValue('v')); return SECTIONS.mots.view(g, uid); },
  motdel(i, g, uid) { mots.remove(g.id, i.values.join(',')); return SECTIONS.mots.view(g, uid); },
  motvide(i, g, uid) { mots.empty(g.id); return SECTIONS.mots.view(g, uid); },
  jgon(i, g, uid) { const c = jg.config(g.id); jg.setConfig(g.id, { enabled: !c.enabled, ...(!c.enabled && !c.minAgeDays ? { vague: true } : {}) }); return SECTIONS.arrivees.view(g, uid); },
  jgact(i, g, uid) { jg.setConfig(g.id, { action: i.values[0] }); return SECTIONS.arrivees.view(g, uid); },
  jgage: (i, g, uid) => void i.showModal(form(`panel:jgageok:${uid}`, 'Âge minimum du compte', [{ id: 'v', label: 'Nombre de jours', hint: `${range(jg.LIMITS.minAgeDays)}, 0 pour n’en demander aucun`, value: String(jg.config(g.id).minAgeDays), need: true, max: 3 }])),
  jgageok(i, g, uid) { const n = number(i, 'v', jg.LIMITS.minAgeDays); if (n === null) return { say: 'Donne un nombre de jours entre 0 et 365.' }; jg.setAge(g.id, n); return SECTIONS.arrivees.view(g, uid); },
  jgvague(i, g, uid) {
    const c = jg.config(g.id), L = jg.LIMITS;
    i.showModal(form(`panel:jgvagueok:${uid}`, 'Vagues d’arrivées', [
      { id: 'massCount', label: 'Nombre de membres', hint: `${range(L.massCount)}, 0 pour ne plus surveiller`, value: String(c.vague ? c.massCount : 0), need: true, max: 3 },
      { id: 'massSeconds', label: 'En combien de secondes', hint: range(L.massSeconds), value: String(c.massSeconds), need: true, max: 3 },
      { id: 'raidMinutes', label: 'Minutes de protection après une vague', hint: range(L.raidMinutes), value: String(c.raidMinutes), need: true, max: 2 },
    ]));
  },
  jgvagueok(i, g, uid) {
    if (i.fields.getTextInputValue('massCount').trim() === '0') { jg.setConfig(g.id, { vague: false }); return SECTIONS.arrivees.view(g, uid); }
    const v = Object.fromEntries(['massCount', 'massSeconds', 'raidMinutes'].map((k) => [k, number(i, k, jg.LIMITS[k])]));
    if (Object.values(v).includes(null)) return { say: `Membres de ${jg.LIMITS.massCount.join(' à ')}, secondes de ${jg.LIMITS.massSeconds.join(' à ')}, minutes de ${jg.LIMITS.raidMinutes.join(' à ')}.` };
    jg.setConfig(g.id, { ...v, vague: true });
    return SECTIONS.arrivees.view(g, uid);
  },
  rdon(i, g, uid) { doux.set(g.id, { on: !doux.config(g.id).on }); return SECTIONS.doux.view(g, uid); },
  rdedit(i, g, uid) {
    const r = doux.config(g.id), names = { joins: 'Nombre d’arrivées', seconds: 'En combien de secondes', minutes: 'Durée en minutes', slow: 'Secondes entre deux messages' };
    i.showModal(form(`panel:rdok:${uid}`, 'Mode raid doux', Object.entries(names).map(([k, label]) => ({ id: k, label, hint: range(doux.LIMITS[k]), value: String(r[k]), need: true, max: 3 }))));
  },
  rdok(i, g, uid) { doux.set(g.id, Object.fromEntries(Object.keys(doux.LIMITS).map((k) => [k, i.fields.getTextInputValue(k)]))); return SECTIONS.doux.view(g, uid); },
  async rdstop(i, g, uid) { await i.deferUpdate(); await doux.stop(i.client, g.id); return SECTIONS.doux.view(g, uid); },
  caprole(i, g, uid) {
    const role = g.roles.cache.get(i.values[0]), why = role && captcha.problem(g, i.member, role);
    if (why) return { say: why };
    draft(g.id, uid).role = role?.id || null;
    return SECTIONS.captcha.view(g, uid);
  },
  capsalon(i, g, uid) { draft(g.id, uid).channel = i.values[0] || null; return SECTIONS.captcha.view(g, uid); },
  async capsend(i, g, uid) {
    const d = draft(g.id, uid), role = g.roles.cache.get(d.role), channel = g.channels.cache.get(d.channel);
    if (!role || !channel) return { say: 'Choisis d’abord un rôle et un salon.' };
    await i.deferUpdate();
    const said = await captcha.install(g, i.member, role, channel);
    return captcha.config(g.id)?.channel === channel.id && captcha.config(g.id).role === role.id ? SECTIONS.captcha.view(g, uid) : { say: said };
  },
  async capdel(i, g, uid) { await i.deferUpdate(); await captcha.remove(g); drafts.delete(`${g.id}:${uid}`); return SECTIONS.captcha.view(g, uid); },
  tradd(i, g, uid) { for (const id of i.values) trust.add(g.id, id); return SECTIONS.confiance.view(g, uid); },
  trdel(i, g, uid) { for (const id of i.values) trust.remove(g.id, id); return SECTIONS.confiance.view(g, uid); },
  async lock(i, g, uid) {
    await i.deferUpdate();
    const said = await lockdown.run(g, !lockdown.active(g.id), i.user.tag);
    await i.editReply(SECTIONS.salons.view(g, uid));
    return { say: said };
  },
};
const isOwner = (i) => hasAccess('owner', i.member) || Boolean(i.client.commandGranted?.(i, 'secur'));

module.exports = {
  name: 'panel',
  description: 'Le panneau de Shield : toutes les protections au même endroit',
  access: 'protection',
  args: [],
  SECTIONS, home,
  async run(ctx) { return ctx.reply(home(ctx.guild, ctx.user.id)); },

  handler: {
    ns: 'panel',
    async handle(i, [action, uid, id]) {
      const say = (text) => (i.replied || i.deferred ? i.followUp(quiet(note(text))) : i.reply(quiet(note(text))));
      if (i.user.id !== uid) return say('Ce panneau n’est pas à toi : lance la commande toi-même.');
      const wanted = action === 'go' ? SECTIONS[i.values[0]]?.owner : OWNER[action];
      if (wanted && !isOwner(i)) return say('Cette partie est réservée aux owners du bot.');
      const run = ACTIONS[action] || OWNER[action] || ACTIONS.home;
      if (id && !MODS[id]) return i.update(home(i.guild, uid));
      const out = await run(i, i.guild, uid, id);
      if (!out) return;
      if (out.say) return say(out.say);
      if (i.deferred || i.replied) return i.editReply(out);
      return i.isModalSubmit() && !i.isFromMessage() ? i.reply(out) : i.update(out);
    },
  },
};
