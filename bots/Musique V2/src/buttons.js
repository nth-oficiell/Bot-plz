// Boutons persistants du panneau /controller (customId "musique:<action>").
// Chaque bouton répond en message privé éphémère et laisse le panneau intact :
// il ne faut jamais éditer le message du panneau lui-même.
const { MessageFlags } = require('discord.js');
const music = require('./music');
const { fetchLyrics } = require('./lyrics');
const { RED, card } = require('./v2');

const LOOP_LABELS = { off: 'désactivée', track: 'musique en cours', queue: 'file' };
const LOOP_ORDER = ['off', 'track', 'queue'];
const VOLUME_STEP = 10;

function controlState(i) {
  const s = music.getState(i.guildId);
  if (!s || !s.current) return { error: "Aucune musique n'est en cours." };
  const vc = i.member?.voice?.channel;
  if (!vc || vc.id !== s.voiceChannelId) return { error: 'Tu dois être dans le même salon vocal que le bot.' };
  return { s };
}

// Accuse réception (sans toucher au panneau) puis envoie un petit message éphémère.
async function ack(i, title, body, color) {
  try {
    if (!i.deferred && !i.replied) await i.deferUpdate();
  } catch {}
  const p = card({ title, body, color, footer: null });
  return i.followUp({
    components: p.components,
    flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  }).catch(() => {});
}

const handlers = {
  async back(i) {
    const s = music.getState(i.guildId);
    if (!s) return ack(i, null, "Aucune musique n'est en cours.", RED);
    const vc = i.member?.voice?.channel;
    if (!vc || vc.id !== s.voiceChannelId) return ack(i, null, 'Tu dois être dans le même salon vocal que le bot.', RED);
    const res = await music.back(i.guildId);
    if (res.reason === 'none') return ack(i, null, "Il n'y a pas de musique précédente.", RED);
    if (!res.ok) return ack(i, null, 'Impossible de revenir en arrière.', RED);
    return ack(i, 'Musique précédente', 'Lecture de la musique précédente.');
  },

  async toggle(i) {
    const { error, s } = controlState(i);
    if (error) return ack(i, null, error, RED);
    if (s.player?.paused) {
      const res = await music.resume(i.guildId);
      if (!res.ok) return ack(i, null, 'Impossible de reprendre la lecture.', RED);
      return ack(i, 'Lecture reprise', 'La musique continue.');
    }
    const res = await music.pause(i.guildId);
    if (!res.ok) return ack(i, null, 'Impossible de mettre en pause.', RED);
    return ack(i, 'Lecture en pause', 'Relance avec le bouton ⏯.');
  },

  async skip(i) {
    const { error } = controlState(i);
    if (error) return ack(i, null, error, RED);
    const res = await music.skip(i.guildId);
    if (!res.ok) return ack(i, null, "Aucune musique n'est en cours.", RED);
    return ack(i, 'Musique passée', 'Place à la suite de la file.');
  },

  async stop(i) {
    const s = music.getState(i.guildId);
    if (!s) return ack(i, null, "Aucune musique n'est en cours.", RED);
    const vc = i.member?.voice?.channel;
    if (!vc || vc.id !== s.voiceChannelId) return ack(i, null, 'Tu dois être dans le même salon vocal que le bot.', RED);
    await music.stop(i.guildId);
    return ack(i, 'Lecture arrêtée', 'Je quitte le salon vocal.');
  },

  async voldown(i) {
    const { error, s } = controlState(i);
    if (error) return ack(i, null, error, RED);
    const res = await music.setVolume(i.guildId, Math.max(0, s.volume - VOLUME_STEP));
    if (!res.ok) return ack(i, null, 'Impossible de changer le volume.', RED);
    return ack(i, 'Volume', `Volume réglé à **${res.volume}%**.`);
  },

  async volup(i) {
    const { error, s } = controlState(i);
    if (error) return ack(i, null, error, RED);
    const res = await music.setVolume(i.guildId, Math.min(100, s.volume + VOLUME_STEP));
    if (!res.ok) return ack(i, null, 'Impossible de changer le volume.', RED);
    return ack(i, 'Volume', `Volume réglé à **${res.volume}%**.`);
  },

  async shuffle(i) {
    const { error } = controlState(i);
    if (error) return ack(i, null, error, RED);
    const res = await music.shuffle(i.guildId);
    if (!res.ok) return ack(i, null, "Aucune musique n'est en cours.", RED);
    if (res.count < 2) return ack(i, null, 'La file contient moins de 2 musiques à mélanger.', RED);
    return ack(i, 'File mélangée', `**${res.count}** musiques mélangées.`);
  },

  async loop(i) {
    const { error, s } = controlState(i);
    if (error) return ack(i, null, error, RED);
    const next = LOOP_ORDER[(LOOP_ORDER.indexOf(s.loop) + 1) % LOOP_ORDER.length];
    await music.setLoop(i.guildId, next);
    return ack(i, 'Boucle', `Mode : **${LOOP_LABELS[next]}**`);
  },

  async queue(i) {
    const s = music.getState(i.guildId);
    if (!s || (!s.current && !s.queue.length)) return ack(i, 'File d\'attente', 'La file est vide.', RED);
    const shown = s.queue.slice(0, 10).map((t, n) => `**${n + 1}.** ${t.title}`);
    const extra = s.queue.length > shown.length ? [`-# … et ${s.queue.length - shown.length} autre(s)`] : [];
    const body = [s.current ? `**En cours**\n${music.trackLine(s.current)}` : null, [...shown, ...extra].join('\n') || null].filter(Boolean);
    return ack(i, 'File d\'attente', body);
  },

  async nowplaying(i) {
    const s = music.getState(i.guildId);
    if (!s || !s.current) return ack(i, null, "Aucune musique n'est en cours.", RED);
    return ack(i, 'Musique en cours', music.trackLine(s.current));
  },

  async lyrics(i) {
    const s = music.getState(i.guildId);
    if (!s || !s.current) return ack(i, null, "Aucune musique n'est en cours.", RED);
    try {
      if (!i.deferred && !i.replied) await i.deferUpdate();
    } catch {}
    const res = await fetchLyrics(s.current).catch(() => null);
    if (!res) return ack(i, null, 'Aucune parole trouvée pour cette musique.', RED);
    const text = res.text.length > 3500 ? `${res.text.slice(0, 3500)}\n-# … paroles tronquées` : res.text;
    return ack(i, `Paroles : ${s.current.title}`, text);
  },

  async save(i) {
    const s = music.getState(i.guildId);
    if (!s || !s.current) return ack(i, null, "Aucune musique n'est en cours.", RED);
    try {
      await i.user.send(card({ title: 'Musique sauvegardée', body: music.trackLine(s.current), thumb: music.trackArt(s.current) }));
    } catch {
      return ack(i, null, "Je ne peux pas t'envoyer de message privé. Vérifie tes paramètres de confidentialité.", RED);
    }
    return ack(i, 'Envoyé', 'Regarde tes messages privés.');
  },
};

// Point d'entrée : `customId` est tout ce qui suit "musique:" (voir events/interactionCreate.js).
async function run(action, i, client) {
  const handler = handlers[action];
  if (!handler) return;
  const refused = music.djRefusal(i, action);
  if (refused) return ack(i, null, refused, RED);
  try {
    await handler(i, client);
  } catch (e) {
    console.error('[musique:boutons]', e);
    await ack(i, null, globalThis.__glowWhy?.(e) || 'Une erreur est survenue, réessaie dans un instant.', RED);
  }
}

module.exports = { run };
