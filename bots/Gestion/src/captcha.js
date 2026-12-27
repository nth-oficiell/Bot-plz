// Captcha en image : un message avec un bouton « Vérifier » ; le membre recopie le code de l'image et reçoit le rôle.
const crypto = require('crypto');
const path = require('path');
const { PassThrough } = require('stream');
const P = require('pureimage');
const store = require('./store');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits, AttachmentBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const { card, V2 } = require('./ui');

const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const pending = new Map();
let font = null;
function loadFont() { if (!font) { font = P.registerFont(path.join(__dirname, 'assets', 'fonts', 'fredoka-600.ttf'), 'Cap'); font.loadSync(); } }

async function image(code) {
  loadFont();
  const W = 360, H = 120, img = P.make(W, H), c = img.getContext('2d');
  c.fillStyle = '#1e1b2e'; c.fillRect(0, 0, W, H);
  const rnd = (a, b) => a + crypto.randomInt(0, 1000) / 1000 * (b - a);
  for (let k = 0; k < 7; k++) { c.strokeStyle = `rgba(${crypto.randomInt(90, 200)},${crypto.randomInt(90, 200)},255,0.6)`; c.lineWidth = rnd(1, 3); c.beginPath(); c.moveTo(rnd(0, W), rnd(0, H)); c.lineTo(rnd(0, W), rnd(0, H)); c.stroke(); }
  c.font = '64px Cap';
  [...code].forEach((ch, k) => { c.fillStyle = ['#f5f3ff', '#c4b5fd', '#fde68a', '#a7f3d0'][k % 4]; c.save(); c.translate(30 + k * 62, rnd(78, 95)); c.rotate(rnd(-0.35, 0.35)); c.fillText(ch, 0, 0); c.restore(); });
  for (let k = 0; k < 250; k++) { c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(rnd(0, W), rnd(0, H), 2, 2); }
  const out = new PassThrough(), parts = [];
  out.on('data', d => parts.push(d));
  await P.encodePNGToStream(img, out);
  return Buffer.concat(parts);
}

const box = (parts, rows = []) => card(0x5865F2, parts, rows);
const secret = t => ({ components: [box([t])], flags: V2 | MessageFlags.Ephemeral });

async function setup(i) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) return i.reply(secret('Il faut la permission « Gérer les rôles ».'));
  const role = i.options.getRole('role'), ch = i.options.getChannel('salon') || i.channel;
  if (!role || role.managed || role.id === i.guildId) return i.reply(secret('Choisis un rôle à donner après la vérification.'));
  if (role.position >= i.guild.members.me.roles.highest.position) return i.reply(secret('Ce rôle est au-dessus du mien : monte mon rôle dans la liste.'));
  if (require('./slash-core').roleAbove(i, role)) return i.reply(secret('Ce rôle est au-dessus ou égal à ton rôle le plus haut.'));
  store.set(i.guildId, 'captcha', { role: role.id, channel: ch.id });
  const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('cap_go').setLabel('Vérifier').setStyle(ButtonStyle.Success));
  await ch.send({ components: [box(['## Vérification', 'Pour accéder au serveur, prouve que tu n’es pas un robot : clique sur le bouton et recopie le code de l’image.'], [row])], flags: V2 });
  return i.reply(secret(`C’est prêt dans <#${ch.id}>. Les membres vérifiés reçoivent <@&${role.id}>.`));
}

async function onInteraction(i) {
  const cfg = store.peek(i.guildId, 'captcha');
  // Module coupé depuis le site : plus de vérification sur ce serveur.
  if ((i.client.panelConf?.(i.guildId)?.cmdModsOff || []).includes('captcha')) return i.reply(secret('La vérification est désactivée sur ce serveur.'));
  if (!cfg) return i.reply(secret('La vérification n’est plus configurée ici.'));
  if (i.member.roles.cache.has(cfg.role)) return i.reply(secret('Tu es déjà vérifié·e.'));
  if (i.customId === 'cap_go') {
    const code = Array.from({ length: 5 }, () => CHARS[crypto.randomInt(0, CHARS.length)]).join('');
    pending.set(`${i.guildId}:${i.user.id}`, { code, until: Date.now() + 5 * 60_000, tries: 0 });
    const file = new AttachmentBuilder(await image(code), { name: 'captcha.png' });
    const c = box(['## Recopie ce code']).addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://captcha.png')))
      .addActionRowComponents(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('cap_type').setLabel('Écrire le code').setStyle(ButtonStyle.Primary)));
    return i.reply({ components: [c], files: [file], flags: V2 | MessageFlags.Ephemeral });
  }
  if (i.customId === 'cap_type') {
    const m = new ModalBuilder().setCustomId('cap_modal').setTitle('Vérification')
      .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('code').setLabel('Le code de l’image').setStyle(TextInputStyle.Short).setMinLength(5).setMaxLength(5).setRequired(true)));
    return i.showModal(m);
  }
  if (i.customId === 'cap_modal') {
    const k = `${i.guildId}:${i.user.id}`, p = pending.get(k);
    if (!p || p.until < Date.now()) { pending.delete(k); return i.reply(secret('Le code a expiré. Reclique sur « Vérifier ».')); }
    if (i.fields.getTextInputValue('code').trim().toUpperCase() !== p.code) {
      if (++p.tries >= 3) { pending.delete(k); return i.reply(secret('Trois erreurs : reclique sur « Vérifier » pour un nouveau code.')); }
      return i.reply(secret(`Ce n’est pas le bon code. Encore ${3 - p.tries} essai${3 - p.tries > 1 ? 's' : ''}.`));
    }
    pending.delete(k);
    try { await i.member.roles.add(cfg.role, 'Captcha réussi'); } catch { return i.reply(secret('Code bon, mais je n’arrive pas à donner le rôle. Préviens un admin.')); }
    return i.reply(secret('C’est bon, bienvenue !'));
  }
}

module.exports = { setup, onInteraction, image };
