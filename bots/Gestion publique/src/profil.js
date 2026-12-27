// Carte de profil en image : avatar, niveau, rang, pièces, invitations, couple.
const path = require('path');
const { PassThrough, Readable } = require('stream');
const P = require('pureimage');
const store = require('./store');
const { AttachmentBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags } = require('discord.js');
const { V2, ContainerBuilder } = require('./ui');

let fonts = false;
function loadFonts() { if (fonts) return; for (const w of [500, 600]) P.registerFont(path.join(__dirname, 'assets', 'fonts', `fredoka-${w}.ttf`), `Pf${w}`).loadSync(); fonts = true; }
const fmt = n => Number(n || 0).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ');

async function avatar(user) {
  try {
    const r = await fetch(user.displayAvatarURL({ extension: 'png', size: 256, forceStatic: true }), { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    return await P.decodePNGFromStream(Readable.from(Buffer.from(await r.arrayBuffer())));
  } catch { return null; }
}

async function card(member) {
  loadFonts();
  const g = member.guild.id, u = member.user;
  const lv = require('./levels'), ud = lv.userData(g, u.id), L = lv.levelFromXp(ud.xp), rank = lv.rankOf(g, u.id);
  const coins = store.peek(g, 'economie')?.users?.[u.id]?.coins || 0;
  let inv = 0; try { inv = require('./invites').stats(g, u.id).total; } catch {}
  const pair = store.peek(g, 'mariages')?.pairs?.[u.id];
  const partner = pair ? await member.guild.members.fetch(pair.with).catch(() => null) : null;

  const W = 900, H = 300, img = P.make(W, H), c = img.getContext('2d');
  c.fillStyle = '#151226'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#2a2350'; c.fillRect(0, 0, W, 90);
  c.fillStyle = '#8b5cf6'; c.fillRect(0, 88, W, 4);
  const av = await avatar(u);
  c.fillStyle = '#8b5cf6'; c.beginPath(); c.arc(130, 150, 94, 0, Math.PI * 2); c.fill();
  if (av) { c.save(); c.beginPath(); c.arc(130, 150, 88, 0, Math.PI * 2); c.clip(); c.drawImage(av, 42, 62, 176, 176); c.restore(); }
  c.fillStyle = '#ffffff'; c.font = '44px Pf600';
  c.fillText((member.displayName || u.username).slice(0, 22), 250, 62);
  c.fillStyle = '#c4b5fd'; c.font = '24px Pf500';
  c.fillText(`Niveau ${L.level}${rank ? `   ·   Rang #${rank}` : ''}`, 250, 135);
  c.fillStyle = '#2a2350'; c.fillRect(250, 150, 600, 22);
  c.fillStyle = '#8b5cf6'; c.fillRect(250, 150, Math.max(6, Math.round(600 * L.current / Math.max(1, L.needed))), 22);
  c.fillStyle = '#a1a1aa'; c.font = '18px Pf500'; c.fillText(`${fmt(L.current)} / ${fmt(L.needed)} XP`, 250, 196);
  const stat = (x, label, value) => { c.fillStyle = '#a1a1aa'; c.font = '18px Pf500'; c.fillText(label, x, 240); c.fillStyle = '#ffffff'; c.font = '28px Pf600'; c.fillText(String(value).slice(0, 18), x, 274); };
  stat(250, 'Pièces', fmt(coins)); stat(420, 'Invitations', fmt(inv)); stat(590, 'Messages', fmt(ud.messages));
  if (partner) stat(250 + 510, 'En couple', (partner.displayName || '').slice(0, 9));
  const out = new PassThrough(), parts = []; out.on('data', d => parts.push(d));
  await P.encodePNGToStream(img, out);
  return Buffer.concat(parts);
}

async function profil(i) {
  const user = i.options.getUser('membre') || i.user;
  const member = await i.guild.members.fetch(user.id).catch(() => null);
  if (!member) return i.reply({ components: [require('./ui').card(null, ['Ce membre n’est pas sur le serveur.'])], flags: V2 | MessageFlags.Ephemeral });
  if (!i.viaPrefix) await i.deferReply();
  const file = new AttachmentBuilder(await card(member), { name: 'profil.png' });
  const c = new ContainerBuilder().addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://profil.png')));
  const p = { components: [c], files: [file], flags: V2 };
  return i.viaPrefix ? i.reply(p) : i.editReply(p);
}

module.exports = { profil, card };
