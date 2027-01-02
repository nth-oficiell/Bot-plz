// Vérification par image : un message avec un bouton, le membre recopie le code de l'image et reçoit le rôle.
const crypto = require('crypto');
const path = require('path');
const { PassThrough } = require('stream');
const { PermissionFlagsBits: P } = require('discord.js');
const db = require('./db');
const { isSystem } = require('./perms');
const { fiche, note, quiet, btn, buttons, form } = require('./kit');

const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', LONG = 5, TRIES = 3;
// Le rôle est donné à toute personne qui recopie un code : il ne doit donner aucun pouvoir.
const POWERS = [P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.ManageWebhooks, P.BanMembers, P.KickMembers, P.ModerateMembers, P.ManageMessages, P.MentionEveryone];
const pending = new Map();
let canvas = null;
function lib() {
  if (!canvas) { canvas = require('pureimage'); canvas.registerFont(path.join(__dirname, '..', 'assets', 'fonts', 'fredoka-600.ttf'), 'Cap').loadSync(); }
  return canvas;
}

async function image(code) {
  const P5 = lib(), W = 360, H = 120, img = P5.make(W, H), c = img.getContext('2d');
  const rnd = (a, b) => a + crypto.randomInt(0, 1000) / 1000 * (b - a), grey = () => crypto.randomInt(90, 190);
  c.fillStyle = '#1e1f22'; c.fillRect(0, 0, W, H);
  for (let k = 0; k < 7; k++) { const g = grey(); c.strokeStyle = `rgba(${g},${g},${g},0.6)`; c.lineWidth = rnd(1, 3); c.beginPath(); c.moveTo(rnd(0, W), rnd(0, H)); c.lineTo(rnd(0, W), rnd(0, H)); c.stroke(); }
  c.font = '64px Cap';
  [...code].forEach((ch, k) => { c.fillStyle = ['#ffffff', '#d5d7da', '#eceef0', '#c3c6ca'][k % 4]; c.save(); c.translate(30 + k * 62, rnd(78, 95)); c.rotate(rnd(-0.35, 0.35)); c.fillText(ch, 0, 0); c.restore(); });
  for (let k = 0; k < 250; k++) { c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(rnd(0, W), rnd(0, H), 2, 2); }
  const out = new PassThrough(), parts = [];
  out.on('data', (d) => parts.push(d));
  await P5.encodePNGToStream(img, out);
  return Buffer.concat(parts);
}

const config = (guildId) => db.guild(guildId).captcha || null; // { role, channel, message }

// Ce qui empêche de donner ce rôle, ou null.
function problem(guild, member, role) {
  if (!role || role.managed || role.id === guild.id) return 'Choisis un rôle normal, à donner après la vérification.';
  if (role.permissions.any(POWERS)) return 'Ce rôle a des permissions de modération : tout le monde pourrait les avoir en recopiant un code. Choisis un rôle simple.';
  if (role.position >= guild.members.me.roles.highest.position) return 'Ce rôle est au-dessus du mien : monte mon rôle dans la liste des rôles du serveur.';
  if (member.id !== guild.ownerId && !isSystem(member.id) && role.position >= member.roles.highest.position) return 'Ce rôle est au-dessus du tien, ou à la même hauteur.';
  return null;
}

// Envoie le message de vérification. Renvoie la phrase à afficher.
async function install(guild, member, role, channel) {
  const why = problem(guild, member, role);
  if (why) return why;
  const sent = await channel.send(fiche({
    title: 'Vérification', sub: 'Pour accéder au serveur, montre que tu n’es pas un robot : clique sur le bouton et recopie le code de l’image.',
    rows: [buttons(btn('captcha:go', 'Vérifier'))],
  })).catch(() => null);
  if (!sent) return `Je ne peux pas écrire dans <#${channel.id}> : vérifie mes permissions dans ce salon.`;
  await remove(guild);
  db.guild(guild.id).captcha = { role: role.id, channel: channel.id, message: sent.id };
  db.save();
  return `C’est prêt dans <#${channel.id}>. Les membres vérifiés reçoivent <@&${role.id}>.`;
}
async function remove(guild) {
  const c = config(guild.id);
  db.guild(guild.id).captcha = null;
  db.save();
  if (c?.message) await guild.channels.cache.get(c.channel)?.messages.delete(c.message).catch(() => {});
}

// Les boutons du message, ouverts à tous.
async function handle(i, [action]) {
  const cfg = config(i.guild.id), say = (text) => i.reply(quiet(note(text)));
  if (!cfg) return say('La vérification n’est plus en place ici.');
  if (i.member.roles.cache.has(cfg.role)) return say('Tu as déjà passé la vérification.');
  const key = `${i.guild.id}:${i.user.id}`;
  if (action === 'go') {
    const code = Array.from({ length: LONG }, () => CHARS[crypto.randomInt(0, CHARS.length)]).join('');
    if (pending.size > 5000) for (const [k, p] of pending) if (p.until < Date.now()) pending.delete(k);
    pending.set(key, { code, until: Date.now() + 5 * 60_000, tries: 0 });
    return i.reply(quiet(fiche({ title: 'Recopie ce code', parts: [{ images: ['attachment://captcha.png'] }], rows: [buttons(btn('captcha:type', 'Écrire le code'))], files: [{ name: 'captcha.png', data: await image(code) }] })));
  }
  if (action === 'type') return i.showModal(form('captcha:code', 'Vérification', [{ id: 'code', label: 'Le code de l’image', need: true, max: LONG }]));
  if (action !== 'code') return;
  const p = pending.get(key);
  if (!p || p.until < Date.now()) { pending.delete(key); return say('Le code a expiré. Clique encore sur « Vérifier ».'); }
  if (i.fields.getTextInputValue('code').trim().toUpperCase() !== p.code) {
    const left = TRIES - ++p.tries;
    if (left <= 0) { pending.delete(key); return say('Trois erreurs : clique encore sur « Vérifier » pour un nouveau code.'); }
    return say(`Ce n’est pas le bon code. Encore ${left} essai${left > 1 ? 's' : ''}.`);
  }
  pending.delete(key);
  // Le rôle a pu recevoir des permissions de modération depuis l’installation.
  if (i.guild.roles.cache?.get(cfg.role)?.permissions.any(POWERS)) return say('Le rôle de vérification donne maintenant des permissions de modération, je ne le distribue pas. Préviens le staff.');
  try { await i.member.roles.add(cfg.role, 'Vérification réussie'); } catch { return say('Le code est bon, mais je n’arrive pas à donner le rôle. Préviens le staff.'); }
  return say('C’est bon, bienvenue !');
}

module.exports = { config, problem, install, remove, handle, image };
