// /auto : une partie lancée toute seule à intervalle choisi. Mêmes réglages que « Parties » dans /config.
const { ChannelType } = require('discord.js');
const kit = require('./kit');
const run = require('./run');
const reglages = require('./reglages');
const partie = require('./partie');

const MAX = 1440; // minutes : une fois par jour
const RYTHMES = [5, 10, 15, 20, 30, 45, 60, 120, 180, 240, 360, 720, MAX];
const QUAND = {
  toujours: ['Toujours', 'À chaque fois, même si personne ne parle', 0, 1],
  vivant: ['Si quelqu’un a écrit', 'Au moins un message depuis la dernière partie', 1, 1],
  discute: ['Si ça discute', 'Au moins 5 messages de 2 personnes depuis la dernière partie', 5, 2],
};
const nom = min => {
  const h = Math.floor(min / 60), m = min % 60;
  if (min === MAX) return 'une fois par jour';
  if (!h) return min === 1 ? 'toutes les minutes' : `toutes les ${min} minutes`;
  return m ? `toutes les ${h} h ${String(m).padStart(2, '0')}` : h === 1 ? 'toutes les heures' : `toutes les ${h} heures`;
};
const fixe = g => g.min >= g.max; // sinon, l'attente est tirée au hasard entre les deux
const rythme = g => (fixe(g) ? nom(g.min) : `au hasard, entre ${g.min} et ${g.max} minutes`);
const quand = g => Object.keys(QUAND).find(k => QUAND[k][2] === g.messages && (!g.messages || QUAND[k][3] === g.personnes));
const maj = s => s.charAt(0).toUpperCase() + s.slice(1);

// Une partie toutes les `min` minutes. Le bot ne demande alors plus que le salon discute, sauf si c'est choisi ensuite.
function regler(guild, min, set = (k, v) => reglages.set(guild, k, v)) {
  const g = reglages.get(guild.id), avant = fixe(g);
  set('min', min); set('max', min);
  if (!avant && quand(g) === 'discute') { set('messages', 0); set('personnes', 1); }
  if (!g.on) set('on', true);
}
function minutes(sec) {
  const min = Math.round(sec / 60);
  if (min < 1 || min > MAX) run.refus('Choisis entre 1 minute et 24 heures.', 'Exemples : 30m, 2h, 1h30.');
  return min;
}

// Où en est un salon : « prochaine partie dans 12 minutes ».
function etat(guild, cid) {
  const g = reglages.get(guild.id), now = partie.horloge.now(), channel = guild.channels.cache.get(cid);
  if (!channel) return 'salon supprimé';
  const r = partie.rythme.get(cid), lack = partie.missing(channel);
  if (partie.parties.has(cid)) return 'partie en cours';
  if (!g.on) return 'parties automatiques coupées';
  if (lack.length) return `il me manque : ${lack.join(', ')}`;
  if (partie.endormi(g, r)) return 'en pause, la prochaine partie arrive dès que quelqu’un écrit';
  if (r?.next > now) return `prochaine partie ${kit.stamp(r.next, 'R')}`;
  if (g.messages && !((r?.msgs || 0) >= g.messages)) return `en attente de messages (${r?.msgs || 0}/${g.messages})`;
  return partie.silent(g, now) ? 'heures de silence' : 'bientôt';
}

function panneau(guild, by, said) {
  const g = reglages.get(guild.id), q = quand(g), salons = g.salons.slice(0, 10), now = partie.horloge.now();
  return kit.fiche({
    title: 'Parties automatiques', sub: g.on ? 'Une partie se lance toute seule dans les salons choisis.' : 'En pause : aucune partie ne se lance toute seule.',
    parts: [
      [
        `**Rythme :** ${rythme(g)}`,
        `**Quand :** ${q ? QUAND[q][1].charAt(0).toLowerCase() + QUAND[q][1].slice(1) : `au moins ${kit.plural(g.messages, 'message')} de ${kit.plural(g.personnes, 'personne')} depuis la dernière partie`}`,
        g.on && !g.messages && g.pause ? `-# Après ${kit.plural(g.pause, 'partie')} sans aucun message, le bot attend que quelqu’un écrive.` : null,
        g.on && partie.silent(g, now) ? '-# Heures de silence en ce moment : aucune partie.' : null,
      ].filter(Boolean).join('\n'),
      salons.map(cid => `<#${cid}> : ${etat(guild, cid)}`).join('\n') || 'Choisis au moins un salon.',
      said || null,
    ],
    rows: [
      kit.menu(`auto:rythme:${by}`, 'Une partie toutes les…', [...RYTHMES.map(n => [n, maj(nom(n))]), ['hasard', 'Au hasard', 'Entre 5 et 10 minutes'], ['autre', 'Une autre durée…']], !fixe(g) ? (g.min === 5 && g.max === 10 ? 'hasard' : null) : g.min),
      kit.menu(`auto:quand:${by}`, 'Quand lancer la partie', Object.entries(QUAND).map(([k, [label, desc]]) => [k, label, desc]), q),
      kit.channels(`auto:salons:${by}`, 'Choisis les salons', g.salons, { max: 10, types: [ChannelType.GuildText, ChannelType.GuildAnnouncement] }),
      kit.buttons(kit.btn(`auto:on:${by}`, g.on ? 'Mettre en pause' : 'Activer'), kit.btn(`auto:jouer:${by}`, 'Lancer une partie maintenant', !salons.length)),
    ],
  });
}

run.def('auto', {
  cat: 'Réglages', desc: 'Lancer une partie toute seule à intervalle régulier', level: 'gerant', alias: ['rythme', 'intervalle'], hidden: true,
  opts: [{ n: 'rythme', t: 'time', d: 'Le temps entre deux parties, par exemple 30m ou 2h' }],
  run(ctx) {
    const { guild, channel } = ctx, g = reglages.get(guild.id);
    let said = null;
    if (ctx.args.rythme) {
      regler(guild, minutes(ctx.args.rythme));
      // Aucun salon choisi : celui où la commande est tapée.
      if (!g.salons.some(id => guild.channels.cache.has(id))) { reglages.set(guild, 'salons', [channel.id]); said = `J’ai choisi ce salon : <#${channel.id}>.`; }
    }
    partie.prevoir(guild);
    return ctx.say(panneau(guild, ctx.user.id, said));
  },
});
run.on('auto', async (i, [act, by]) => {
  run.mine(i, by);
  if (!run.allowed(run.C.auto, { i, client: i.client, guild: i.guild, member: i.member, user: i.user })) run.refus('Tu n’as plus accès aux réglages du bot.');
  const { guild } = i, g = reglages.get(guild.id), v = i.values?.[0];
  if (act === 'jouer') {
    const salons = g.salons.map(id => guild.channels.cache.get(id)).filter(Boolean), ou = salons.find(ch => ch.id === i.channel?.id) || salons[0];
    if (!ou) run.refus('Choisis d’abord un salon.');
    await i.deferUpdate();
    const error = await partie.start(ou);
    return i.editReply(panneau(guild, by, error || `Partie lancée dans <#${ou.id}>.`));
  }
  if (act === 'rythme' && v === 'autre') return i.showModal(kit.form(`auto:form:${by}`, 'Une partie toutes les…', [{ id: 'v', label: 'Durée', hint: 'Exemples : 25m, 2h, 1h30', need: true, max: 10 }]));
  if (act === 'rythme' && v === 'hasard') { reglages.set(guild, 'min', 5); reglages.set(guild, 'max', 10); }
  else if (act === 'rythme') regler(guild, Number(v));
  else if (act === 'form') {
    const sec = run.seconds(i.fields.getTextInputValue('v'));
    if (!sec) run.refus('Durée non comprise.', 'Exemples : 25m, 2h, 1h30.');
    regler(guild, minutes(sec));
  } else if (act === 'quand') { reglages.set(guild, 'messages', QUAND[v][2]); reglages.set(guild, 'personnes', QUAND[v][3]); }
  else if (act === 'salons') reglages.set(guild, 'salons', i.values);
  else if (act === 'on') reglages.set(guild, 'on', !g.on);
  partie.prevoir(guild);
  return i.update(panneau(guild, by));
});

module.exports = { RYTHMES, nom, rythme, regler, etat, panneau };
