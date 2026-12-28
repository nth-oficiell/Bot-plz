// Carte de profil en image : avatar, niveau, rang, pièces, invitations, couple.
const { Readable } = require('stream');
const P = require('pureimage');
const store = require('./store');
const { toile, has } = require('./toile');
const { AttachmentBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags } = require('discord.js');
const { V2, ContainerBuilder } = require('./ui');

const clean = t => [...String(t || '').normalize('NFKC')].filter(has).join('').replace(/\s+/g, ' ').trim(); // la police n'a que l'alphabet latin
const fmt = n => Number(n || 0).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ');

const photos = new Map(); // adresse -> photo : l'adresse change quand la photo change
async function avatar(user) {
  const url = user.displayAvatarURL({ extension: 'png', size: 256, forceStatic: true });
  if (photos.has(url)) return photos.get(url);
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const img = await P.decodePNGFromStream(Readable.from([Buffer.from(await r.arrayBuffer())]));
    // Les parties transparentes prennent la couleur de la carte.
    const d = img.data;
    for (let k = 0; k < d.length; k += 4) if (d[k + 3] < 255) { const a = d[k + 3] / 255; [0x15, 0x12, 0x26].forEach((c, n) => { d[k + n] = c + (d[k + n] - c) * a; }); }
    if (photos.size >= 60) photos.delete(photos.keys().next().value);
    photos.set(url, img);
    return img;
  } catch { return null; }
}

async function card(member) {
  const g = member.guild.id, u = member.user;
  const lv = require('./levels'), ud = lv.userData(g, u.id), L = lv.levelFromXp(ud.xp), rank = lv.rankOf(g, u.id);
  const coins = store.peek(g, 'economie')?.users?.[u.id]?.coins || 0;
  let inv = 0; try { inv = require('./invites').stats(g, u.id).total; } catch {}
  const pair = store.peek(g, 'mariages')?.pairs?.[u.id];
  const [partner, av] = await Promise.all([pair ? member.guild.members.fetch(pair.with).catch(() => null) : null, avatar(u)]);

  const c = toile(900, 300);
  c.box(0, 0, 900, 300, '#151226');
  c.box(0, 0, 900, 90, '#2a2350');
  c.box(0, 88, 900, 4, '#8b5cf6');
  c.disc(130, 150, 94, '#8b5cf6');
  if (av) c.disc(130, 150, 88, null, av);
  c.text(clean(member.displayName) || clean(u.username), 250, 62, 44, '#ffffff', { max: 620 });
  c.text(`Niveau ${L.level}${rank ? `   ·   Rang #${rank}` : ''}`, 250, 135, 24, '#c4b5fd', { w: 500 });
  c.box(250, 150, 600, 22, '#2a2350', 11);
  c.box(250, 150, Math.max(22, Math.round(600 * L.current / Math.max(1, L.needed))), 22, '#8b5cf6', 11);
  c.text(`${fmt(L.current)} / ${fmt(L.needed)} XP`, 250, 196, 18, '#a1a1aa', { w: 500 });
  const stat = (x, label, value, max = 160) => { c.text(label, x, 240, 18, '#a1a1aa', { w: 500 }); c.text(value, x, 274, 28, '#ffffff', { max }); };
  stat(250, 'Pièces', fmt(coins)); stat(420, 'Invitations', fmt(inv)); stat(590, 'Messages', fmt(ud.messages));
  if (partner) stat(760, 'En couple', clean(partner.displayName) || 'Membre', 130);
  return c.png();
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

module.exports = { profil, card, avatar, clean };
