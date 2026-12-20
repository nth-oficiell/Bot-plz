const { PermissionFlagsBits } = require('discord.js');
const botconfig = require('./botconfig');
const ytdlp = require('./ytdlp');
const music = require('./music');
const { panel, note } = require('./v2');

const SUPPORT_URL = 'https://discord.gg/qc66WNmGfx';

const ALIASES = {
  play: 'play', p: 'play',
  pause: 'pause',
  resume: 'resume', reprise: 'resume',
  skip: 'skip', s: 'skip', next: 'skip',
  stop: 'stop', leave: 'stop', disconnect: 'stop', dc: 'stop',
  queue: 'queue', q: 'queue', file: 'queue', list: 'queue',
  nowplaying: 'nowplaying', np: 'nowplaying', playing: 'nowplaying',
  loop: 'loop', boucle: 'loop', repeat: 'loop',
  shuffle: 'shuffle', melange: 'shuffle',
  volume: 'volume', vol: 'volume',
  remove: 'remove', retirer: 'remove',
  clear: 'clear', vide: 'clear',
  help: 'help', aide: 'help',
  ping: 'ping',
  support: 'support',
};

const LOOPS = {
  off: 'off', none: 'off', non: 'off', desactive: 'off', '0': 'off',
  track: 'track', titre: 'track', musique: 'track', song: 'track', one: 'track', '1': 'track',
  queue: 'queue', file: 'queue', all: 'queue', '2': 'queue',
};

const LOOP_LABELS = { off: 'désactivée', track: 'musique en cours', queue: 'file' };

function prefix() {
  return botconfig.get().prefix;
}

function reply(message, title, body) {
  return message.reply(title ? panel(title, body) : note(body)).catch((e) => console.error('[musique]', e));
}

function controlState(message) {
  const s = music.getState(message.guildId);
  if (!s || !s.current) return { error: 'Aucune musique n\'est en cours.' };
  const vc = message.member?.voice?.channel;
  if (!vc || vc.id !== s.voiceChannelId) {
    return { error: 'Tu dois être dans le même salon vocal que le bot.' };
  }
  return { s };
}

function helpText() {
  const p = prefix();
  return [
    `**${p}play <titre ou lien>** : joue une musique (YouTube) ou l'ajoute à la file`,
    `**${p}pause** : met la lecture en pause`,
    `**${p}resume** : reprend la lecture`,
    `**${p}skip** : passe à la musique suivante`,
    `**${p}stop** : arrête la musique et déconnecte le bot`,
    `**${p}queue** : affiche la file d'attente`,
    `**${p}nowplaying** : affiche la musique en cours`,
    `**${p}loop [off|track|queue]** : boucle désactivée, sur la musique ou sur la file`,
    `**${p}shuffle** : mélange la file`,
    `**${p}volume <0-100>** : règle le volume`,
    `**${p}remove <position>** : retire une musique de la file`,
    `**${p}clear** : vide la file`,
    `**${p}help** : affiche cette aide`,
    `**${p}ping** : affiche la latence du bot`,
    `**${p}support** : lien du serveur support`,
    '',
    '**Commande slash :** `/mybot` (abonnement et lien d\'invitation)',
  ].join('\n');
}

async function play(message, client, args) {
  const query = args.join(' ').trim();
  const p = prefix();
  if (!query) return reply(message, null, `Utilisation : \`${p}play <titre ou lien>\``);
  const vc = message.member?.voice?.channel;
  if (!vc) return reply(message, 'Salon vocal requis', 'Tu dois être dans un salon vocal pour lancer de la musique.');

  const existing = music.getState(message.guildId);
  if (existing && existing.voiceChannelId !== vc.id) {
    return reply(message, 'Salon vocal', `Rejoins le salon <#${existing.voiceChannelId}> pour ajouter une musique.`);
  }
  if (existing && existing.queue.length >= music.MAX_QUEUE) {
    return reply(message, 'File pleine', `La file est limitée à ${music.MAX_QUEUE} musiques.`);
  }
  if (!existing) {
    const me = message.guild.members.me;
    const perms = vc.permissionsFor(me);
    if (perms && (!perms.has(PermissionFlagsBits.Connect) || !perms.has(PermissionFlagsBits.Speak))) {
      return reply(message, 'Permission manquante', "Je n'ai pas la permission de me connecter et de parler dans ce salon vocal.");
    }
  }

  message.channel.sendTyping?.().catch(() => {});
  let track;
  try {
    track = await ytdlp.search(query);
  } catch (e) {
    return reply(message, 'Recherche impossible', e.message);
  }
  // Garde la recherche d'origine pour pouvoir basculer sur SoundCloud si YouTube bloque le serveur.
  track.query = query;

  let res;
  try {
    res = music.enqueue({ guild: message.guild, voiceChannel: vc, textChannel: message.channel, track });
  } catch (e) {
    return reply(message, 'Lecture impossible', e.message);
  }
  if (!res.ok) return reply(message, 'File pleine', `La file est limitée à ${music.MAX_QUEUE} musiques.`);
  if (res.started) return reply(message, 'Lecture lancée', music.trackLine(track));
  return reply(message, 'Ajouté à la file', `${music.trackLine(track)}\n**Position :** ${res.position}`);
}

async function run(message, client, cmd, args) {
  const action = ALIASES[cmd];
  if (!action) return;
  const p = prefix();

  switch (action) {
    case 'play':
      return play(message, client, args);

    case 'pause': {
      const { error } = controlState(message);
      if (error) return reply(message, null, error);
      const res = music.pause(message.guildId);
      if (res.ok) return reply(message, null, '**Lecture mise en pause.**');
      if (res.reason === 'already') return reply(message, null, 'La musique est déjà en pause.');
      if (res.reason === 'notready') return reply(message, null, "La musique n'est pas encore prête, réessaie dans un instant.");
      return reply(message, null, "Aucune musique n'est en cours.");
    }

    case 'resume': {
      const { error } = controlState(message);
      if (error) return reply(message, null, error);
      const res = music.resume(message.guildId);
      if (res.ok) return reply(message, null, '**Lecture reprise.**');
      if (res.reason === 'already') return reply(message, null, 'La musique joue déjà.');
      if (res.reason === 'notready') return reply(message, null, "La musique n'est pas encore prête, réessaie dans un instant.");
      return reply(message, null, "Aucune musique n'est en cours.");
    }

    case 'skip': {
      const { error } = controlState(message);
      if (error) return reply(message, null, error);
      const res = music.skip(message.guildId);
      if (!res.ok) return reply(message, null, "Aucune musique n'est en cours.");
      return reply(message, null, '**Musique passée.**');
    }

    case 'stop': {
      const { error } = controlState(message);
      if (error) return reply(message, null, error);
      music.stop(message.guildId);
      return reply(message, null, '**Lecture arrêtée.** Je quitte le salon vocal.');
    }

    case 'queue': {
      const s = music.getState(message.guildId);
      if (!s || (!s.current && !s.queue.length)) return reply(message, 'File d\'attente', 'La file est vide.');
      const lines = [];
      if (s.current) lines.push(`**En cours :** ${music.trackLine(s.current)}`);
      if (s.queue.length) {
        const shown = s.queue.slice(0, 15);
        lines.push('', `**À suivre (${s.queue.length}) :**`);
        shown.forEach((t, i) => {
          const dur = t.isLive ? 'live' : (t.duration ? ` (${music.fmtDuration(t.duration)})` : '');
          lines.push(`**${i + 1}.** ${t.title}${dur}`);
        });
        if (s.queue.length > shown.length) lines.push(`... et ${s.queue.length - shown.length} autres`);
        const total = s.queue.reduce((acc, t) => acc + (t.duration || 0), 0);
        if (total) lines.push('', `**Durée totale de la file :** ${music.fmtLong(total)}`);
      }
      lines.push('', `**Boucle :** ${LOOP_LABELS[s.loop]} · **Volume :** ${s.volume}%`);
      return reply(message, 'File d\'attente', lines.join('\n'));
    }

    case 'nowplaying': {
      const s = music.getState(message.guildId);
      if (!s || !s.current) return reply(message, null, "Aucune musique n'est en cours.");
      const t = s.current;
      const lines = [music.trackLine(t)];
      if (s.volume !== 100 || s.loop !== 'off') {
        lines.push('', `**Volume :** ${s.volume}% · **Boucle :** ${LOOP_LABELS[s.loop]} · **File :** ${s.queue.length}`);
      }
      return reply(message, 'Musique en cours', lines.join('\n'));
    }

    case 'loop': {
      const arg = String(args[0] || '').toLowerCase();
      const s = music.getState(message.guildId);
      if (!arg) {
        return reply(message, 'Boucle', `Mode actuel : **${LOOP_LABELS[s?.loop || 'off']}**\nUtilisation : \`${p}loop off|track|queue\``);
      }
      const mode = LOOPS[arg];
      if (!mode) return reply(message, null, `Utilisation : \`${p}loop off|track|queue\``);
      const { error } = controlState(message);
      if (error) return reply(message, null, error);
      music.setLoop(message.guildId, mode);
      return reply(message, 'Boucle', `Mode : **${LOOP_LABELS[mode]}**`);
    }

    case 'shuffle': {
      const { error } = controlState(message);
      if (error) return reply(message, null, error);
      const res = music.shuffle(message.guildId);
      if (!res.ok) return reply(message, null, "Aucune musique n'est en cours.");
      if (res.count < 2) return reply(message, null, 'La file contient moins de 2 musiques à mélanger.');
      return reply(message, 'File mélangée', `**${res.count}** musiques mélangées.`);
    }

    case 'volume': {
      const raw = String(args[0] ?? '').trim();
      if (!raw) return reply(message, null, `Utilisation : \`${p}volume <0-100>\``);
      if (!/^\d{1,3}$/.test(raw) || Number(raw) < 0 || Number(raw) > 100) {
        return reply(message, null, `Utilisation : \`${p}volume <0-100>\``);
      }
      const { error } = controlState(message);
      if (error) return reply(message, null, error);
      const res = music.setVolume(message.guildId, Number(raw));
      if (!res.ok) return reply(message, null, "Aucune musique n'est en cours.");
      return reply(message, 'Volume', `Volume réglé à **${res.volume}%**.`);
    }

    case 'remove': {
      const raw = String(args[0] ?? '').trim();
      if (!/^\d{1,3}$/.test(raw)) return reply(message, null, `Utilisation : \`${p}remove <position>\``);
      const { error } = controlState(message);
      if (error) return reply(message, null, error);
      const res = music.removeAt(message.guildId, Number(raw));
      if (!res.ok) {
        if (res.reason === 'range') {
          return reply(message, null, res.size
            ? `Position invalide. La file contient **${res.size}** musique${res.size > 1 ? 's' : ''}.`
            : 'La file est vide.');
        }
        return reply(message, null, "Aucune musique n'est en cours.");
      }
      return reply(message, null, `**Retiré de la file :** ${res.track.title}`);
    }

    case 'clear': {
      const { error } = controlState(message);
      if (error) return reply(message, null, error);
      const res = music.clearQueue(message.guildId);
      if (!res.ok) return reply(message, null, "Aucune musique n'est en cours.");
      if (!res.count) return reply(message, null, 'La file est déjà vide.');
      return reply(message, 'File vidée', `**${res.count}** musique${res.count > 1 ? 's' : ''} retirée${res.count > 1 ? 's' : ''} de la file.`);
    }

    case 'help':
      return reply(message, 'Commandes musique', helpText());

    case 'ping': {
      const ping = Number(client?.ws?.ping);
      const label = Number.isFinite(ping) && ping >= 0 ? `${Math.round(ping)} ms` : 'en cours de mesure';
      return reply(message, 'Latence', `**Latence :** ${label}`);
    }

    case 'support':
      return reply(message, 'Support', `Serveur support : ${SUPPORT_URL}`);

    default:
      return;
  }
}

module.exports = { ALIASES, LOOPS, LOOP_LABELS, helpText, run };
