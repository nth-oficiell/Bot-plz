// Loup-garou dans un salon : rôles secrets, nuit (loups et voyante agissent en privé), jour (vote de tout le village).
// Tout passe par des containers et des réponses visibles seulement par la personne : aucun MP nécessaire.
const crypto = require('crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, MessageFlags, PermissionFlagsBits, escapeMarkdown } = require('discord.js');
const { td, sep, V2, ContainerBuilder } = require('./ui');

const games = new Map(); // salon -> partie
const MIN = 4, MAX = 16;
const NIGHT = 60_000, DAY = 90_000, LOBBY = 300_000, ROLES = 3 * 3600_000;
const ROLE = { loup: '🐺 Loup-garou', voyante: '🔮 Voyante', villageois: '🧑‍🌾 Villageois' };
const HELP = {
  loup: 'Chaque nuit, choisis avec les autres loups qui dévorer. Le jour, fais-toi passer pour un villageois.',
  voyante: 'Chaque nuit, découvre le rôle d’un joueur.',
  villageois: 'Trouve les loups et vote contre eux le jour.',
};
const COLOR = { lobby: 0x8b7cff, night: 0x2b2d6e, day: 0xf5b642, death: 0xd94a4a, wolf: 0x9b1c1c, village: 0x2fa36b, info: 0x6b7280 };

const row = (...c) => new ActionRowBuilder().addComponents(...c);
const btn = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(0, i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const alive = g => [...g.players.values()].filter(p => p.alive);
// Un pseudo avec des * ou des _ ne doit pas casser la mise en forme.
const clean = t => escapeMarkdown(String(t || 'quelqu’un')).slice(0, 80);
const name = (g, id) => clean(g.players.get(id)?.name);
const label = t => String(t || '?').slice(0, 100);

// Un container : des textes, des séparateurs (« - ») et des rangées de boutons.
function box(color, parts) {
  const c = new ContainerBuilder().setAccentColor(color);
  for (const p of parts) {
    if (!p) continue;
    if (p === '-') c.addSeparatorComponents(sep());
    else if (typeof p === 'string') c.addTextDisplayComponents(td(p));
    else c.addActionRowComponents(p);
  }
  return c;
}
const view = (color, ...parts) => ({ components: [box(color, parts)], flags: V2, allowedMentions: { parse: [] } });
const secret = (text, ...rows) => ({ components: [box(COLOR.info, [text, ...rows])], flags: V2 | MessageFlags.Ephemeral });
const edit = (text, ...rows) => ({ components: [box(COLOR.info, [text, ...rows])], flags: V2 });

// Le message envoyé, pour une commande slash comme pour une commande avec préfixe.
async function post(i, payload) {
  if (i.viaPrefix) return i.reply(payload);
  const r = await i.reply({ ...payload, withResponse: true });
  return r?.resource?.message || i.fetchReply();
}
const say = (i, payload) => (i.replied || i.deferred ? i.followUp(payload) : i.reply(payload)).catch(() => {});

function canStop(i, g) {
  return i.user.id === g.host || Boolean(i.memberPermissions?.has(PermissionFlagsBits.ManageGuild));
}

// Le vote qui a le plus de voix. En cas d'égalité : `tie` décide (null = personne).
function topVote(votes, tie) {
  const n = {};
  for (const v of votes.values()) n[v] = (n[v] || 0) + 1;
  const best = Math.max(0, ...Object.values(n));
  const top = Object.keys(n).filter(k => n[k] === best);
  if (!top.length) return null;
  return top.length === 1 ? top[0] : tie(top);
}
function tally(g, votes) {
  const n = {};
  for (const v of votes.values()) n[v] = (n[v] || 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1]).map(([id, k]) => `${name(g, id)} (${k})`).join(', ');
}

function winner(g) {
  const a = alive(g);
  const wolves = a.filter(p => p.role === 'loup').length;
  if (!wolves) return { text: '🧑‍🌾 **Le village gagne !** Tous les loups sont morts.', color: COLOR.village };
  if (wolves >= a.length - wolves) return { text: '🐺 **Les loups gagnent !** Ils sont aussi nombreux que les villageois.', color: COLOR.wolf };
  return null;
}

// Attend la fin d'une phase. La phase peut finir plus tôt (tout le monde a agi) ou être arrêtée.
function phase(g, message, ms, onClick) {
  return new Promise(resolve => {
    const c = message.createMessageComponentCollector({ time: ms });
    g.halt = () => c.stop('halt');
    c.on('collect', i => {
      const run = i.customId === 'lg_stop' ? stopButton(i, g) : onClick(i, c);
      Promise.resolve(run).catch(e => { console.error('[loupgarou]', e); say(i, secret('Une erreur est arrivée, réessaie.')); });
    });
    c.on('end', () => { g.halt = null; resolve(); });
  });
}
async function stopButton(i, g) {
  if (!canStop(i, g)) return i.reply(secret('Seule la personne qui a créé la partie, ou un modérateur, peut l’arrêter.'));
  g.stopped = true;
  await i.reply(secret('Partie arrêtée.'));
  g.halt?.();
}

async function start(interaction) {
  const ch = interaction.channel;
  if (!ch?.isTextBased?.() || !interaction.guild) return interaction.reply(secret('Lance la partie dans un salon du serveur.'));
  if (games.has(ch.id)) return interaction.reply(secret('Une partie est déjà en cours dans ce salon. Pour l’arrêter : `loupgarou arreter`.'));
  const o = interaction.options || {};
  const num = (k, lo, hi, d) => { const v = Number(o.getInteger?.(k)); return Number.isFinite(v) && v ? Math.min(hi, Math.max(lo, Math.round(v))) : d; };
  const cfg = { night: num('nuit', 20, 300, NIGHT / 1000) * 1000, day: num('jour', 30, 600, DAY / 1000) * 1000,
    wolves: num('loups', 1, 5, 0), seer: o.getBoolean?.('voyante') !== false && String(o.getBoolean?.('voyante')) !== 'false', max: num('joueurs', MIN, MAX, MAX) };
  const g = { cfg, host: interaction.user.id, players: new Map(), phase: 'lobby', stopped: false, halt: null };
  games.set(ch.id, g);
  const join = (u, m) => g.players.set(u.id, { id: u.id, name: m?.displayName || u.globalName || u.username, alive: true });
  join(interaction.user, interaction.member);
  const lobby = (closed = '') => view(COLOR.lobby,
    `## 🐺 Loup-garou\nRejoins la partie ! Il faut de ${MIN} à ${g.cfg.max} joueurs.\n-# Nuit ${g.cfg.night / 1000} s · jour ${g.cfg.day / 1000} s · ${g.cfg.wolves ? g.cfg.wolves + ' loup(s)' : 'loups selon le nombre'} · voyante ${g.cfg.seer ? 'oui' : 'non'}`,
    '-',
    `**Joueurs (${g.players.size}/${g.cfg.max})**\n${[...g.players.values()].map(p => `- ${clean(p.name)}`).join('\n')}`,
    '-',
    closed || `-# <@${g.host}> lance la partie quand tout le monde est là. Sans lancement, elle s’annule dans ${LOBBY / 60000} minutes.`,
    closed ? null : row(btn('lg_join', 'Rejoindre', ButtonStyle.Primary), btn('lg_leave', 'Quitter'), btn('lg_go', 'Lancer', ButtonStyle.Success), btn('lg_stop', 'Annuler', ButtonStyle.Danger)),
  );
  let msg;
  try { msg = await post(interaction, lobby()); }
  catch (e) { games.delete(ch.id); throw e; }
  if (!msg?.createMessageComponentCollector) { games.delete(ch.id); return; }

  const col = msg.createMessageComponentCollector({ time: LOBBY });
  g.halt = () => col.stop('halt');
  col.on('collect', async i => {
    try {
      if (i.customId === 'lg_join') {
        if (g.players.has(i.user.id)) return i.reply(secret('Tu es déjà dans la partie.'));
        if (g.players.size >= g.cfg.max) return i.reply(secret('La partie est pleine.'));
        join(i.user, i.member);
        return i.update(lobby());
      }
      if (i.customId === 'lg_leave') {
        if (!g.players.has(i.user.id)) return i.reply(secret('Tu n’es pas dans la partie.'));
        if (i.user.id === g.host) return i.reply(secret('Tu as créé la partie : utilise « Annuler » pour l’arrêter.'));
        g.players.delete(i.user.id);
        return i.update(lobby());
      }
      if (i.customId === 'lg_stop') {
        if (!canStop(i, g)) return i.reply(secret('Seule la personne qui a créé la partie, ou un modérateur, peut l’annuler.'));
        await i.update(lobby('🐺 Partie annulée.'));
        return col.stop('cancel');
      }
      if (i.user.id !== g.host) return i.reply(secret('Seule la personne qui a créé la partie peut la lancer.'));
      if (g.players.size < MIN) return i.reply(secret(`Il faut au moins ${MIN} joueurs (vous êtes ${g.players.size}).`));
      await i.update(lobby('🌕 La partie est lancée !'));
      col.stop('go');
    } catch (e) { console.error('[loupgarou]', e); say(i, secret('Une erreur est arrivée, réessaie.')); }
  });
  col.on('end', (_, why) => {
    g.halt = null;
    if (why === 'go') return play(ch, g).catch(e => {
      console.error('[loupgarou]', e);
      games.delete(ch.id);
      ch.send(view(COLOR.info, '🐺 La partie s’est arrêtée à cause d’une erreur. Vérifie que je peux écrire dans ce salon, puis relance-la.')).catch(() => {});
    });
    games.delete(ch.id);
    if (why === 'time') msg.edit(lobby('🐺 Partie annulée : personne ne l’a lancée à temps.')).catch(() => {});
    if (why === 'halt') msg.edit(lobby('🐺 Partie annulée.')).catch(() => {});
  });
}

// Arrêter la partie du salon (commande « loupgarou arreter »).
async function stop(i) {
  const g = games.get(i.channel?.id);
  if (!g) return i.reply(secret('Aucune partie en cours dans ce salon.'));
  if (!canStop(i, g)) return i.reply(secret('Seule la personne qui a créé la partie, ou un modérateur, peut l’arrêter.'));
  g.stopped = true;
  g.halt?.();
  return i.reply(secret('Partie arrêtée.'));
}

async function play(ch, g) {
  const ids = shuffle([...g.players.keys()]);
  const wolves = Math.min(g.cfg.wolves || Math.max(1, Math.floor(ids.length / 4)), Math.ceil(ids.length / 2) - 1);
  ids.forEach((id, k) => { g.players.get(id).role = k < wolves ? 'loup' : k === wolves && g.cfg.seer ? 'voyante' : 'villageois'; });
  const stopRow = btn('lg_stop', 'Arrêter la partie', ButtonStyle.Danger);
  const card = await ch.send(view(COLOR.lobby,
    `## 🌕 La partie commence !\n${ids.length} joueurs, dont **${wolves} loup${wolves > 1 ? 's' : ''}** ${g.cfg.seer ? ' et **1 voyante**' : ''}.`,
    '-',
    'Clique pour découvrir ton rôle en secret. Tu peux le revoir à tout moment pendant la partie.',
    row(btn('lg_role', 'Voir mon rôle', ButtonStyle.Primary)),
  ));
  const roleCol = card.createMessageComponentCollector({ time: ROLES });
  roleCol.on('collect', i => {
    const p = g.players.get(i.user.id);
    if (!p) return i.reply(secret('Tu ne joues pas dans cette partie.')).catch(() => {});
    const mates = p.role === 'loup' ? `\n\n**Les loups :** ${[...g.players.values()].filter(x => x.role === 'loup').map(x => `${clean(x.name)}${x.alive ? '' : ' (mort)'}`).join(', ')}` : '';
    return i.reply(secret(`Tu es **${ROLE[p.role]}**${p.alive ? '' : ' (mort)'}.\n${HELP[p.role]}${mates}`)).catch(() => {});
  });

  let end = null;
  try {
    for (let turn = 1; turn <= 30 && !g.stopped; turn++) {
      // ---- Nuit : les loups choisissent une victime, la voyante regarde un rôle.
      const wolfVotes = new Map();
      let seen = false;
      const until = Date.now() + g.cfg.night;
      const nightDone = () => alive(g).filter(p => p.role === 'loup').every(p => wolfVotes.has(p.id)) && (seen || !alive(g).some(p => p.role === 'voyante'));
      const night = await ch.send(view(COLOR.night,
        `## 🌙 Nuit ${turn}`,
        `Le village s’endort. Loups et voyante, cliquez sur **Agir** (${g.cfg.night / 1000} s).\nLa nuit finit dès que tout le monde a agi.`,
        row(btn('lg_act', 'Agir', ButtonStyle.Primary), stopRow),
      ));
      await phase(g, night, g.cfg.night, async (i, c) => {
        const p = g.players.get(i.user.id);
        if (!p) return i.reply(secret('Tu ne joues pas dans cette partie.'));
        if (!p.alive) return i.reply(secret('Tu es mort(e) : tu regardes la suite sans agir.'));
        if (p.role === 'villageois') return i.reply(secret('Tu dors… rien à faire cette nuit.'));
        if (p.role === 'voyante' && seen) return i.reply(secret('Tu as déjà regardé cette nuit.'));
        const wolf = p.role === 'loup';
        const targets = alive(g).filter(x => x.id !== p.id && !(wolf && x.role === 'loup'));
        if (!targets.length) return i.reply(secret('Personne à choisir.'));
        const menu = new StringSelectMenuBuilder().setCustomId(wolf ? 'lg_eat' : 'lg_see').setPlaceholder(wolf ? 'Qui dévorer ?' : 'Qui observer ?')
          .addOptions(targets.slice(0, 25).map(x => ({ label: label(x.name), value: x.id })));
        const others = wolf ? [...wolfVotes].filter(([w]) => w !== p.id).map(([w, t]) => `${name(g, w)} → ${name(g, t)}`) : [];
        const text = wolf ? `🐺 **Qui dévorer cette nuit ?**${others.length ? `\nLes autres loups : ${others.join(', ')}` : ''}` : '🔮 **Quel rôle veux-tu découvrir ?**';
        // Le menu est dans une réponse que seule cette personne voit : on l'attend sur cette réponse.
        const r = await i.reply({ ...secret(text, row(menu)), withResponse: true });
        const m = r?.resource?.message;
        if (!m) return;
        const pick = await m.awaitMessageComponent({ time: Math.max(1000, until - Date.now()) }).catch(() => null);
        if (!pick || g.stopped) return;
        const t = pick.values[0], target = g.players.get(t);
        if (!target?.alive) return pick.update(edit('Ce joueur n’est plus en vie. Clique de nouveau sur **Agir**.'));
        if (wolf) {
          wolfVotes.set(p.id, t);
          await pick.update(edit(`🐺 Tu veux dévorer **${name(g, t)}**.\n-# Tu peux recliquer sur **Agir** pour changer d’avis.`));
        } else {
          if (seen) return pick.update(edit('Tu as déjà regardé cette nuit.'));
          seen = true;
          await pick.update(edit(`🔮 **${name(g, t)}** est **${ROLE[target.role]}**.`));
        }
        if (nightDone()) c.stop('done');
      });
      await night.edit(view(COLOR.night, `## 🌙 Nuit ${turn}`, 'Le jour se lève…')).catch(() => {});
      if (g.stopped) break;

      const pool = alive(g).filter(x => x.role !== 'loup');
      if (!pool.length) break;
      const random = list => list[crypto.randomInt(0, list.length)];
      let victim = topVote(wolfVotes, random);
      const chosen = Boolean(victim);
      if (!victim || !g.players.get(victim)?.alive) victim = random(pool).id;
      const v = g.players.get(victim);
      v.alive = false;
      end = winner(g);
      await ch.send(view(COLOR.death,
        `## ☀️ Jour ${turn}`,
        `Cette nuit, **${clean(v.name)}** a été dévoré(e). C’était **${ROLE[v.role]}**.${chosen ? '' : '\n-# Les loups n’ont pas choisi : la victime a été tirée au sort.'}`,
      ));
      if (end) break;

      // ---- Jour : tout le village vote. La journée finit dès que tous les vivants ont voté.
      const votes = new Map();
      const dayView = () => view(COLOR.day,
        `## ⚖️ Vote du jour ${turn}`,
        `Débattez, puis votez contre la personne que vous pensez loup (${g.cfg.day / 1000} s).\nTu peux changer ton vote jusqu’à la fin.`,
        '-',
        `**En vie (${alive(g).length}) :** ${alive(g).map(x => clean(x.name)).join(', ')}\n**Votes :** ${votes.size}/${alive(g).length}`,
        row(new StringSelectMenuBuilder().setCustomId('lg_vote').setPlaceholder('Contre qui votes-tu ?').addOptions(alive(g).slice(0, 25).map(x => ({ label: label(x.name), value: x.id })))),
        row(stopRow),
      );
      const day = await ch.send(dayView());
      await phase(g, day, g.cfg.day, async (i, c) => {
        const p = g.players.get(i.user.id);
        if (!i.isStringSelectMenu?.()) return i.reply(secret('Choisis un nom dans la liste.'));
        if (!p) return i.reply(secret('Tu ne joues pas dans cette partie.'));
        if (!p.alive) return i.reply(secret('Seuls les vivants votent.'));
        const t = i.values[0];
        if (!g.players.get(t)?.alive) return i.reply(secret('Ce joueur n’est plus en vie.'));
        votes.set(p.id, t);
        await i.update(dayView());
        await i.followUp(secret(`Ton vote : **${name(g, t)}**. Tu peux changer d’avis.`));
        if (votes.size >= alive(g).length) c.stop('done');
      });
      if (g.stopped) { await day.edit(view(COLOR.day, `## ⚖️ Vote du jour ${turn}`, 'Partie arrêtée.')).catch(() => {}); break; }
      const out = topVote(votes, () => null);
      const counts = votes.size ? `\n-# Votes : ${tally(g, votes)}` : '';
      await day.edit(view(COLOR.day, `## ⚖️ Vote du jour ${turn}`, `Le vote est terminé.${counts}`)).catch(() => {});
      if (!out) await ch.send(view(COLOR.day, `⚖️ ${votes.size ? 'Égalité' : 'Aucun vote'} : personne n’est éliminé aujourd’hui.${counts}`));
      else {
        const o = g.players.get(out);
        o.alive = false;
        await ch.send(view(COLOR.death, `🔥 Le village élimine **${clean(o.name)}**. C’était **${ROLE[o.role]}**.${counts}`));
      }
      end = winner(g);
      if (end) break;
    }
  } finally {
    roleCol.stop();
    games.delete(ch.id);
  }
  end = end || winner(g);
  const reveal = [...g.players.values()].map(p => `- ${p.alive ? '' : '~~'}${clean(p.name)}${p.alive ? '' : '~~'} : ${ROLE[p.role]}`).join('\n');
  await card.edit(view(COLOR.lobby, '## 🌕 Partie terminée', 'Les rôles sont révélés plus bas.')).catch(() => {});
  await ch.send(view(end?.color || COLOR.info, '## Fin de partie', end?.text || (g.stopped ? 'Partie arrêtée.' : 'Partie terminée sans gagnant.'), '-', `**Les rôles**\n${reveal}`));
}

module.exports = { start, stop, _test: { topVote, winner, games } };
