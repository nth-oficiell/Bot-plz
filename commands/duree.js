const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { data, save } = require('../utils/db');
const { text, sep, ts, v2, v2e } = require('../utils/ui');
const { addMonths } = require('../utils/dates');
const G = require('../utils/gifts');
const runner = require('../utils/runner');

const DAY = 24 * 3600 * 1000, YEARS = 10;
// Owners, ou rôle du staff s'il est choisi. « Gérer le serveur » ne suffit pas : un client l'a sur son propre serveur.
const allowed = i => config.ownerIds.includes(i.user.id) || Boolean(config.staffRoleId && i.member?.roles?.cache?.has(config.staffRoleId));
const left = s => { const m = Math.max(0, Math.floor((s.expiresAt - Date.now()) / 60000)); return m >= 2880 ? `${Math.floor(m / 1440)} j` : m >= 60 ? `${Math.floor(m / 60)} h` : `${m} min`; };

module.exports = {
  data: new SlashCommandBuilder()
    .setName('duree')
    .setDescription('Changer la durée d’un bot client (staff)')
    .addIntegerOption(o => o.setName('id').setDescription('Numéro du bot').setRequired(true).setAutocomplete(true))
    .addStringOption(o => o.setName('action').setDescription('Ce que tu veux faire').setRequired(true).addChoices(
      { name: 'Ajouter du temps', value: 'add' },
      { name: 'Retirer du temps', value: 'remove' },
      { name: 'Fixer le temps restant (à partir de maintenant)', value: 'set' },
    ))
    .addStringOption(o => o.setName('temps').setDescription('Durée : 1h, 1j, 7j, 1 mois, 1 an…').setRequired(true).setAutocomplete(true).setMaxLength(20))
    .addStringOption(o => o.setName('raison').setDescription('Raison, montrée au client').setMaxLength(300)),

  autocomplete: i => {
    if (!allowed(i)) return i.respond([]);
    const f = i.options.getFocused(true), q = String(f.value).toLowerCase();
    if (f.name === 'temps') return i.respond(G.durationChoices(f.value));
    return i.respond(data.subs
      .filter(s => `${s.id} ${s.name ?? ''} ${s.product} ${s.ownerId}`.toLowerCase().includes(q))
      .slice(0, 25)
      .map(s => ({ name: `${s.id}) ${s.name ?? 'Non setup'} - ${s.product} - ${s.expired ? 'expiré' : left(s)}`.slice(0, 100), value: s.id })));
  },

  execute: async i => {
    const no = m => i.reply(v2e([text(m)]));
    if (!allowed(i)) return no('Cette commande est réservée au staff.');
    const s = data.subs.find(x => x.id === i.options.getInteger('id'));
    if (!s) return no('Bot introuvable.');
    const raw = i.options.getString('temps'), dur = G.parseDuration(raw), action = i.options.getString('action');
    if (!dur) return no(`Durée \`${raw}\` illisible. Exemples : \`1h\`, \`2j\`, \`1 semaine\`, \`3 mois\`, \`1 an\` (de 10 minutes à 5 ans).`);
    const now = Date.now(), old = Number(s.expiresAt) || now, ended = Boolean(s.expired) || old <= now;
    if (ended && action === 'remove') return no('Ce bot a déjà expiré : il n’y a plus de temps à retirer.');
    const from = action === 'set' ? now : Math.max(old, now), way = action === 'remove' ? -1 : 1;
    const end = dur.months ? addMonths(from, way * dur.months) : from + way * dur.ms;
    // Un bot qui expire perd son token : on ne l'arrête jamais par une simple erreur de durée.
    if (end <= now) return no(`Impossible de retirer **${dur.label}** : il ne reste que **${left(s)}** à ce bot. Pour l’arrêter tout de suite, utilise \`/suspend\`.`);
    if (end > now + YEARS * 366 * DAY) return no(`${YEARS} ans maximum.`);

    s.expiresAt = end;
    s.expired = false;
    // Les rappels de fin repartent avec la nouvelle date ; celui qui serait envoyé tout de suite est remplacé par le MP ci-dessous.
    s.reminded3 = end - now <= 7 * DAY;
    s.reminded1 = end - now <= DAY;
    save();
    runner.writeConfig(s);

    const what = { add: `**${dur.label}** ajouté`, remove: `**${dur.label}** retiré`, set: `Temps restant fixé à **${dur.label}**` }[action];
    const reason = (i.options.getString('raison') || '').trim();
    const why = reason ? `\n**Raison :** ${reason}` : '';
    // Bot expiré : il repart s'il a encore son token, sinon son propriétaire doit le remettre.
    const back = ended && s.token && !s.disabled && !s.suspended;
    const note = !ended ? '' : back ? '\nIl redémarre.' : !s.token ? '\nIl avait expiré : son token a été effacé, son propriétaire doit le remettre avec `/changetoken`.' : '';
    await i.reply(v2e([
      text('## Durée modifiée'),
      sep(),
      text(`**${s.name ?? 'Non setup'}** n°${s.id} (${s.product})\nPropriétaire : <@${s.ownerId}> (\`${s.ownerId}\`)\n\n${what}.\n**Avant :** <t:${ts(old)}:f>\n**Maintenant :** <t:${ts(end)}:f> (<t:${ts(end)}:R>)${why}${note}${s.suspended ? '\nIl reste suspendu : `/unsuspend` pour le relancer.' : ''}`),
    ]));

    const line = `Durée du bot n°${s.id} : ${what.replace(/\*/g, '').toLowerCase()}, fin le ${new Date(end).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })}${reason ? ` (${reason})` : ''}`;
    try { require('../utils/webpanel').logAudit({ id: i.user.id, name: i.user.username }, 'duration', line, { subId: s.id, product: s.product, ownerId: s.ownerId, kind: 'duration' }); } catch (e) { console.error('[duree]', e.message); }
    if (back) runner.start(s).catch(e => console.error('[duree]', e.message));
    i.client.users.fetch(s.ownerId).then(u => u.send(v2([
      text('## Durée de votre bot modifiée'),
      sep(),
      text(`L’équipe a changé la durée de votre bot n°${s.id} (**${s.product}**).\nIl expire maintenant <t:${ts(end)}:R>, le <t:${ts(end)}:f>.${why}${ended && !s.token ? '\n\nPour le redémarrer, remettez son token avec `/changetoken`.' : ''}`),
    ]))).catch(() => {});
  },
};
