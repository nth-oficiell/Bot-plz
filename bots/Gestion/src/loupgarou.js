// Loup-garou dans un salon : rôles secrets, nuit (loups et voyante agissent en privé), jour (vote de tout le village).
// Tout passe par des boutons et des réponses visibles seulement par la personne : aucun MP nécessaire.
const crypto = require('crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, MessageFlags } = require('discord.js');

const games = new Map(); // salon -> partie
const MIN = 4, MAX = 16;
const NIGHT = 60_000, DAY = 90_000, LOBBY = 180_000;
const ROLE = { loup: '🐺 Loup-garou', voyante: '🔮 Voyante', villageois: '🧑‍🌾 Villageois' };
const HELP = {
  loup: 'Chaque nuit, choisis avec les autres loups qui dévorer. Le jour, fais-toi passer pour un villageois.',
  voyante: 'Chaque nuit, découvre le rôle d’un joueur.',
  villageois: 'Trouve les loups et vote contre eux le jour.',
};

const row = (...c) => new ActionRowBuilder().addComponents(...c);
const btn = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const secret = content => ({ content, flags: MessageFlags.Ephemeral });
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(0, i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const alive = g => [...g.players.values()].filter(p => p.alive);
const name = (g, id) => g.players.get(id)?.name || 'quelqu’un';

function topVote(votes) {
  const n = {};
  for (const v of votes.values()) n[v] = (n[v] || 0) + 1;
  const best = Math.max(0, ...Object.values(n));
  const top = Object.keys(n).filter(k => n[k] === best);
  return top.length === 1 ? top[0] : null;
}

function winner(g) {
  const a = alive(g);
  const wolves = a.filter(p => p.role === 'loup').length;
  if (!wolves) return '🧑‍🌾 **Le village gagne !** Tous les loups sont morts.';
  if (wolves >= a.length - wolves) return '🐺 **Les loups gagnent !** Ils sont aussi nombreux que les villageois.';
  return null;
}

async function start(interaction) {
  const ch = interaction.channel;
  if (games.has(ch.id)) return interaction.reply(secret('Une partie est déjà en cours dans ce salon.'));
  const g = { host: interaction.user.id, players: new Map(), phase: 'lobby' };
  games.set(ch.id, g);
  g.players.set(interaction.user.id, { id: interaction.user.id, name: interaction.member?.displayName || interaction.user.username, alive: true });
  const view = () => ({
    content: `## 🐺 Loup-garou\nRejoins la partie ! (${MIN} à ${MAX} joueurs)\n\n**Joueurs (${g.players.size}) :** ${[...g.players.values()].map(p => p.name).join(', ')}\n-# <@${g.host}> lance la partie quand tout le monde est là.`,
    components: [row(btn('lg_join', 'Rejoindre', ButtonStyle.Primary), btn('lg_leave', 'Quitter'), btn('lg_go', 'Lancer', ButtonStyle.Success))],
  });
  const msg = await interaction.reply({ ...view(), fetchReply: true });
  const col = msg.createMessageComponentCollector({ time: LOBBY });
  col.on('collect', async i => {
    if (i.customId === 'lg_join') {
      if (g.players.size >= MAX) return i.reply(secret('La partie est pleine.'));
      g.players.set(i.user.id, { id: i.user.id, name: i.member?.displayName || i.user.username, alive: true });
      return i.update(view());
    }
    if (i.customId === 'lg_leave') { if (i.user.id !== g.host) g.players.delete(i.user.id); return i.update(view()); }
    if (i.user.id !== g.host) return i.reply(secret('Seule la personne qui a créé la partie peut la lancer.'));
    if (g.players.size < MIN) return i.reply(secret(`Il faut au moins ${MIN} joueurs.`));
    col.stop('go');
    await i.update({ components: [] });
  });
  col.on('end', (_, why) => {
    if (why === 'go') return play(ch, g).catch(e => { console.error('[loupgarou]', e); games.delete(ch.id); });
    games.delete(ch.id);
    msg.edit({ content: '🐺 Partie annulée : personne ne l’a lancée.', components: [] }).catch(() => {});
  });
}

async function play(ch, g) {
  const ids = shuffle([...g.players.keys()]);
  const wolves = Math.max(1, Math.floor(ids.length / 4));
  ids.forEach((id, k) => { g.players.get(id).role = k < wolves ? 'loup' : k === wolves ? 'voyante' : 'villageois'; });
  const card = await ch.send({ content: `## 🌕 La partie commence !\n${ids.length} joueurs, dont **${wolves} loup${wolves > 1 ? 's' : ''}**. Clique pour découvrir ton rôle en secret.`, components: [row(btn('lg_role', 'Voir mon rôle', ButtonStyle.Primary))] });
  const roleCol = card.createMessageComponentCollector({ time: 30 * 60_000 });
  roleCol.on('collect', i => {
    const p = g.players.get(i.user.id);
    if (!p) return i.reply(secret('Tu ne joues pas dans cette partie.'));
    const mates = p.role === 'loup' ? `\nLes loups : ${[...g.players.values()].filter(x => x.role === 'loup').map(x => x.name).join(', ')}` : '';
    return i.reply(secret(`Tu es **${ROLE[p.role]}**${p.alive ? '' : ' (mort)'}.\n${HELP[p.role]}${mates}`));
  });

  for (let turn = 1; turn <= 30; turn++) {
    // Nuit
    const wolfVotes = new Map();
    const night = await ch.send({ content: `## 🌙 Nuit ${turn}\nLe village s’endort. Loups et voyante, cliquez pour agir (${NIGHT / 1000} s).`, components: [row(btn('lg_act', 'Agir', ButtonStyle.Primary))] });
    const nc = night.createMessageComponentCollector({ time: NIGHT });
    const seen = new Set();
    nc.on('collect', async i => {
      const p = g.players.get(i.user.id);
      if (i.isButton()) {
        if (!p?.alive) return i.reply(secret('Tu ne peux pas agir.'));
        if (p.role === 'villageois') return i.reply(secret('Tu dors… rien à faire cette nuit.'));
        if (p.role === 'voyante' && seen.has(p.id)) return i.reply(secret('Tu as déjà regardé cette nuit.'));
        const targets = alive(g).filter(x => x.id !== p.id && !(p.role === 'loup' && x.role === 'loup'));
        const menu = new StringSelectMenuBuilder().setCustomId(p.role === 'loup' ? 'lg_eat' : 'lg_see').setPlaceholder(p.role === 'loup' ? 'Qui dévorer ?' : 'Qui observer ?')
          .addOptions(targets.slice(0, 25).map(x => ({ label: x.name.slice(0, 100), value: x.id })));
        return i.reply({ components: [row(menu)], flags: MessageFlags.Ephemeral });
      }
      const t = i.values[0];
      if (i.customId === 'lg_eat' && p?.role === 'loup' && p.alive) { wolfVotes.set(p.id, t); return i.update({ content: `Tu veux dévorer **${name(g, t)}**.`, components: [] }); }
      if (i.customId === 'lg_see' && p?.role === 'voyante' && p.alive && !seen.has(p.id)) { seen.add(p.id); return i.update({ content: `**${name(g, t)}** est **${ROLE[g.players.get(t).role]}**.`, components: [] }); }
      return i.update({ components: [] });
    });
    await new Promise(r => nc.on('end', r));
    await night.edit({ components: [] }).catch(() => {});
    let victim = topVote(wolfVotes);
    if (!victim) { const pool = alive(g).filter(x => x.role !== 'loup'); victim = pool[crypto.randomInt(0, pool.length)].id; }
    const v = g.players.get(victim);
    v.alive = false;
    let end = winner(g);
    await ch.send(`## ☀️ Jour ${turn}\nCette nuit, **${v.name}** a été dévoré(e). C’était **${ROLE[v.role]}**.`);
    if (end) break;

    // Jour : vote du village
    const votes = new Map();
    const menu = () => new StringSelectMenuBuilder().setCustomId('lg_vote').setPlaceholder('Contre qui votes-tu ?').addOptions(alive(g).slice(0, 25).map(x => ({ label: x.name.slice(0, 100), value: x.id })));
    const day = await ch.send({ content: `Débattez puis votez (${DAY / 1000} s). Les vivants : ${alive(g).map(x => x.name).join(', ')}`, components: [row(menu())] });
    const dc = day.createMessageComponentCollector({ time: DAY });
    dc.on('collect', i => {
      const p = g.players.get(i.user.id);
      if (!p?.alive) return i.reply(secret('Seuls les vivants votent.'));
      votes.set(p.id, i.values[0]);
      return i.reply(secret(`Ton vote : **${name(g, i.values[0])}**. Tu peux changer d’avis.`));
    });
    await new Promise(r => dc.on('end', r));
    await day.edit({ components: [] }).catch(() => {});
    const out = topVote(votes);
    if (!out) await ch.send('⚖️ Égalité ou aucun vote : personne n’est éliminé aujourd’hui.');
    else { const o = g.players.get(out); o.alive = false; await ch.send(`🔥 Le village élimine **${o.name}**. C’était **${ROLE[o.role]}**.`); }
    end = winner(g);
    if (end) break;
  }
  roleCol.stop();
  const reveal = [...g.players.values()].map(p => `${p.alive ? '' : '~~'}${p.name}${p.alive ? '' : '~~'} : ${ROLE[p.role]}`).join('\n');
  await ch.send(`## Fin de partie\n${winner(g) || 'Partie arrêtée.'}\n\n${reveal}`);
  games.delete(ch.id);
}

module.exports = { start };
