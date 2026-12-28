const { PermissionFlagsBits, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const lavalink = require('./lavalink');
const music = require('./music');
const { fetchLyrics } = require('./lyrics');
const { RED, card, error, linkRow, imageOf, fit } = require('./v2');

const SUPPORT_URL = 'https://discord.gg/qc66WNmGfx';

const LOOP_LABELS = { off: 'désactivée', track: 'musique en cours', queue: 'file' };
const FILTER_LABELS = {
  off: 'désactivé',
  bassboost: 'basses boostées',
  nightcore: 'nightcore',
  vaporwave: 'vaporwave',
  karaoke: 'karaoké',
  '8d': 'audio 8D',
  vibrato: 'vibrato',
  tremolo: 'trémolo',
};

// Accepte "90" (secondes) ou "1:30" (mm:ss). Renvoie null si invalide.
function parseTime(value) {
  const v = String(value ?? '').trim();
  if (/^\d+$/.test(v)) return Number(v);
  const m = /^(\d+):([0-5]?\d)$/.exec(v);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

// Liste affichée par /help (l'ordre est celui de l'affichage).
// `usage` : options affichées après la commande, `desc` : texte de repli si Discord ne renvoie pas la commande.
const HELP = [
  { name: 'play', usage: '<titre ou lien>', desc: 'Joue une musique (YouTube / SoundCloud) ou l\'ajoute à la file' },
  { name: 'search', usage: '<titre>', desc: 'Cherche plusieurs résultats et choisis celui à jouer' },
  { name: 'pause', desc: 'Met la lecture en pause' },
  { name: 'resume', desc: 'Reprend la lecture' },
  { name: 'skip', desc: 'Passe à la musique suivante' },
  { name: 'back', desc: 'Revient à la musique précédente' },
  { name: 'jump', usage: '<position>', desc: 'Passe directement à une musique de la file' },
  { name: 'seek', usage: '<mm:ss>', desc: 'Déplace la lecture à un moment précis' },
  { name: 'stop', desc: 'Arrête la musique et déconnecte le bot' },
  { name: 'queue', desc: 'Affiche la file d\'attente' },
  { name: 'nowplaying', desc: 'Affiche la musique en cours' },
  { name: 'history', desc: 'Affiche les dernières musiques jouées' },
  { name: 'lyrics', desc: 'Affiche les paroles de la musique en cours' },
  { name: 'loop', usage: '[mode]', desc: 'Boucle : désactivée, musique ou file' },
  { name: 'radio', usage: '[etat]', desc: 'Suite automatique : quand la file est vide, une musique proche démarre' },
  { name: 'shuffle', desc: 'Mélange la file' },
  { name: 'filter', usage: '[type]', desc: 'Applique un filtre audio (basse, nightcore...)' },
  { name: 'volume', usage: '<0-100>', desc: 'Règle le volume' },
  { name: 'remove', usage: '<position>', desc: 'Retire une musique de la file' },
  { name: 'clear', desc: 'Vide la file' },
  { name: 'save', desc: 'Envoie la musique en cours en message privé' },
  { name: 'help', desc: 'Affiche cette aide' },
  { name: 'ping', desc: 'Affiche la latence du bot' },
  { name: 'support', desc: 'Lien du serveur support' },
  { name: 'mybot', desc: 'Abonnement et lien d\'invitation (propriétaire)' },
  { name: 'controller', usage: '<salon>', desc: 'Envoie un panneau de boutons (administrateur)' },
];

// ---- Réponses ----------------------------------------------------------------

// Envoie (ou édite si la réponse est déjà différée) un message Components V2.
function send(i, p, ephemeral = false) {
  if (i.deferred || i.replied) {
    const { components, allowedMentions } = p;
    return i.editReply({ components, flags: MessageFlags.IsComponentsV2, allowedMentions });
  }
  const flags = MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0);
  return i.reply({ components: p.components, flags, allowedMentions: p.allowedMentions });
}

function safe(promise) {
  return Promise.resolve(promise).catch((e) => console.error('[musique]', e));
}

// Réponse publique (résultat d'une action).
function reply(i, title, body, extra = {}) {
  return safe(send(i, card({ title, body, ...extra })));
}

// Réponse visible uniquement par l'utilisateur (erreur, utilisation).
async function fail(i, title, body) {
  const p = title ? card({ title, body, color: RED, footer: null }) : error(body);
  if (i.deferred && !i.ephemeral) {
    // La réponse différée est publique : on la remplace par un message privé.
    await safe(i.deleteReply());
    return safe(i.followUp({ components: p.components, flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral, allowedMentions: p.allowedMentions }));
  }
  return safe(send(i, p, true));
}

function controlState(i) {
  const s = music.getState(i.guildId);
  if (!s || !s.current) return { error: 'Aucune musique n\'est en cours.' };
  const vc = i.member?.voice?.channel;
  if (!vc || vc.id !== s.voiceChannelId) {
    return { error: 'Tu dois être dans le même salon vocal que le bot.' };
  }
  return { s };
}

// ---- /help : commandes cliquables ---------------------------------------------

// Cache par serveur : les commandes propres a un serveur ne doivent pas fuiter ailleurs.
const idCaches = new Map();
const ID_TTL = 10 * 60 * 1000;

async function commandIds(i, client) {
  const key = i.guildId || 'global';
  const hit = idCaches.get(key);
  if (hit && Date.now() - hit.at < ID_TTL && hit.ids.size) return hit.ids;
  const ids = new Map();
  const add = (col) => col?.forEach((c) => { if (!ids.has(c.name)) ids.set(c.name, c.id); });
  // Les deux listes en même temps : /help répond deux fois plus vite la première fois.
  const [all, own] = await Promise.all([client.application.commands.fetch().catch(() => null), i.guild?.commands.fetch().catch(() => null)]);
  add(all); add(own);
  idCaches.set(key, { at: Date.now(), ids });
  return ids;
}

async function help(i, client) {
  const ids = await commandIds(i, client);
  const lines = HELP.map((c) => {
    const id = ids.get(c.name);
    const mention = id ? `</${c.name}:${id}>` : `\`/${c.name}\``;
    return `· ${mention}${c.usage ? ` \`${c.usage}\`` : ''}\n-# └ **${c.desc}**`;
  });
  const p = card({
    title: 'Musique',
    desc: 'Écoute de la musique dans ton salon vocal.',
    thumb: imageOf(client.user),
    body: [fit(lines), '-# `<x>` obligatoire · `[x]` facultatif'],
  });
  return safe(send(i, p, true));
}

// ---- /play --------------------------------------------------------------------

async function play(i) {
  const query = String(i.options.getString('recherche', true)).trim();
  if (!query) return fail(i, null, 'Utilisation : `/play recherche:<titre ou lien>`');
  const vc = i.member?.voice?.channel;
  if (!vc) return fail(i, 'Salon vocal requis', 'Tu dois être dans un salon vocal pour lancer de la musique.');

  const existing = music.getState(i.guildId);
  if (existing && existing.voiceChannelId !== vc.id) {
    return fail(i, 'Salon vocal', `Rejoins le salon <#${existing.voiceChannelId}> pour ajouter une musique.`);
  }
  if (existing && existing.queue.length >= music.maxQueue(i.guildId)) {
    return fail(i, 'File pleine', `La file est limitée à ${music.maxQueue(i.guildId)} musiques.`);
  }
  if (!existing) {
    const perms = vc.permissionsFor(i.guild.members.me);
    if (perms && (!perms.has(PermissionFlagsBits.Connect) || !perms.has(PermissionFlagsBits.Speak))) {
      return fail(i, 'Permission manquante', "Je n'ai pas la permission de me connecter et de parler dans ce salon vocal.");
    }
  }

  // La recherche peut dépasser les 3 secondes autorisées pour répondre.
  await i.deferReply();

  let track;
  try {
    track = await lavalink.search(query, i.user);
  } catch (e) {
    return fail(i, 'Recherche impossible', e.message);
  }

  const textChannel = i.channel || await i.guild.channels.fetch(i.channelId).catch(() => null);
  if (!textChannel) return fail(i, 'Lecture impossible', 'Salon textuel introuvable.');

  let res;
  try {
    res = await music.enqueue({ guild: i.guild, voiceChannel: vc, textChannel, track });
  } catch (e) {
    return fail(i, 'Lecture impossible', e.message);
  }
  if (!res.ok) return fail(i, 'File pleine', `La file est limitée à ${music.maxQueue(i.guildId)} musiques.`);
  if (res.started) return reply(i, 'Lecture lancée', music.trackLine(track), { thumb: music.trackArt(track) });
  return reply(i, 'Ajouté à la file', [music.trackLine(track), `**Position :** ${res.position}`], { thumb: music.trackArt(track) });
}

// ---- /search ------------------------------------------------------------------

// Comme /play, mais propose jusqu'à 5 résultats et laisse choisir lequel jouer
// (boutons éphémères, propres à cette interaction : pas besoin de les gérer ailleurs).
async function search(i) {
  const query = String(i.options.getString('recherche', true)).trim();
  if (!query) return fail(i, null, 'Utilisation : `/search recherche:<titre ou artiste>`');
  const vc = i.member?.voice?.channel;
  if (!vc) return fail(i, 'Salon vocal requis', 'Tu dois être dans un salon vocal pour lancer de la musique.');

  await i.deferReply({ flags: MessageFlags.Ephemeral });

  let tracks;
  try {
    tracks = await lavalink.searchMany(query, i.user, 5);
  } catch (e) {
    return fail(i, 'Recherche impossible', e.message);
  }

  const row = new ActionRowBuilder().addComponents(
    tracks.map((t, n) => new ButtonBuilder().setCustomId(`musiqueSearch:${n}`).setLabel(String(n + 1)).setStyle(ButtonStyle.Secondary)),
  );
  const lines = tracks.map((t, n) => `**${n + 1}.** ${music.trackLine(t)}`);
  const p = card({ title: 'Résultats de recherche', body: fit(lines, 3300), rows: [row] });
  await safe(i.editReply({ components: p.components, flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral, allowedMentions: p.allowedMentions }));

  const msg = await i.fetchReply().catch(() => null);
  if (!msg) return;
  let picked;
  try {
    picked = await msg.awaitMessageComponent({ filter: (b) => b.user.id === i.user.id, time: 30000 });
  } catch {
    return safe(i.editReply({ components: card({ title: 'Résultats de recherche', body: 'Temps écoulé, relance `/search`.', footer: null }).components }));
  }
  const track = tracks[Number(picked.customId.split(':')[1])];
  await safe(picked.deferUpdate());
  if (!track) return;

  const existing = music.getState(i.guildId);
  if (existing && existing.voiceChannelId !== vc.id) {
    return fail(i, 'Salon vocal', `Rejoins le salon <#${existing.voiceChannelId}> pour ajouter une musique.`);
  }
  const textChannel = i.channel || await i.guild.channels.fetch(i.channelId).catch(() => null);
  if (!textChannel) return fail(i, 'Lecture impossible', 'Salon textuel introuvable.');

  let res;
  try {
    res = await music.enqueue({ guild: i.guild, voiceChannel: vc, textChannel, track });
  } catch (e) {
    return fail(i, 'Lecture impossible', e.message);
  }
  if (!res.ok) return fail(i, 'File pleine', `La file est limitée à ${music.maxQueue(i.guildId)} musiques.`);
  if (res.started) return reply(i, 'Lecture lancée', music.trackLine(track), { thumb: music.trackArt(track) });
  return reply(i, 'Ajouté à la file', [music.trackLine(track), `**Position :** ${res.position}`], { thumb: music.trackArt(track) });
}

// ---- Autres commandes ---------------------------------------------------------

const handlers = {
  play,
  search,
  help,

  async pause(i) {
    const { error } = controlState(i);
    if (error) return fail(i, null, error);
    const res = await music.pause(i.guildId);
    if (res.ok) return reply(i, 'Lecture en pause', 'Relance avec `/resume`.');
    if (res.reason === 'already') return fail(i, null, 'La musique est déjà en pause.');
    if (res.reason === 'notready') return fail(i, null, "La musique n'est pas encore prête, réessaie dans un instant.");
    return fail(i, null, "Aucune musique n'est en cours.");
  },

  async resume(i) {
    const { error } = controlState(i);
    if (error) return fail(i, null, error);
    const res = await music.resume(i.guildId);
    if (res.ok) return reply(i, 'Lecture reprise', 'La musique continue.');
    if (res.reason === 'already') return fail(i, null, 'La musique joue déjà.');
    if (res.reason === 'notready') return fail(i, null, "La musique n'est pas encore prête, réessaie dans un instant.");
    return fail(i, null, "Aucune musique n'est en cours.");
  },

  async skip(i) {
    const { error } = controlState(i);
    if (error) return fail(i, null, error);
    const res = await music.skip(i.guildId);
    if (!res.ok) return fail(i, null, "Aucune musique n'est en cours.");
    return reply(i, 'Musique passée', 'Place à la suite de la file.');
  },

  async back(i) {
    const s = music.getState(i.guildId);
    if (!s) return fail(i, null, "Aucune musique n'est en cours.");
    const vc = i.member?.voice?.channel;
    if (!vc || vc.id !== s.voiceChannelId) return fail(i, null, 'Tu dois être dans le même salon vocal que le bot.');
    const res = await music.back(i.guildId);
    if (res.reason === 'none') return fail(i, null, "Il n'y a pas de musique précédente.");
    if (!res.ok) return fail(i, null, 'Impossible de revenir en arrière.');
    return reply(i, 'Musique précédente', 'Lecture de la musique précédente.');
  },

  async jump(i) {
    const position = i.options.getInteger('position', true);
    const { error } = controlState(i);
    if (error) return fail(i, null, error);
    const s = music.getState(i.guildId);
    if (position > s.queue.length) {
      return fail(i, null, s.queue.length
        ? `La file contient **${s.queue.length}** musique${s.queue.length > 1 ? 's' : ''}.`
        : 'La file est vide.');
    }
    const target = s.queue[position - 1];
    try {
      await s.player.skip(position, false);
    } catch {
      return fail(i, null, 'Impossible de passer à cette musique.');
    }
    return reply(i, 'Musique suivante', `Lecture de ${music.trackLine(target)}`, { thumb: music.trackArt(target) });
  },

  async seek(i) {
    const raw = i.options.getString('position', true);
    const seconds = parseTime(raw);
    if (seconds == null || seconds < 0) return fail(i, null, 'Utilisation : `/seek position:<mm:ss ou secondes>`');
    const { error, s } = controlState(i);
    if (error) return fail(i, null, error);
    if (s.current.isLive) return fail(i, null, 'Impossible de se déplacer dans un direct.');
    if (s.current.duration && seconds > s.current.duration) {
      return fail(i, null, `Cette musique dure **${music.fmtDuration(s.current.duration)}**.`);
    }
    try {
      await s.player.seek(seconds * 1000);
    } catch {
      return fail(i, null, 'Impossible de se déplacer dans la musique.');
    }
    return reply(i, 'Position changée', `Lecture à **${music.fmtDuration(seconds)}**.`);
  },

  async stop(i) {
    // Le bot reste 2 minutes en vocal apres la fin de la file : /stop doit pouvoir le faire partir.
    const s = music.getState(i.guildId);
    if (!s) return fail(i, null, "Aucune musique n'est en cours.");
    const vc = i.member?.voice?.channel;
    if (!vc || vc.id !== s.voiceChannelId) {
      return fail(i, null, 'Tu dois être dans le même salon vocal que le bot.');
    }
    await music.stop(i.guildId);
    return reply(i, 'Lecture arrêtée', 'Je quitte le salon vocal.');
  },

  async queue(i) {
    const s = music.getState(i.guildId);
    if (!s || (!s.current && !s.queue.length)) return fail(i, 'File d\'attente', 'La file est vide.');
    const blocks = [];
    if (s.current) blocks.push(`**En cours**\n${music.trackLine(s.current)}`);
    if (s.queue.length) {
      const shown = s.queue.slice(0, 15);
      const lines = shown.map((t, n) => {
        const dur = t.isLive ? ' · live' : (t.duration ? ` · ${music.fmtDuration(t.duration)}` : '');
        return `**${n + 1}.** ${t.title}${dur}`;
      });
      if (s.queue.length > shown.length) lines.push(`-# … et ${s.queue.length - shown.length} autres`);
      blocks.push(`**À suivre (${s.queue.length})**\n${fit(lines, 2600)}`);
    }
    const total = s.queue.reduce((acc, t) => acc + (t.duration || 0), 0);
    blocks.push([
      total ? `**Durée de la file :** ${music.fmtLong(total)}` : null,
      `**Boucle :** ${LOOP_LABELS[s.loop]} · **Volume :** ${s.volume}%`,
    ].filter(Boolean).join('\n'));
    return reply(i, 'File d\'attente', blocks, { thumb: music.trackArt(s.current) });
  },

  async nowplaying(i) {
    const s = music.getState(i.guildId);
    if (!s || !s.current) return fail(i, null, "Aucune musique n'est en cours.");
    const blocks = [music.trackLine(s.current)];
    if (s.volume !== 100 || s.loop !== 'off') {
      blocks.push(`**Volume :** ${s.volume}% · **Boucle :** ${LOOP_LABELS[s.loop]} · **File :** ${s.queue.length}`);
    }
    return reply(i, 'Musique en cours', blocks, { thumb: music.trackArt(s.current) });
  },

  async history(i) {
    const prev = music.getPrevious(i.guildId);
    if (!prev.length) return fail(i, null, "Aucune musique n'a encore été jouée.");
    const lines = prev.slice(0, 15).map((t, n) => `**${n + 1}.** ${t.title}`);
    return reply(i, 'Historique', fit(lines, 3300));
  },

  async lyrics(i) {
    const s = music.getState(i.guildId);
    if (!s || !s.current) return fail(i, null, "Aucune musique n'est en cours.");
    await i.deferReply();
    const res = await fetchLyrics(s.current).catch(() => null);
    if (!res) return fail(i, null, 'Aucune parole trouvée pour cette musique.');
    const text = res.text.length > 3500 ? `${res.text.slice(0, 3500)}\n-# … paroles tronquées` : res.text;
    return reply(i, `Paroles : ${s.current.title}`, text);
  },

  async loop(i) {
    const mode = i.options.getString('mode');
    if (!mode) {
      const s = music.getState(i.guildId);
      return reply(i, 'Boucle', `Mode actuel : **${LOOP_LABELS[s?.loop || 'off']}**\nChange-le avec \`/loop mode:...\``);
    }
    const { error } = controlState(i);
    if (error) return fail(i, null, error);
    await music.setLoop(i.guildId, mode);
    return reply(i, 'Boucle', `Mode : **${LOOP_LABELS[mode]}**`);
  },

  async radio(i) {
    const asked = i.options.getString('etat');
    const on = asked ? asked === 'on' : !music.isRadio(i.guildId);
    // Pendant une écoute, seuls ceux qui sont dans le vocal décident.
    if (music.getState(i.guildId)) {
      const { error } = controlState(i);
      if (error) return fail(i, null, error);
    }
    music.setRadio(i.guildId, on);
    return reply(i, 'Suite automatique', on
      ? 'Activée : quand la file est vide, je lance une musique proche de la dernière, tant que quelqu\'un écoute.'
      : 'Désactivée : je m\'arrête à la fin de la file.');
  },

  async shuffle(i) {
    const { error } = controlState(i);
    if (error) return fail(i, null, error);
    const res = await music.shuffle(i.guildId);
    if (!res.ok) return fail(i, null, "Aucune musique n'est en cours.");
    if (res.count < 2) return fail(i, null, 'La file contient moins de 2 musiques à mélanger.');
    return reply(i, 'File mélangée', `**${res.count}** musiques mélangées.`);
  },

  async filter(i) {
    const name = i.options.getString('type');
    const s = music.getState(i.guildId);
    if (!name) {
      return reply(i, 'Filtre', `Filtre actuel : **${FILTER_LABELS[s?.filterName || 'off']}**\nChange-le avec \`/filter type:...\``);
    }
    const { error } = controlState(i);
    if (error) return fail(i, null, error);
    // Re-choisir le filtre déjà actif l'éteint (comme une bascule on/off).
    const target = s.filterName === name ? 'off' : name;
    const res = await music.setFilter(i.guildId, target);
    if (!res.ok) return fail(i, null, "Impossible d'appliquer ce filtre.");
    return reply(i, 'Filtre', `Filtre : **${FILTER_LABELS[res.filter]}**`);
  },

  async volume(i) {
    const value = i.options.getInteger('niveau', true);
    if (value < 0 || value > 100) return fail(i, null, 'Utilisation : `/volume niveau:<0-100>`');
    const { error } = controlState(i);
    if (error) return fail(i, null, error);
    const res = await music.setVolume(i.guildId, value);
    if (!res.ok) return fail(i, null, "Aucune musique n'est en cours.");
    return reply(i, 'Volume', `Volume réglé à **${res.volume}%**.`);
  },

  async remove(i) {
    const position = i.options.getInteger('position', true);
    const { error } = controlState(i);
    if (error) return fail(i, null, error);
    const res = await music.removeAt(i.guildId, position);
    if (!res.ok) {
      if (res.reason === 'range') {
        return fail(i, null, res.size
          ? `Position invalide. La file contient **${res.size}** musique${res.size > 1 ? 's' : ''}.`
          : 'La file est vide.');
      }
      return fail(i, null, "Aucune musique n'est en cours.");
    }
    return reply(i, 'Musique retirée', `**${res.track.title}** n'est plus dans la file.`);
  },

  async clear(i) {
    const { error } = controlState(i);
    if (error) return fail(i, null, error);
    const res = await music.clearQueue(i.guildId);
    if (!res.ok) return fail(i, null, "Aucune musique n'est en cours.");
    if (!res.count) return fail(i, null, 'La file est déjà vide.');
    return reply(i, 'File vidée', `**${res.count}** musique${res.count > 1 ? 's' : ''} retirée${res.count > 1 ? 's' : ''} de la file.`);
  },

  async save(i) {
    const s = music.getState(i.guildId);
    if (!s || !s.current) return fail(i, null, "Aucune musique n'est en cours.");
    try {
      await i.user.send(card({ title: 'Musique sauvegardée', body: music.trackLine(s.current), thumb: music.trackArt(s.current) }));
    } catch {
      return fail(i, null, "Je ne peux pas t'envoyer de message privé. Vérifie tes paramètres de confidentialité.");
    }
    return reply(i, 'Envoyé', 'Regarde tes messages privés.');
  },

  async ping(i, client) {
    const ping = Number(client?.ws?.ping);
    const label = Number.isFinite(ping) && ping >= 0 ? `${Math.round(ping)} ms` : 'en cours de mesure';
    return reply(i, 'Latence', `**Ping :** \`${label}\``);
  },

  async support(i) {
    return reply(i, 'Support', 'Une question, un souci ou une suggestion ? Rejoins le serveur support.', {
      rows: [linkRow('Rejoindre le support', SUPPORT_URL)],
    });
  },
};

// Point d'entrée commun des fichiers de commands/*.js.
async function run(name, i, client) {
  const handler = handlers[name];
  if (!handler) return;
  if (typeof client?.supportNotice === 'function' && i.channel) {
    // Même notice qu'avant avec les commandes à préfixe (non bloquant : on ne retarde pas la réponse).
    Promise.resolve().then(() => client.supportNotice(i.user, i.channel)).catch(() => {});
  }
  const refused = music.djRefusal(i, name);
  if (refused) return fail(i, null, refused);
  try {
    await handler(i, client);
  } catch (e) {
    console.error('[musique]', e);
    if (!i.replied && !i.deferred) {
      await safe(i.reply({ ...error(globalThis.__glowWhy?.(e) || 'Une erreur est survenue, réessaie dans un instant.'), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral }));
    } else if (i.deferred && !i.replied) {
      await fail(i, null, globalThis.__glowWhy?.(e) || 'Une erreur est survenue, réessaie dans un instant.');
    }
  }
}

module.exports = { HELP, LOOP_LABELS, handlers, run };
