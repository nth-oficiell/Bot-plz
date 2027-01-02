// Rôles perso des boosters : qui booste assez (2 fois au départ) crée un seul rôle à son goût et le partage avec ses amis.
// Discord ne dit pas aux bots combien de fois un membre booste : on compte les messages « X vient de booster le serveur »,
// en direct et dans l'historique du salon système. Le staff peut aussi autoriser quelqu'un à la main.
// Le rôle créé n'a aucune permission. Il part si le membre ne booste plus, et ses choix sont gardés.
// +roleperso : réglages (boosts demandés, amis, placement, personnes autorisées).
const { AttachmentBuilder, MessageFlags, MessageType, PermissionFlagsBits: F, RoleSelectMenuBuilder, StringSelectMenuBuilder, SystemChannelFlagsBitField, UserSelectMenuBuilder } = require('discord.js');
const { card, V2, modal, short } = require('./ui');
const store = require('./store');
const P = require('./panneaux');

const { secret, row, btn } = P;
const KEY = 'roleperso', MINUTE = 60_000;
const conf = gid => store.get(gid, KEY, { min: 2, friends: 5, anchor: null, allow: [], users: {}, boosts: {} });
const minimum = gid => store.peek(gid, KEY)?.min || 2;
const NO_COLOR = 0x99AAB5; // gris des membres sans couleur

// ---------- Nombre de boosts ----------
const BOOST = new Set([MessageType.GuildBoost, MessageType.GuildBoostTier1, MessageType.GuildBoostTier2, MessageType.GuildBoostTier3]);
const times = m => Math.max(1, parseInt(m.content, 10) || 1); // « a boosté 3 fois » : le nombre est dans le message
// Un compte plus vieux que le début du boost actuel vient d'une ancienne série : il ne vaut plus rien.
const fresh = (b, since) => !!b && !(since && since > b.at + MINUTE);

function onMessage(m) {
  if (!m.guild || !BOOST.has(m.type)) return;
  const all = conf(m.guild.id).boosts, b = all[m.author.id];
  all[m.author.id] = { n: (fresh(b, m.member?.premiumSinceTimestamp) ? b.n : 0) + times(m), at: m.createdTimestamp };
  store.save();
}
function count(member) {
  const since = member.premiumSinceTimestamp, b = conf(member.guild.id).boosts[member.id];
  return since ? Math.max(1, fresh(b, since) ? b.n : 0) : 0;
}
const allowed = member => conf(member.guild.id).allow.includes(member.id);
const can = member => allowed(member) || count(member) >= minimum(member.guild.id);

// Relit les messages de boost du salon système (2000 messages au plus, une fois par heure).
const scanned = new Map();
async function scan(guild, force) {
  if (!force && Date.now() - (scanned.get(guild.id) || 0) < 3600_000) return null;
  scanned.set(guild.id, Date.now());
  const ch = guild.systemChannel, boosters = guild.members.cache.filter(m => m.premiumSinceTimestamp);
  if (!ch || !boosters.size) return 0;
  const oldest = Math.min(...boosters.map(m => m.premiumSinceTimestamp)) - MINUTE, found = {};
  let before, seen = 0;
  while (seen < 2000) {
    const page = await ch.messages.fetch({ limit: 100, before }).catch(() => null);
    if (!page?.size) break;
    for (const m of page.values()) {
      const since = BOOST.has(m.type) && boosters.get(m.author.id)?.premiumSinceTimestamp;
      if (!since || m.createdTimestamp < since - MINUTE) continue;
      const f = (found[m.author.id] ??= { n: 0, at: 0 });
      f.n += times(m); f.at = Math.max(f.at, m.createdTimestamp);
    }
    seen += page.size; before = page.last().id;
    if (page.size < 100 || page.last().createdTimestamp < oldest) break;
  }
  const all = conf(guild.id).boosts;
  for (const [uid, f] of Object.entries(found)) {
    const b = all[uid], n = fresh(b, boosters.get(uid).premiumSinceTimestamp) ? b.n : 0;
    if (f.n > n) all[uid] = f;
  }
  store.save();
  return Object.keys(found).length;
}

// ---------- Nom, couleurs, émoji ----------
const COLORS = { rouge: 0xED4245, rose: 0xFF7AB6, orange: 0xF59E0B, jaune: 0xFEE75C, vert: 0x57F287, bleu: 0x3B82F6, 'bleu ciel': 0x7DD3FC, 'bleu marine': 0x1E3A8A, turquoise: 0x2DD4BF, violet: 0x8B5CF6, mauve: 0xC4B5FD, marron: 0x92400E, beige: 0xE7D3B1, or: 0xD4AF37, blanc: 0xFFFFFF, gris: 0x99AAB5, noir: 0x010101 };
function color(text) {
  const t = String(text).trim().toLowerCase();
  if (t in COLORS) return COLORS[t];
  let h = t.replace(/^#|^0x/, '');
  if (/^[0-9a-f]{3}$/.test(h)) h = [...h].map(x => x + x).join('');
  return /^[0-9a-f]{6}$/.test(h) ? parseInt(h, 16) || 0x010101 : null; // pour Discord, 0 veut dire « pas de couleur »
}
const hex = c => `#${c.toString(16).padStart(6, '0').toUpperCase()}`;
// Lettres seules, sans accents ni polices fantaisie : « 𝓐𝓭𝓶𝓲𝓷 » et « Admin » se valent.
const plain = s => String(s).normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
function nameError(guild, name, own) {
  if (!/[^\s\p{C}\p{M}]/u.test(name)) return 'Écris un nom de rôle.';
  if (/https?:|discord\.gg|\.gg\//i.test(name)) return 'Un lien ne peut pas servir de nom de rôle.';
  const p = plain(name);
  if (/admin|moderat|^modo?s?$|fondat|owner|staff|proprietaire|^everyone$|^here$/.test(p)) return 'Ce nom ressemble à un rôle du staff, choisis-en un autre.';
  if (p && guild.roles.cache.some(r => r.id !== own && plain(r.name) === p)) return 'Un rôle du serveur porte déjà ce nom.';
  const words = store.peek(guild.id, 'automod')?.words;
  if (words?.length && require('./automod').badWord(name, words)) return 'Ce nom contient un mot interdit sur ce serveur.';
  return null;
}

const gradients = guild => guild.features.includes('ENHANCED_ROLE_COLORS');
const icons = guild => guild.features.includes('ROLE_ICONS');
const customId = e => e?.match(/^<a?:\w+:(\d+)>$/)?.[1];
function look(guild, u) {
  const id = customId(u.emoji);
  return {
    // Sans les icônes de rôle, un émoji classique se met devant le nom.
    name: !icons(guild) && u.emoji && !id ? `${u.emoji} ${u.name}` : u.name,
    colors: { primaryColor: u.c1, secondaryColor: (gradients(guild) && u.c2) || null },
    ...(icons(guild) ? { icon: id ? `https://cdn.discordapp.com/emojis/${id}.png?size=64` : null, unicodeEmoji: id ? null : u.emoji || null } : {}),
  };
}
// Ce que le serveur ne permet pas encore, dit à la personne.
function limits(guild, u) {
  return [
    u.c2 && !gradients(guild) ? 'Ton dégradé est gardé, mais ce serveur n’a pas les styles de rôle (3 boosts, à activer dans les paramètres du serveur). Pour l’instant, ton rôle a la première couleur.' : null,
    customId(u.emoji) && !icons(guild) ? 'Un émoji de serveur sur un rôle demande le niveau 2 de boost. Pour l’instant, prends un émoji classique : il se met devant le nom.' : null,
  ].filter(Boolean);
}

// ---------- Le rôle sur le serveur ----------
const MOD = [F.Administrator, F.ManageGuild, F.ManageRoles, F.ManageChannels, F.KickMembers, F.BanMembers, F.ModerateMembers, F.ManageMessages];
// Le plus haut possible : juste sous le repère choisi, sinon sous le premier rôle du staff, et toujours sous le rôle du bot.
async function place(guild, role) {
  const order = [...guild.roles.cache.values()].filter(r => r.id !== role.id).sort((a, b) => a.comparePositionTo(b));
  const at = f => { const n = order.findIndex(f); return n < 0 ? Infinity : n; };
  const top = at(r => r.id === guild.members.me.roles.highest.id), anchor = at(r => r.id === conf(guild.id).anchor);
  const staff = at(r => r.id !== guild.id && !r.managed && r.permissions.any(MOD));
  const to = Math.max(1, Math.min(top, anchor < Infinity ? anchor : staff, order.length));
  await role.setPosition(to, { reason: 'Rôle perso' });
}
const roleOf = (guild, uid) => guild.roles.cache.get(conf(guild.id).users[uid]?.role);

// Crée ou met à jour le rôle, puis le donne à son propriétaire et à ses amis.
async function apply(member) {
  const { guild } = member, u = conf(guild.id).users[member.id], reason = `Rôle perso de ${member.user.tag || member.user.username}`;
  let role = roleOf(guild, member.id);
  const write = opt => (role ? role.edit({ ...opt, reason }) : guild.roles.create({ ...opt, permissions: [], mentionable: false, hoist: false, reason }));
  const opt = look(guild, u), isNew = !role;
  let warn = null;
  role = await write(opt).catch(e => {
    if (!opt.icon) throw e;
    warn = 'Discord a refusé cet émoji comme icône (image trop lourde ou supprimée).';
    return write({ ...opt, icon: null });
  });
  u.role = role.id; store.save();
  if (isNew) await place(guild, role).catch(() => {});
  if (!member.roles.cache.has(role.id)) await member.roles.add(role, reason);
  if (isNew) for (const id of u.friends) await guild.members.fetch(id).then(m => m.roles.add(role, reason)).catch(() => {});
  return warn;
}
async function drop(guild, uid, reason) {
  const role = roleOf(guild, uid), u = conf(guild.id).users[uid];
  // Suppression refusée : on garde la trace du rôle, pour réessayer au prochain démarrage.
  const ok = !role || await role.delete(reason).then(() => true, e => e?.code === 10011 || (console.error('[roleperso]', e.message), false));
  if (u && ok) { u.role = null; store.save(); }
  return !!role && ok;
}
// Les rôles des autres que cette personne porte.
const received = member => Object.entries(conf(member.guild.id).users).filter(([, u]) => u.friends?.includes(member.id) && member.guild.roles.cache.has(u.role));

// Change la liste des amis : donne le rôle aux nouveaux, le retire à ceux enlevés. Renvoie ce qui n'a pas marché.
async function share(member, ids) {
  const { guild } = member, c = conf(guild.id), u = c.users[member.id], role = roleOf(guild, member.id), no = [];
  const keep = [];
  for (const id of ids.slice(0, c.friends)) {
    if (id === member.id) continue;
    if (u.friends.includes(id)) { keep.push(id); continue; }
    const m = await guild.members.fetch(id).catch(() => null);
    if (!m || m.user.bot) no.push(m ? 'Un bot ne peut pas avoir ton rôle.' : `<@${id}> n’est plus sur le serveur.`);
    else if (u.refused?.includes(id)) no.push(`<@${id}> a retiré ton rôle : tu ne peux plus le lui donner.`);
    else await m.roles.add(role, `Partagé par ${member.user.username}`).then(() => keep.push(id), () => no.push(`Je n’ai pas pu donner le rôle à <@${id}>.`));
  }
  for (const id of u.friends.filter(x => !keep.includes(x))) await guild.members.fetch(id).then(m => m.roles.remove(role, 'Rôle perso retiré')).catch(() => {});
  u.friends = keep; store.save();
  return no;
}

// ---------- Aperçu en image ----------
const mix = (a, b, t) => `#${[16, 8, 0].map(s => Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * t).toString(16).padStart(2, '0')).join('')}`;
async function preview(member, u) {
  const { toile, measure } = require('./toile'), { avatar, clean } = require('./profil');
  const c = toile(900, 280), photo = await avatar(member.user), end = gradients(member.guild) && u.c2 ? u.c2 : u.c1;
  const cut = (s, size, max) => { const cs = [...s]; while (cs.length > 1 && measure(cs.join(''), size) > max) cs.pop(); return cs.join('').trim(); };
  // Texte en dégradé : une couleur par lettre.
  const ink = (s, x, y, size) => { const w = measure(s, size) || 1; [...s].forEach((ch, n, all) => { const dx = measure(all.slice(0, n).join(''), size); c.text(ch, x + dx, y, size, mix(u.c1, end, (dx + measure(ch, size) / 2) / w)); }); return w; };
  const name = clean(member.displayName) || clean(member.user.username) || 'Membre', role = clean(u.name) || 'Ton rôle';
  [['#1a1a1e', '#2b2b31', '#e4e4e7', '#a1a1aa', 'Thème sombre'], ['#ffffff', '#ececef', '#27272a', '#71717a', 'Thème clair']].forEach(([bg, chip, text, soft, theme], n) => {
    const y = n * 140;
    c.box(0, y, 900, 140, bg);
    c.disc(76, y + 70, 36, hex(NO_COLOR)); if (photo) c.disc(76, y + 70, 36, null, photo);
    const shown = cut(name, 30, 360), w = ink(shown, 134, y + 64, 30);
    c.text('Aujourd’hui', 134 + w + 14, y + 64, 18, soft, { w: 500 });
    c.text('Voilà mon rôle perso !', 134, y + 98, 22, text, { w: 500 });
    const label = cut(role, 22, 220), size = measure(label, 22);
    c.box(840 - size - 44, y + 50, size + 60, 42, chip, 12);
    c.disc(840 - size - 22, y + 71, 9, mix(u.c1, end, 0.5));
    ink(label, 840 - size - 4, y + 79, 22);
    c.text(theme, 856, y + 30, 14, soft, { w: 500, align: 'right' });
  });
  return c.png();
}

// ---------- Panneau privé du membre ----------
async function mine(member, note) {
  const { guild } = member, c = conf(guild.id), u = c.users[member.id], role = can(member) ? roleOf(guild, member.id) : null, gifts = received(member);
  const list = [];
  if (can(member)) list.push([role ? 'edit' : 'make', role ? 'Modifier mon rôle' : 'Créer mon rôle', 'Nom, couleur ou dégradé, émoji']);
  if (role) list.push(['up', 'Placer mon rôle en haut', 'Le plus haut possible, sous le staff'], ['del', 'Supprimer mon rôle', 'Tes choix sont gardés']);
  for (const [uid, x] of gifts.slice(0, 20)) list.push([`leave.${uid}`, `Retirer « ${x.name} »`.slice(0, 100), 'Un rôle que quelqu’un t’a donné']);
  const files = [], parts = [`## ${P.emo(guild.client, `${P.CROWN} Ton rôle perso`)}`];
  if (role) {
    parts.push(`**Rôle :** <@&${role.id}>\n**Couleur :** \`${hex(u.c1)}\`${u.c2 ? ` vers \`${hex(u.c2)}\`` : ''}\n**Émoji :** ${u.emoji || 'aucun'}\n**Partagé avec :** ${u.friends.length ? u.friends.map(id => `<@${id}>`).join(', ') : 'personne'}${c.friends ? ` (${u.friends.length} sur ${c.friends})` : ''}`);
    const png = await preview(member, u).catch(e => { console.error('[roleperso]', e); return null; });
    if (png) { files.push(new AttachmentBuilder(png, { name: 'role.png' })); parts.push({ gallery: 'attachment://role.png' }); }
  } else if (can(member)) parts.push('Tu n’as pas encore de rôle perso. Choisis **Créer mon rôle** dans le menu : tu donnes un nom, une couleur (ou deux pour un dégradé) et un émoji si tu veux.');
  if (note) parts.push('-', `-# ${note}`);
  const rows = [];
  if (list.length) rows.push(row(new StringSelectMenuBuilder().setCustomId('rp_do').setPlaceholder('Que veux-tu faire ?').addOptions(list.map(([value, label, description]) => ({ value, label, description })))));
  if (role && c.friends) rows.push(row(new UserSelectMenuBuilder().setCustomId('rp_friends').setPlaceholder('Partager avec tes amis').setMinValues(0).setMaxValues(c.friends).setDefaultUsers(...u.friends.slice(0, c.friends))));
  return { components: [card(null, parts, rows)], files, attachments: [], flags: V2, allowedMentions: P.NONE };
}

// Pourquoi cette personne n'a pas encore droit au rôle.
function refusal(member) {
  const c = conf(member.guild.id), n = count(member);
  if (!n) return `Le rôle perso est réservé aux membres qui boostent **${P.nameOf(member.guild)}** ${c.min} fois. Merci d’avance si tu te lances !`;
  return `Il faut **${c.min} boosts**, et j’en ai compté **${n}** pour toi. Discord ne donne pas le nombre exact aux bots : je compte les messages de boost. S’il en manque un, demande au staff de t’autoriser.`;
}

const busy = new Set(), last = new Map();
async function onInteraction(i) {
  const id = i.customId, c = conf(i.guildId);

  if (id.startsWith('rp_s_')) {
    if (!P.isAdmin(i)) return i.reply(secret(P.NEED));
    const k = id.slice(5);
    if (k === 'scan') {
      await i.deferUpdate();
      const n = await scan(i.guild, true);
      return i.editReply({ components: [await P.page(i.guild, 'roleperso', i.user, n ? `Boosts recomptés pour ${n} membre${n > 1 ? 's' : ''}.` : 'Aucun message de boost trouvé dans le salon système.', 'boosts')], flags: V2, allowedMentions: P.NONE });
    }
    if (k === 'min' || k === 'friends') c[k] = Number(i.values[0]);
    if (k === 'anchor') c.anchor = i.values[0] || null;
    if (k === 'allow') {
      const gone = c.allow.filter(x => !i.values.includes(x));
      c.allow = [...i.values];
      for (const uid of gone) if (roleOf(i.guild, uid) && !i.guild.members.cache.get(uid)?.premiumSinceTimestamp) drop(i.guild, uid, 'Plus autorisé à avoir un rôle perso');
    }
    store.save();
    await P.back(i, 'roleperso', 'Enregistré.');
    return k === 'min' ? P.refresh(i.guild, 'roleperso') : undefined;
  }

  const { member, guild } = i, uid = i.user.id;
  if (id === 'rp_open') {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    if (!can(member) && member.premiumSinceTimestamp) await scan(guild);
    if (!can(member) && !received(member).length) return i.editReply({ ...secret(refusal(member)), flags: V2 });
    return i.editReply(await mine(member, can(member) ? null : refusal(member)));
  }

  const what = id === 'rp_do' ? i.values[0] : null;
  if (what?.startsWith('leave.')) {
    const u = c.users[what.slice(6)];
    await i.deferUpdate();
    if (u?.friends.includes(uid)) {
      u.friends = u.friends.filter(x => x !== uid); (u.refused ??= []).push(uid); store.save();
      await member.roles.remove(u.role, 'Retiré par le membre').catch(() => {});
    }
    return i.editReply(await mine(member, 'Rôle retiré. On ne pourra plus te le donner.'));
  }
  if (!can(member)) return i.reply(secret(refusal(member)));
  const u = c.users[uid];

  if (what === 'make' || what === 'edit') return i.showModal(modal('rp_form', what === 'make' ? 'Créer mon rôle' : 'Modifier mon rôle', [
    ['Nom du rôle', short('name', true, { max: 32, value: u?.name })],
    ['Couleur', short('c1', true, { max: 20, value: u && hex(u.c1), placeholder: 'Un nom (rose, violet…) ou un code #FF7AB6' })],
    ['Deuxième couleur, pour un dégradé', short('c2', false, { max: 20, value: u?.c2 ? hex(u.c2) : '', placeholder: 'Facultatif' })],
    ['Émoji', short('emoji', false, { max: 60, value: u?.emoji || '', placeholder: 'Facultatif. Exemple : 🌸 ou :nom:' })],
  ]));

  await i.deferUpdate();
  const show = async note => i.editReply(await mine(member, note));
  // Une action à la fois : deux clics rapides créeraient deux rôles, et Discord limite les changements de rôles.
  if (busy.has(uid) || Date.now() - (last.get(uid) || 0) < 3000) return show('Doucement, réessaie dans quelques secondes.');
  busy.add(uid);
  try {
    if (id === 'rp_form') {
      const val = f => i.fields.getTextInputValue(f).trim(), name = val('name').replace(/\s+/g, ' ');
      const c1 = color(val('c1')), c2 = val('c2') ? color(val('c2')) : null, emoji = val('emoji') ? require('./autoreact').parseEmojis(val('emoji'), guild)[0] : null;
      const why = nameError(guild, name, u?.role)
        || (c1 === null || (val('c2') && c2 === null) ? `Je ne connais pas cette couleur. Écris un code comme #FF7AB6, ou : ${Object.keys(COLORS).join(', ')}.` : null)
        || (val('emoji') && !emoji ? 'Je ne trouve pas cet émoji. Prends un émoji classique, ou un émoji de ce serveur écrit :nom:.' : null);
      if (why) return await show(why);
      c.users[uid] = { friends: [], ...u, name, c1, c2, emoji };
      const warn = await apply(member);
      return await show([u?.role ? 'Rôle modifié.' : 'Ton rôle est prêt !', warn, ...limits(guild, c.users[uid])].filter(Boolean).join(' '));
    }
    const role = roleOf(guild, uid);
    if (!role) return await show('Ton rôle n’existe plus. Choisis « Créer mon rôle » pour le refaire.');
    if (id === 'rp_friends') {
      const no = await share(member, i.values);
      return await show(no.length ? no.join(' ') : 'Partage enregistré.');
    }
    if (what === 'up') { await place(guild, role); return await show('Ton rôle est placé le plus haut possible.'); }
    if (what === 'del') return await show(await drop(guild, uid, 'Supprimé par son propriétaire') ? 'Rôle supprimé. Tes choix sont gardés si tu veux le refaire.' : 'Je n’arrive pas à supprimer ton rôle. Préviens un administrateur.');
  } catch (e) {
    return await show(`Ça n’a pas marché. ${globalThis.__glowWhy?.(e) || 'Vérifie que j’ai la permission « Gérer les rôles ».'}`);
  } finally { busy.delete(uid); last.set(uid, Date.now()); if (last.size > 500) last.clear(); }
}

// ---------- Réglages ----------
async function settings(guild) {
  const c = conf(guild.id), made = Object.entries(c.users).filter(([, u]) => guild.roles.cache.has(u.role));
  const muted = !guild.systemChannel || guild.systemChannelFlags?.has(SystemChannelFlagsBitField.Flags.SuppressPremiumSubscriptions);
  const todo = [
    muted ? '*À régler : les messages de boost sont coupés, je ne peux pas compter. Active-les dans les paramètres du serveur, partie « Messages système ».*' : null,
    guild.members.me?.permissions.has(F.ManageRoles) ? null : '*À régler : il me manque la permission « Gérer les rôles ».*',
  ].filter(Boolean);
  const place = `**Placement :** ${c.anchor && guild.roles.cache.has(c.anchor) ? `sous <@&${c.anchor}>` : 'sous le premier rôle du staff'}`;
  const allow = `**Autorisés à la main :** ${c.allow.length ? c.allow.map(id => `<@${id}>`).join(', ') : '*aucun*'}`;
  const pick = (id, placeholder, values, current, label) => row(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder)
    .addOptions(values.map(n => ({ label: label(n), value: String(n), default: n === current }))));
  return {
    lines: [`**Boosts demandés :** ${c.min}`, `**Amis par rôle :** ${c.friends}`, place, `**Rôles créés :** ${made.length}`, ...todo],
    parts: [
      ['boosts', 'Boosts et partage', 'Boosts demandés, amis, recompter', [
        { text: `**Boosts demandés :** ${c.min}`, rows: [pick('rp_s_min', 'Choisis le nombre de boosts', [1, 2, 3, 4, 5], c.min, n => `${n} boost${n > 1 ? 's' : ''}`)] },
        { text: `**Amis par rôle :** ${c.friends}`, rows: [pick('rp_s_friends', 'Choisis le nombre d’amis', [0, 1, 2, 3, 5, 10, 15, 25], c.friends, n => (n ? `${n} ami${n > 1 ? 's' : ''} par rôle` : 'Pas de partage'))] },
        { text: '**Compte des boosts**\n-# Discord ne le donne pas : je compte les messages de boost.', side: btn('rp_s_scan', 'Recompter') },
        `**Dégradés :** ${gradients(guild) ? 'disponibles' : '*il faut 3 boosts et les activer dans le serveur*'}\n**Émoji à côté du nom :** ${icons(guild) ? 'disponible' : '*il faut le niveau 2 de boost, en attendant il va dans le nom*'}`,
      ]],
      ['acces', 'Placement et autorisations', 'Où vont les rôles, qui est autorisé sans booster', [
        { text: place, rows: [row(new RoleSelectMenuBuilder().setCustomId('rp_s_anchor').setPlaceholder('Choisis un rôle : les rôles perso iront dessous').setMinValues(0).setMaxValues(1))] },
        { text: allow, rows: [row(new UserSelectMenuBuilder().setCustomId('rp_s_allow').setPlaceholder('Choisis les membres autorisés').setMinValues(0).setMaxValues(25).setDefaultUsers(...c.allow))] },
        ...todo,
      ]],
    ],
  };
}
const command = i => P.open(i, 'roleperso');

// ---------- Suivi ----------
// Plus de boost : le rôle part, les choix restent pour la prochaine fois.
async function lost(member) {
  if (!(await drop(member.guild, member.id, 'Le membre ne booste plus'))) return;
  await member.user?.send?.({ components: [card(null, ['## Rôle perso', `Tu ne boostes plus **${P.nameOf(member.guild)}**, ton rôle perso a donc été retiré. Tes choix sont gardés : tu le retrouveras si tu boostes à nouveau.`])], flags: V2 }).catch(() => {});
}
async function onMemberUpdate(old, member) {
  const c = store.peek(member.guild.id, KEY);
  if (!c || member.premiumSinceTimestamp) return;
  if (old?.premiumSinceTimestamp && c.boosts[member.id]) { delete c.boosts[member.id]; store.save(); }
  if (c.users[member.id]?.role && !allowed(member)) await lost(member);
}
async function onLeave(member) {
  const c = store.peek(member.guild.id, KEY);
  if (!c) return;
  for (const u of Object.values(c.users)) if (u.friends.includes(member.id)) { u.friends = u.friends.filter(x => x !== member.id); store.save(); }
  if (c.users[member.id]?.role) await drop(member.guild, member.id, 'Le membre est parti');
}
// Au démarrage : les membres partis ou qui ont arrêté de booster pendant que le bot était éteint.
async function start(client) {
  for (const gid of store.guildsWith(KEY)) {
    const guild = client.guilds.cache.get(gid);
    if (!guild) continue;
    for (const [uid, u] of Object.entries(conf(gid).users)) {
      if (!u.role) continue;
      const m = await guild.members.fetch(uid).catch(e => (e?.code === 10007 ? 'gone' : null));
      if (m === 'gone') await drop(guild, uid, 'Le membre est parti');
      else if (m && !m.premiumSinceTimestamp && !allowed(m)) await lost(m);
    }
  }
}

module.exports = { command, settings, onInteraction, onMessage, onMemberUpdate, onLeave, start, minimum, preview, conf, _test: { conf, color, nameError, count, can, scan, look } };
