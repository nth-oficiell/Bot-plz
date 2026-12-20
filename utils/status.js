const fs = require('fs');
const path = require('path');
const { Routes, PermissionFlagsBits: P, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const config = require('../config');
const { data } = require('./db');
const { text, sep, row, box } = require('./ui');
const runner = require('./runner');

const LEVELS = { ok: 0, minor: 1, major: 2 };
const IMPACT = ['Aucun', 'Mineur', 'Majeur'];
const COLORS = [0x57f287, 0xfee75c, 0xed4245];

async function runChecks(client, guild) {
  const r = [];
  const add = (component, level, detail) => r.push({ component, level, detail });

  try {
    const t0 = Date.now();
    await client.rest.get(Routes.gateway());
    const ms = Date.now() - t0;
    add('API Discord', ms > 2500 ? 'minor' : 'ok', `réponse en ${ms} ms`);
  } catch (e) { add('API Discord', 'major', `requête impossible (${e.message})`); }

  const ping = client.ws.ping;
  add('Passerelle', ping < 0 ? 'major' : ping > 600 ? 'minor' : 'ok', ping < 0 ? 'connexion indisponible' : `${ping} ms`);

  const expected = data.subs.filter(s => s.token && !s.expired && !s.disabled && !s.suspended);
  const down = expected.filter(s => !runner.isRunning(s.id));
  if (!expected.length) add('Bots clients', 'ok', 'aucun bot actif');
  else if (!down.length) add('Bots clients', 'ok', `${expected.length}/${expected.length} en ligne`);
  else {
    const ids = down.slice(0, 10).map(s => `n°${s.id}`).join(', ') + (down.length > 10 ? ` et ${down.length - 10} autre(s)` : '');
    add('Bots clients', down.length / expected.length > 0.25 ? 'major' : 'minor', `${expected.length - down.length}/${expected.length} en ligne, hors ligne : ${ids}`);
  }

  // Verifie la base sans ecrire sur le disque : serialisation + dossier accessible en ecriture.
  try {
    JSON.stringify(data);
    fs.accessSync(path.join(__dirname, '..', 'data'), fs.constants.W_OK);
    add('Base de données', 'ok', 'lecture et écriture ok');
  } catch (e) { add('Base de données', 'major', `écriture impossible (${e.message})`); }

  const chId = config.channels?.paiement;
  if (!chId || /^ID_/.test(chId)) add('Paiements', 'major', 'salon des preuves de paiement non configuré');
  else {
    try {
      const ch = client.channels.cache.get(chId) ?? await client.channels.fetch(chId);
      const perms = ch.permissionsFor(ch.guild.members.me);
      const miss = [P.ViewChannel, P.SendMessages, P.AttachFiles].filter(p => !perms?.has(p));
      add('Paiements', miss.length ? 'major' : 'ok', miss.length ? 'permissions manquantes dans le salon des preuves (voir, envoyer, joindre des fichiers)' : 'salon des preuves accessible');
    } catch { add('Paiements', 'major', 'salon des preuves de paiement introuvable'); }
  }

  if (guild) {
    const catId = data.settings?.[guild.id]?.ticketCategory;
    if (!catId) add('Tickets', 'minor', "catégorie non définie (`/setcategorie`)");
    else {
      try {
        const cat = guild.channels.cache.get(catId) ?? await guild.channels.fetch(catId).catch(() => null);
        if (!cat) add('Tickets', 'minor', 'catégorie des tickets introuvable');
        else if (!cat.permissionsFor(guild.members.me)?.has(P.ManageChannels)) add('Tickets', 'minor', 'permission Gérer les salons manquante dans la catégorie');
        else add('Tickets', 'ok', 'catégorie accessible');
      } catch (e) { add('Tickets', 'minor', `vérification impossible (${e.message})`); }
    }
  }
  return r;
}

function reportPayload(results) {
  const worst = Math.max(...results.map(x => LEVELS[x.level]));
  const problems = results.filter(x => x.level !== 'ok');
  const good = results.filter(x => x.level === 'ok');
  const now = Math.floor(Date.now() / 1000);
  const id = Math.random().toString(36).slice(2, 12);
  const stamp = new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');

  const parts = [];
  if (!problems.length) {
    parts.push(
      text('## Aucun problème détecté'), sep(),
      text(`- Impact : Aucun\n- Composants vérifiés : ${results.map(x => x.component).join(', ')}`), sep(),
      text(results.map(x => `**${x.component}** : ${x.detail}`).join('\n'))
    );
  } else {
    parts.push(
      text('## Problèmes détectés'), sep(),
      text(`- Impact : ${IMPACT[worst]}\n- Composants affectés : ${problems.map(x => x.component).join(', ')}`), sep(),
      text(problems.map(x => `**En cours d'investigation** (<t:${now}:R>)\n**${x.component}** : ${x.detail}`).join('\n\n')), sep(),
      text(`**Composants en bon état :** ${good.length ? good.map(x => x.component).join(', ') : 'aucun'}`)
    );
  }
  parts.push(
    sep(),
    text(`-# ${id} | ${stamp}`),
    row(new ButtonBuilder().setCustomId('verifapi_refresh').setLabel('Relancer le test').setStyle(ButtonStyle.Secondary))
  );
  return { components: [box(parts).setAccentColor(COLORS[worst])], flags: MessageFlags.IsComponentsV2 };
}

module.exports = { runChecks, reportPayload };
