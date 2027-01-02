// Boutons et menu du lecteur (customId "musique:<action>"). La réponse est privée.
const { MessageFlags } = require('discord.js');
const music = require('./music');
const { RED, card } = require('./v2');
const { playerCard, queueCard } = require('./player');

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
  // Le menu de l’aide change de thème sur place.
  async help(i, client) {
    const p = await require('./commands').helpPage(i, client, i.values[0]);
    return i.update({ components: p.components }).catch(() => {});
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
    return ack(i, 'Lecture en pause', 'Relance avec le bouton « Reprendre » ou « Pause ».');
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

  // `mode` vient du menu ; sans lui (bouton « Boucle » des anciens panneaux), on passe au suivant.
  async loop(i, client, mode) {
    const { error, s } = controlState(i);
    if (error) return ack(i, null, error, RED);
    const next = LOOP_ORDER.includes(mode) ? mode : LOOP_ORDER[(LOOP_ORDER.indexOf(s.loop) + 1) % LOOP_ORDER.length];
    await music.setLoop(i.guildId, next);
    return ack(i, 'Boucle', `Mode : **${LOOP_LABELS[next]}**`);
  },

  async queue(i) {
    const s = music.getState(i.guildId);
    if (!s || (!s.current && !s.queue.length)) return ack(i, 'File d’attente', 'La file est vide.', RED);
    if (!i.deferred && !i.replied) await i.deferUpdate().catch(() => {});
    const p = queueCard(s);
    return i.followUp({ ...p, flags: p.flags | MessageFlags.Ephemeral }).catch(() => {});
  },

  // Pages de la file : le message de la file change sur place.
  async page(i, client, n) {
    const s = music.getState(i.guildId);
    if (!s) return ack(i, null, "Aucune musique n'est en cours.", RED);
    return i.update({ components: queueCard(s, n).components }).catch(() => {});
  },
};

// Après un clic : le lecteur est réécrit et le menu redevient libre (sinon le même choix ne repart pas).
// Un message de plus de 50 minutes n’est pas modifié (Discord le refuse vite, code 30046).
async function redraw(i, fromMenu) {
  const m = i.message;
  if (!m || Date.now() - m.createdTimestamp > 50 * 60_000) return;
  const s = music.getState(i.guildId);
  // Un message privé ne se modifie que par l’interaction, pas comme un message du salon.
  const edit = (p) => (m.flags?.has?.(MessageFlags.Ephemeral) ? i.webhook.editMessage(m.id, p) : m.edit(p)).catch(() => {});
  if (isPlayer(m) && s?.current) return edit({ components: playerCard(s).components });
  if (fromMenu) return edit({ components: m.components });
}
// Le lecteur se reconnaît à sa ligne « Durée » (pas la file).
const isPlayer = (m) => JSON.stringify(m.components).includes('**Durée :**');

// Point d'entrée : `id` est tout ce qui suit "musique:" (voir events/interactionCreate.js).
// Le menu vaut les boutons : sa valeur est le nom de l’action (`loop-track` : répéter le morceau).
async function run(id, i, client) {
  const fromMenu = id === 'menu';
  let [action, arg] = (fromMenu ? i.values[0] : id).split(/[:-]/);
  if (!Object.hasOwn(handlers, action)) return;
  const refused = music.djRefusal(i, action);
  if (refused) return ack(i, null, refused, RED);
  try {
    await handlers[action](i, client, arg);
    await redraw(i, fromMenu);
  } catch (e) {
    console.error('[musique:boutons]', e);
    await ack(i, null, globalThis.__glowWhy?.(e) || 'Une erreur est survenue, réessaie dans un instant.', RED);
  }
}

module.exports = { run };
