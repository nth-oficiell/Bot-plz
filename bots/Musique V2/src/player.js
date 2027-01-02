// Le lecteur et la file d’attente, avec leurs boutons (customId `musique:<action>`). Ne touche pas au son.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const { card } = require('./v2');

const PER_PAGE = 10;
const music = () => require('./music'); // chargé au moment de s’en servir : music.js charge aussi ce fichier

const btn = (id, label, off = false) => new ButtonBuilder().setCustomId(`musique:${id}`).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(off);

// `loop` : le mode de répétition en cours, sélectionné dans le menu (inconnu sur le panneau fixe).
function menu(loop, extra = []) {
  const repeat = [['off', 'Ne rien répéter'], ['track', 'Répéter le morceau'], ['queue', 'Répéter la file']];
  return new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
    .setCustomId('musique:menu')
    .setPlaceholder('Répétition, volume, file')
    .addOptions([
      ...repeat.map(([k, label]) => ({ value: `loop-${k}`, label, default: k === loop })),
      { value: 'volup', label: 'Monter le son', description: '10 % de plus' },
      { value: 'voldown', label: 'Baisser le son', description: '10 % de moins' },
      { value: 'shuffle', label: 'Mélanger la file' },
      { value: 'queue', label: 'Voir la file' },
      ...extra.map(([value, label]) => ({ value, label })),
    ]));
}

const controls = (paused) => new ActionRowBuilder().addComponents(
  btn('toggle', paused ? 'Reprendre' : 'Pause'), btn('skip', 'Suivant'), btn('stop', 'Arrêter'),
);

// Le morceau en cours : titre, auteur, durée, qui l’a demandé, le suivant, et la pochette à droite.
function playerCard(s, title = 'Lecture en cours') {
  const t = s.current;
  const next = s.queue[0];
  const who = t.__raw?.requester?.id;
  return card({
    title,
    desc: t.url ? `**[${t.title}](${t.url})**` : `**${t.title}**`,
    thumb: music().trackArt(t),
    body: [
      [
        t.author ? `**Auteur :** ${t.author}` : null,
        `**Durée :** ${t.isLive ? 'en direct' : t.duration ? music().fmtDuration(t.duration) : '*inconnue*'}`,
        who ? `**Demandé par :** <@${who}>` : null,
      ].filter(Boolean).join('\n'),
      [`**Ensuite :** ${next ? next.title : '*rien*'}`, `-# ${s.queue.length} en attente, volume ${s.volume} %`].join('\n'),
    ],
    rows: [controls(s.player?.paused), menu(s.loop)],
    footer: null,
  });
}

// La file d’attente, dix morceaux par page.
function queueCard(s, page = 1) {
  const { fmtDuration, fmtLong, trackLine, trackArt } = music();
  const queue = s.queue;
  const pages = Math.max(1, Math.ceil(queue.length / PER_PAGE));
  const p = Math.min(Math.max(1, Number(page) || 1), pages);
  const lines = queue.slice((p - 1) * PER_PAGE, p * PER_PAGE).map((t, n) => {
    const dur = t.isLive ? ', en direct' : t.duration ? `, ${fmtDuration(t.duration)}` : '';
    return `**${(p - 1) * PER_PAGE + n + 1}.** ${t.title.slice(0, 150)}${dur}`;
  });
  const total = queue.reduce((acc, t) => acc + (t.duration || 0), 0);
  return card({
    title: 'File d’attente',
    thumb: s.current ? trackArt(s.current) : null,
    body: [
      s.current ? `**En cours**\n${trackLine(s.current)}` : null,
      queue.length ? `**À suivre (${queue.length})**\n${lines.join('\n')}` : '**À suivre :** *rien*',
      total ? `**Durée de la file :** ${fmtLong(total)}` : null,
    ],
    rows: pages > 1 ? [new ActionRowBuilder().addComponents(
      btn(`page:${p - 1}`, 'Précédent', p <= 1),
      btn('page:0', `${p}/${pages}`, true),
      btn(`page:${p + 1}`, 'Suivant', p >= pages),
    )] : [],
    footer: null,
  });
}

// Les résultats d’une recherche : on choisit dans un menu.
const resultsMenu = (tracks) => new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
  .setCustomId('musiqueSearch:pick')
  .setPlaceholder('Choisis le morceau à écouter')
  .addOptions(tracks.map((t, n) => ({
    value: String(n),
    label: `${n + 1}. ${t.title}`.slice(0, 100),
    description: [t.author, t.isLive ? 'en direct' : music().fmtDuration(t.duration)].filter(Boolean).join(', ').slice(0, 100),
  }))));

module.exports = { playerCard, queueCard, resultsMenu, controls, menu };
