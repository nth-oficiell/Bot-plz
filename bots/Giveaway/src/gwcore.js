// Moteur des giveaways, identique dans Giveaway, Gestion, Gestion publique et Gestion V4 (un essai vérifie la copie).
// Chaque bot ne donne que son rangement et ses droits : voir `bot` dans son fichier giveaway.js.
const crypto = require('crypto');
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, TextDisplayBuilder, SectionBuilder,
  ThumbnailBuilder, SeparatorBuilder, SeparatorSpacingSize, PermissionFlagsBits: P,
} = require('discord.js');

const V2 = 1 << 15;
const EPHEMERAL = 64;
const SILENT = 4096;
const TICK_MS = 5000;
const DAY = 86400000;
const KEEP_ENDED_MS = 30 * DAY;
const MIN_MS = 10 * 1000;
const MAX_MS = 60 * DAY;
const MAX_AGE = 50 * 60 * 1000; // Discord refuse vite de modifier un message de plus d’une heure (30046)
const MAX_CLAIM_ROUNDS = 5;
const PAGE = 15;
const DEFAULT_EMOJI = '🎉';
const NONE = { parse: [] };

// ---------- Messages ----------

const td = t => new TextDisplayBuilder().setContent(String(t).slice(0, 3800));
// Un texte écrit par quelqu’un part tel quel, sans icône ajoutée.
const brut = x => (globalThis.__glowBrut ? globalThis.__glowBrut(x) : x);
const button = (id, label) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary);
const row = (...c) => new ActionRowBuilder().addComponents(...c);

// blocs : textes, '-' (trait), sections ou lignes de boutons ; les vides sont ignorés.
function box(blocks, { ephemeral = false } = {}) {
  const c = new ContainerBuilder();
  for (const b of blocks.filter(Boolean)) {
    if (b === '-') c.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
    else if (typeof b === 'string') c.addTextDisplayComponents(td(b));
    else if (b instanceof TextDisplayBuilder) c.addTextDisplayComponents(b);
    else if (b instanceof SectionBuilder) c.addSectionComponents(b);
    else c.addActionRowComponents(b);
  }
  return { components: [c], flags: V2 | (ephemeral ? EPHEMERAL : 0), allowedMentions: NONE };
}
const say = text => box([text], { ephemeral: true });
const answer = (i, text) => i.reply(say(text)).catch(() => {});

function titled(text, thumb) {
  if (!thumb) return brut(td(text));
  return new SectionBuilder().addTextDisplayComponents(brut(td(text))).setThumbnailAccessory(new ThumbnailBuilder().setURL(thumb));
}

// ---------- Petits outils ----------

const ts = ms => Math.floor(ms / 1000);
const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
const mentions = ids => ids.map(id => `<@${id}>`).join(', ');
const roleList = ids => ids.map(id => `<@&${id}>`).join(', ');
const link = gw => `https://discord.com/channels/${gw.guildId}/${gw.channelId}/${gw.messageId}`;
const linkRow = gw => row(new ButtonBuilder().setLabel('Voir le giveaway').setStyle(ButtonStyle.Link).setURL(link(gw)));

function postedAt(gw) {
  if (gw.postedAt) return gw.postedAt;
  return /^\d{16,20}$/.test(gw.messageId) ? Number(BigInt(gw.messageId) >> 22n) + 1420070400000 : Date.now();
}
const old = gw => Date.now() - postedAt(gw) > MAX_AGE;

function parseEmoji(str) {
  const s = String(str || '').trim();
  const custom = s.match(/^<(a?):(\w+):(\d+)>$/);
  if (custom) return { animated: !!custom[1], name: custom[2], id: custom[3] };
  return /^\p{Extended_Pictographic}/u.test(s) ? { name: s } : null;
}
function emojiMatches(emoji, wanted) {
  const p = parseEmoji(wanted || DEFAULT_EMOJI);
  if (!p || !emoji) return false;
  return p.id ? emoji.id === p.id : emoji.name === p.name;
}

// « 1j 2h 30m » en millisecondes, null si ce n’est pas une durée.
function parseDuration(input) {
  const units = { s: 1000, m: 60000, min: 60000, h: 3600000, j: DAY, d: DAY };
  const s = String(input || '').trim().toLowerCase();
  if (!/^(\d+(?:[.,]\d+)?\s*(min|[smhjd])\s*)+$/.test(s)) return null;
  let total = 0;
  for (const [, n, u] of s.matchAll(/(\d+(?:[.,]\d+)?)\s*(min|[smhjd])/g)) total += Number(n.replace(',', '.')) * units[u];
  return total > 0 ? Math.round(total) : null;
}
function formatDuration(ms) {
  const s = Math.round(ms / 1000);
  const parts = [[Math.floor(s / 86400), 'j'], [Math.floor(s / 3600) % 24, 'h'], [Math.floor(s / 60) % 60, 'min'], [s % 60, 's']];
  return parts.filter(([n]) => n).map(([n, u]) => `${n} ${u}`).join(' ') || '0 s';
}

// Chances en plus : [{ roleId, entries }], 5 rôles au plus. Un membre garde son meilleur.
function cleanBonus(list) {
  const out = [];
  for (const b of Array.isArray(list) ? list : []) {
    const entries = Math.min(10, Math.max(1, parseInt(b?.entries, 10) || 1));
    if (!/^\d{5,25}$/.test(String(b?.roleId || '')) || entries < 2 || out.some(x => x.roleId === String(b.roleId))) continue;
    out.push({ roleId: String(b.roleId), entries });
    if (out.length >= 5) break;
  }
  return out;
}
const bonusLabel = list => cleanBonus(list).map(b => `<@&${b.roleId}> ×${b.entries}`).join(', ');
const weightOf = (member, bonus) => bonus.reduce((w, b) => (member?.roles?.cache?.has(b.roleId) ? Math.max(w, b.entries) : w), 1);

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Réglages du panneau, sous les noms attendus par create. Le gagnant imposé n’en fait pas partie.
function draftOptions(s) {
  return {
    durationMs: s.end || 12 * 3600000, winnersCount: s.winners ?? 1, mode: s.mode === 'button' ? 'button' : 'reaction',
    emoji: s.reaction || undefined, title: s.title || null, description: s.description || null, image: s.image || null,
    roleId: s.roleId || null, blockRoles: s.blockRoles, minAgeDays: s.minAgeDays || 0, joinDays: s.joinDays || 0,
    boostersOnly: !!s.boostersOnly, minMessages: s.minMessages || 0, needVoice: !!s.vocal, statusText: s.statut || null,
    bonus: s.bonus, pingRoleId: s.pingRoleId || null, claimMs: s.claimMs, dm: s.dm, showHost: !!s.lanceur,
  };
}

// Salon ou message supprimé (ou caché) : null. Une panne passagère remonte, on réessaiera.
const gone = e => { if (typeof e?.code === 'number') return null; throw e; };
const fetchChannel = async (guild, id) => {
  const ch = guild.channels.cache.get(id) || await guild.channels.fetch?.(id).catch(gone);
  return ch?.isTextBased?.() ? ch : null;
};
// null : le message n’existe plus. undefined : le bot ne peut pas le lire (droits), on ne dit pas qu’il est supprimé.
const fetchMessage = async (channel, id) => (channel
  ? channel.messages?.fetch(id).catch(e => { gone(e); return e.code === 10008 ? null : undefined; })
  : undefined);

module.exports = bot => {
  const running = new Set();
  const pending = new Map();
  let timer = null;

  const server = (client, guildId) => bot.server?.(client, guildId) || {};

  // ---------- Conditions ----------

  // Une seule liste pour l’affichage, le refus au clic et la vérification au tirage.
  function conditions(gw, conf) {
    const out = [];
    const add = (line, ok, you, they, drawOnly) => out.push({ line, ok, you, they, drawOnly });
    if (gw.roleId) add(`**Rôle demandé :** <@&${gw.roleId}>`, m => m.roles?.cache?.has(gw.roleId),
      `Tu dois avoir le rôle <@&${gw.roleId}> pour participer.`, `n’a pas le rôle <@&${gw.roleId}>`);
    const block = [...new Set([...(gw.blockRoles || []), ...(conf.block || [])])];
    if (block.length) add(`**Rôles exclus :** ${roleList(block)}`, m => !block.some(id => m.roles?.cache?.has(id)),
      'Un de tes rôles ne peut pas participer à ce giveaway.', 'a un rôle exclu');
    const age = Number(gw.minAgeDays) || 0;
    if (age > 0) add(`**Compte :** créé depuis au moins ${plural(age, 'jour')}`, m => Date.now() - (m.user?.createdTimestamp || 0) >= age * DAY,
      `Ton compte doit avoir au moins ${plural(age, 'jour')} pour participer.`, `a un compte de moins de ${plural(age, 'jour')}`);
    const join = Math.max(Number(gw.joinDays) || 0, Number(conf.joinDays) || 0);
    if (join > 0) add(`**Sur le serveur :** depuis au moins ${plural(join, 'jour')}`, m => !m.joinedTimestamp || Date.now() - m.joinedTimestamp >= join * DAY,
      `Tu dois être sur le serveur depuis au moins ${plural(join, 'jour')} pour participer.`, `est là depuis moins de ${plural(join, 'jour')}`);
    if (gw.boostersOnly) add('**Booster :** réservé aux boosters du serveur', m => !!m.premiumSince,
      'Ce giveaway est réservé aux boosters du serveur.', 'ne booste pas le serveur');
    const min = Number(gw.minMessages) || 0;
    if (min > 0 && bot.messages) add(`**Messages :** au moins ${min}`, m => (bot.messages(gw.guildId, m.id) || 0) >= min,
      `Il te faut au moins ${plural(min, 'message')} sur ce serveur (tu en as moins).`, `a moins de ${plural(min, 'message')}`);
    if (gw.needVoice) add('**Vocal :** être en vocal au moment du tirage', m => !!m.voice?.channelId,
      'Tu dois être en vocal pour participer.', 'n’est pas en vocal', true);
    if (gw.statusText) add(`**Statut :** avoir « ${gw.statusText} » dans son statut au tirage`,
      m => ((m.presence?.activities || []).find(a => a.type === 4)?.state || '').toLowerCase().includes(gw.statusText.toLowerCase()),
      `Tu dois avoir « ${gw.statusText} » dans ton statut.`, `n’a pas « ${gw.statusText} » dans son statut`, true);
    return out;
  }

  const failed = (member, gw) => conditions(gw, server(member?.client, gw.guildId)).filter(c => !c.ok(member));
  // Au clic : le vocal et le statut ne sont regardés qu’au tirage.
  const refusal = (member, gw) => failed(member || {}, gw).find(c => !c.drawOnly)?.you || null;

  // ---------- Rendu ----------

  function render(gw, guild) {
    const head = [`## ${String(gw.prize).slice(0, 200)}`];
    if (gw.title && !/^[^\p{L}]*giveaway[^\p{L}]*$/iu.test(gw.title)) head.push(`**${gw.title}**`);
    if (gw.description) head.push(gw.description);
    const winners = gw.winners || [];
    const lines = [];
    if (gw.ended) lines.push(`**Terminé :** <t:${ts(gw.endedAt || Date.now())}:R>`, `**Gagnants :** ${winners.length ? mentions(winners) : 'aucun'}`);
    else {
      lines.push(gw.paused ? '**Fin :** en pause' : `**Fin :** <t:${ts(gw.endAt)}:R> (<t:${ts(gw.endAt)}:f>)`, `**Gagnants :** ${gw.winnersCount}`);
    }
    lines.push(`**Participants :** ${(gw.participants || []).length}`);
    if (gw.showHost && gw.hostId) lines.push(`**Organisé par :** <@${gw.hostId}>`);
    const byReaction = gw.mode === 'reaction';
    if (byReaction && !gw.ended) lines.push(`**Participation :** réagis avec ${gw.emoji || DEFAULT_EMOJI}`);

    const rules = conditions(gw, server(guild?.client, gw.guildId)).map(c => c.line);
    const bonus = bonusLabel(gw.bonus);
    if (bonus) rules.push(`**Chances en plus :** ${bonus}`);

    const buttons = [];
    if (!gw.ended && !byReaction) {
      const join = button(`gw_join:${gw.id}`, gw.paused ? 'En pause' : 'Participer').setDisabled(!!gw.paused);
      if (parseEmoji(gw.emoji)) join.setEmoji(parseEmoji(gw.emoji));
      buttons.push(join);
    }
    buttons.push(button(`gw_list:${gw.id}`, 'Participants'));
    const thumb = gw.image || guild?.iconURL?.({ size: 256 });
    return box([titled(head.join('\n'), thumb), '-', lines.join('\n'), rules.length && '-', rules.length && rules.join('\n'), row(...buttons), `-# ID : ${gw.id}`]);
  }

  // ---------- Message du giveaway ----------

  // Un message qu’on ne peut plus modifier est renvoyé sans notification (sauf avec des réactions : elles seraient perdues).
  async function edit30046(guild, gw, channel, msg) {
    try {
      await msg.edit(render(gw, guild));
    } catch (e) {
      if (e?.code !== 30046 || gw.mode === 'reaction') return console.error('[giveaway] édition impossible :', e.message);
      const view = render(gw, guild);
      const sent = await channel.send({ ...view, flags: view.flags | SILENT }).catch(() => null);
      if (!sent) return;
      gw.messageId = sent.id;
      gw.postedAt = Date.now();
      bot.saveNow();
      await msg.delete?.().catch(() => {});
    }
  }

  async function refreshMessage(guild, gw) {
    const channel = await fetchChannel(guild, gw.channelId).catch(() => null);
    const msg = await fetchMessage(channel, gw.messageId).catch(() => null);
    if (msg) await edit30046(guild, gw, channel, msg);
  }

  // Les réactions arrivent en rafale : un seul changement toutes les 0,5 s, et aucun sur un vieux message.
  function scheduleRefresh(client, gw) {
    if (pending.has(gw.id) || old(gw)) return;
    const t = setTimeout(() => {
      pending.delete(gw.id);
      const guild = client?.guilds?.cache?.get(gw.guildId);
      if (guild && !gw.ended) refreshMessage(guild, gw).catch(e => console.error('[giveaway]', e.message));
    }, 500);
    t.unref?.();
    pending.set(gw.id, t);
  }

  // ---------- Tirage ----------

  // Ordre pondéré (Efraimidis-Spirakis) : clé = u^(1/poids), triée de la plus grande à la plus petite.
  async function drawOrder(guild, gw, ids) {
    const bonus = cleanBonus(gw.bonus);
    if (!bonus.length) return shuffle(ids);
    const members = new Map();
    for (let i = 0; i < ids.length; i += 100) {
      const got = await guild.members.fetch({ user: ids.slice(i, i + 100) }).catch(() => null);
      if (got) for (const [id, m] of got) members.set(id, m);
    }
    return ids
      .map(id => ({ id, key: Math.pow(crypto.randomInt(1, 2 ** 31) / 2 ** 31, 1 / weightOf(members.get(id), bonus)) }))
      .sort((a, b) => b.key - a.key)
      .map(x => x.id);
  }

  async function pickWinners(guild, gw, count, exclude = []) {
    const winners = [];
    if (gw.imposedId && !exclude.includes(gw.imposedId)) {
      const forced = await guild.members.fetch(gw.imposedId).catch(() => null);
      if (forced) winners.push(forced.id);
    }
    const ids = [...new Set(gw.participants || [])].filter(id => !exclude.includes(id) && id !== gw.imposedId);
    for (const id of await drawOrder(guild, gw, ids)) {
      if (winners.length >= count) break;
      const member = await guild.members.fetch(id).catch(() => null);
      if (!member || member.user?.bot || failed(member, gw).length) continue;
      winners.push(id);
    }
    return winners.slice(0, Math.max(1, count));
  }

  // Les réactions encore sur le message, null si on ne peut pas s’y fier (la liste gardée reste alors).
  async function reactionUsers(msg, gw) {
    const reaction = msg.reactions?.cache?.find(r => emojiMatches(r.emoji, gw.emoji));
    if (!reaction) return null;
    const ids = [];
    // Discord donne 100 personnes par page.
    for (let after; ;) {
      const users = await reaction.users.fetch({ limit: 100, after }).catch(() => null);
      if (!users) return null;
      for (const u of users.values()) if (!u.bot) ids.push(u.id);
      if (users.size < 100) break;
      after = users.lastKey();
    }
    // La réaction du bot a disparu : quelqu’un les a enlevées, on garde aussi celles déjà notées.
    const all = reaction.me === false ? [...new Set([...(gw.participants || []), ...ids])] : ids;
    return all.filter(id => !gw.frozen?.includes(id));
  }

  // ---------- Annonces ----------

  const claimMs = (client, gw) => Math.max(0, Number(gw.claimMs ?? server(client, gw.guildId).claimMs) || 0);

  // Un nouveau tirage repart avec un délai entier. `done` : ceux qui ont déjà réclamé.
  function openClaim(client, gw, done = []) {
    const ms = claimMs(client, gw);
    if (!ms || !gw.winners.length) return void delete gw.claim;
    gw.claim = { until: Date.now() + ms, done, lost: gw.claim?.lost || [], round: (gw.claim?.round || 0) + 1 };
  }
  const waiting = gw => (gw.claim ? gw.winners.filter(id => !gw.claim.done.includes(id)) : []);

  async function dmWinners(guild, gw, winners) {
    const conf = server(guild.client, gw.guildId);
    if (!(gw.dm ?? conf.dm ?? bot.dm)) return;
    const claim = gw.claim ? `Récupère ton lot depuis l’annonce avant <t:${ts(gw.claim.until)}:f>.` : null;
    for (const id of winners) {
      const m = await guild.members.fetch(id).catch(() => null);
      const text = `Tu remportes **${gw.prize}** sur **${guild.name}**.${conf.dmText ? `\n${conf.dmText}` : ''}`;
      await m?.send?.(box([brut(td(text)), claim, !gw.gone && linkRow(gw)])).catch(() => {});
    }
  }

  async function announce(guild, channel, gw, winners, { reroll = false } = {}) {
    const conf = server(guild.client, gw.guildId);
    const who = mentions(winners);
    let text = `Aucun gagnant pour **${gw.prize}** : pas assez de participants valides.`;
    if (winners.length) {
      text = conf.winText
        ? conf.winText.replace(/\{gagnants\}/gi, () => who).replace(/\{prix\}/gi, () => gw.prize).replace(/\{serveur\}/gi, () => guild.name)
        : `${reroll ? 'Nouveau tirage : ' : 'Félicitations '}${who} ! ${winners.length > 1 ? 'Vous remportez' : 'Tu remportes'} **${gw.prize}**.`;
    }
    const claim = gw.claim && winners.length ? `Clique sur **Récupérer mon lot** avant <t:${ts(gw.claim.until)}:f> (<t:${ts(gw.claim.until)}:R>), sinon un autre gagnant sera tiré.` : null;
    const buttons = [
      claim && button(`gw_claim:${gw.id}`, 'Récupérer mon lot'),
      winners.length && button(`gw_reroll:${gw.id}`, 'Refaire le tirage'),
      gw.gone !== 'message' && new ButtonBuilder().setLabel('Voir le giveaway').setStyle(ButtonStyle.Link).setURL(link(gw)),
    ].filter(Boolean);
    await channel.send({
      ...box([brut(td(text)), claim, gw.gone === 'message' && '-# Le message du giveaway a été supprimé.', buttons.length && row(...buttons)]),
      allowedMentions: { parse: [], users: winners.slice(0, 100) }, // Discord refuse plus de 100 mentions
      reply: gw.gone ? undefined : { messageReference: gw.messageId, failIfNotExists: false },
    }).catch(e => console.error('[giveaway] annonce impossible :', e.message));
  }

  // Salon ou message supprimé : l’organisateur est prévenu, sinon personne ne saurait rien.
  async function warnHost(guild, gw) {
    const host = gw.hostId && await guild.members.fetch(gw.hostId).catch(() => null);
    const result = gw.winners.length ? `Gagnants : ${mentions(gw.winners)}.` : 'Il n’y a aucun gagnant.';
    await host?.send?.(box([brut(td(`Le ${gw.gone} du giveaway **${gw.prize}** sur **${guild.name}** ${gw.gone === 'salon' ? 'a été supprimé ou m’est caché' : 'a été supprimé'}. Le giveaway est clos. ${result}`))])).catch(() => {});
  }

  // ---------- Vie d’un giveaway ----------

  async function locked(gw, fn) {
    if (running.has(gw.id)) return null;
    running.add(gw.id);
    try { return await fn(); } finally { running.delete(gw.id); }
  }

  // Les gagnants, ou null si ce giveaway ne peut pas être terminé maintenant.
  async function end(client, gw) {
    const guild = client.guilds.cache.get(gw.guildId);
    if (gw.ended || !guild) return null;
    return locked(gw, async () => {
      const channel = await fetchChannel(guild, gw.channelId);
      const msg = await fetchMessage(channel, gw.messageId);
      if (gw.mode === 'reaction' && msg) gw.participants = await reactionUsers(msg, gw) || gw.participants;
      Object.assign(gw, { ended: true, paused: false, endedAt: Date.now() });
      gw.winners = await pickWinners(guild, gw, Math.max(1, Number(gw.winnersCount) || 1));
      if (!channel) gw.gone = 'salon';
      else if (msg === null) gw.gone = 'message';
      openClaim(client, gw);
      if (!channel) delete gw.claim; // plus de bouton pour réclamer
      bot.saveNow();
      if (msg) await edit30046(guild, gw, channel, msg);
      if (channel) await announce(guild, channel, gw, gw.winners);
      await dmWinners(guild, gw, gw.winners);
      if (gw.gone) await warnHost(guild, gw);
      return gw.winners;
    });
  }

  const pastWinners = gw => [...new Set([...(gw.past || []), ...(gw.winners || [])])];

  async function reroll(client, gw, count) {
    if (!gw.ended) throw new Error('Ce giveaway n’est pas encore terminé.');
    const guild = client.guilds.cache.get(gw.guildId);
    if (!guild) throw new Error('Serveur introuvable.');
    const out = await locked(gw, async () => {
      const channel = await fetchChannel(guild, gw.channelId);
      if (!channel) throw new Error('Salon du giveaway introuvable.');
      const n = Math.max(1, Math.min(parseInt(count, 10) || Number(gw.winnersCount) || 1, 20));
      const past = pastWinners(gw);
      const winners = await pickWinners(guild, gw, n, past);
      if (!winners.length) {
        await channel.send(box([brut(td(`Impossible de retirer au sort pour **${gw.prize}** : aucun autre participant valide.`))])).catch(() => {});
        return [];
      }
      Object.assign(gw, { winners, past });
      delete gw.claim;
      openClaim(client, gw);
      bot.saveNow();
      await refreshMessage(guild, gw);
      await announce(guild, channel, gw, winners, { reroll: true });
      await dmWinners(guild, gw, winners);
      return winners;
    });
    if (!out) throw new Error('Un tirage est déjà en cours, réessaie dans un instant.');
    return out;
  }

  // Remplace seulement les gagnants donnés (conditions non remplies).
  async function replaceWinners(client, gw, bad) {
    const guild = client.guilds.cache.get(gw.guildId);
    if (!guild) return [];
    return await locked(gw, async () => {
      const past = pastWinners(gw);
      const fresh = await pickWinners(guild, { ...gw, imposedId: null }, bad.length, past);
      gw.winners = [...gw.winners.filter(id => !bad.includes(id)), ...fresh];
      gw.past = past;
      bot.saveNow();
      await refreshMessage(guild, gw);
      const channel = await fetchChannel(guild, gw.channelId).catch(() => null);
      if (fresh.length && channel) {
        await announce(guild, channel, gw, fresh, { reroll: true });
        await dmWinners(guild, gw, fresh);
      }
      return fresh;
    }) || [];
  }

  // Délai passé : les gagnants qui n’ont pas réclamé perdent leur place, d’autres sont tirés.
  async function replaceSilent(client, gw) {
    const guild = client.guilds.cache.get(gw.guildId);
    if (!guild) return;
    await locked(gw, async () => {
      const late = waiting(gw);
      if (!late.length) { delete gw.claim; return bot.save(); }
      const { done, round } = gw.claim;
      const lost = [...new Set([...gw.claim.lost, ...late])];
      gw.claim.lost = lost;
      gw.past = pastWinners(gw);
      const fresh = round < MAX_CLAIM_ROUNDS ? await pickWinners(guild, { ...gw, imposedId: null }, late.length, [...done, ...lost, ...gw.past]) : [];
      gw.winners = [...done, ...fresh];
      if (fresh.length) openClaim(client, gw, done); else delete gw.claim;
      bot.saveNow();
      await refreshMessage(guild, gw);
      const channel = await fetchChannel(guild, gw.channelId).catch(() => null);
      if (!channel) return;
      if (fresh.length) {
        await announce(guild, channel, gw, fresh, { reroll: true });
        return dmWinners(guild, gw, fresh);
      }
      const why = round < MAX_CLAIM_ROUNDS ? 'Il n’y a plus personne d’autre à tirer.' : 'Le tirage automatique s’arrête là.';
      await channel.send(box([brut(td(`${mentions(late)} : **${gw.prize}** n’a pas été réclamé à temps. ${why}`))])).catch(() => {});
    });
  }

  async function changed(client, gw) {
    bot.saveNow();
    const guild = client.guilds.cache.get(gw.guildId);
    if (guild) await refreshMessage(guild, gw);
  }

  const mustRun = gw => { if (gw.ended) throw new Error('Ce giveaway est déjà terminé.'); };

  async function pause(client, gw) {
    mustRun(gw);
    if (gw.paused) throw new Error('Ce giveaway est déjà en pause.');
    Object.assign(gw, { paused: true, remaining: Math.max(0, gw.endAt - Date.now()) });
    await changed(client, gw);
  }

  async function unpause(client, gw) {
    mustRun(gw);
    if (!gw.paused) throw new Error('Ce giveaway n’est pas en pause.');
    Object.assign(gw, { paused: false, endAt: Date.now() + (gw.remaining || 0) });
    delete gw.remaining;
    await changed(client, gw);
  }

  // `add` rallonge (ou raccourcit, s’il est négatif) le temps qui reste.
  async function update(client, gw, { add, ...fields }) {
    mustRun(gw);
    Object.assign(gw, fields);
    if (add) {
      const left = Math.min(MAX_MS, Math.max(MIN_MS, (gw.paused ? gw.remaining : gw.endAt - Date.now()) + add));
      if (gw.paused) gw.remaining = left; else gw.endAt = Date.now() + left;
    }
    await changed(client, gw);
  }

  async function create(client, guild, user, opts = {}) {
    const mode = bot.reaction && opts.mode !== 'button' ? 'reaction' : 'button';
    const emoji = opts.emoji || (mode === 'reaction' ? DEFAULT_EMOJI : null);
    const parsed = parseEmoji(emoji);
    if (emoji && !parsed) throw new Error('Emoji invalide. Utilise un emoji classique ou un emoji personnalisé du serveur.');
    if (parsed?.id && guild.emojis && !guild.emojis.cache.has(parsed.id)) throw new Error('Cet emoji personnalisé n’appartient pas à ce serveur.');
    const count = n => Math.max(0, parseInt(n, 10) || 0);
    const gw = {
      id: crypto.randomBytes(4).toString('hex'),
      guildId: guild.id, channelId: opts.channel.id, messageId: null, postedAt: Date.now(),
      hostId: opts.hostId || user.id, showHost: !!opts.showHost,
      prize: String(opts.prize || '').trim().slice(0, 200),
      title: opts.title || null, description: opts.description || null, image: opts.image || null,
      emoji, mode,
      roleId: opts.roleId || null, blockRoles: opts.blockRoles || [],
      minAgeDays: count(opts.minAgeDays), joinDays: count(opts.joinDays), boostersOnly: !!opts.boostersOnly,
      minMessages: count(opts.minMessages), needVoice: !!opts.needVoice, statusText: opts.statusText || null,
      bonus: cleanBonus(opts.bonus), claimMs: opts.claimMs, dm: opts.dm,
      winnersCount: Math.max(1, count(opts.winnersCount)),
      endAt: Date.now() + (Number(opts.durationMs) > 0 ? Number(opts.durationMs) : 12 * 3600000),
      paused: false, ended: false, endedAt: null, participants: [], winners: [],
      imposedId: opts.imposedId || null,
    };
    const sent = await opts.channel.send(render(gw, guild));
    gw.messageId = sent.id;
    if (mode === 'reaction') {
      try {
        await sent.react(gw.emoji);
      } catch {
        await sent.delete().catch(() => {});
        throw new Error('Le bot n’a pas pu réagir avec cet emoji dans ce salon.');
      }
    }
    bot.add(gw);
    // Écrit tout de suite : un redémarrage juste après ne doit pas faire disparaître le giveaway.
    bot.saveNow();
    start(client);
    const ping = opts.pingRoleId || server(client, guild.id).ping;
    if (ping && ping !== guild.id && guild.roles?.cache.has(ping)) {
      await opts.channel.send({ ...box([`Nouveau giveaway <@&${ping}>`]), allowedMentions: { roles: [ping] } }).catch(() => {});
    }
    return gw;
  }

  // ---------- Planificateur ----------

  async function tick(client) {
    const now = Date.now();
    bot.prune(g => g.ended && now - g.endedAt > KEEP_ENDED_MS);
    for (const gw of bot.all()) {
      if (!client.guilds.cache.has(gw.guildId)) continue; // bot retiré du serveur : rien à terminer
      const job = !gw.ended ? (!gw.paused && gw.endAt <= now && end) : (gw.claim?.until <= now && replaceSilent);
      if (job) await job(client, gw).catch(e => console.error('[giveaway]', e.message));
    }
  }

  function start(client) {
    if (timer) return;
    const stopped = () => client.ws?.destroyed || client.token === null; // bot arrêté ou relancé
    const run = () => tick(client).catch(e => console.error('[giveaway]', e));
    const mine = timer = setInterval(() => {
      if (!stopped()) return run();
      clearInterval(mine);
      if (timer === mine) timer = null;
    }, TICK_MS);
    mine.unref?.();
    setTimeout(() => { if (!stopped()) run(); }, 3000).unref?.();
  }

  // ---------- Boutons ----------

  async function onJoin(i, gw) {
    if (gw.ended) return answer(i, 'Ce giveaway est terminé.');
    if (gw.paused) return answer(i, 'Ce giveaway est en pause.');
    if (gw.mode === 'reaction') return answer(i, 'Ce giveaway se fait par réaction, pas avec le bouton.');
    let member = i.member;
    if (!member?.roles?.cache) member = await i.guild?.members.fetch(i.user.id).catch(() => null);
    const why = refusal(member, gw);
    if (why) return answer(i, why);
    gw.participants ??= [];
    const at = gw.participants.indexOf(i.user.id);
    if (at === -1) gw.participants.push(i.user.id); else gw.participants.splice(at, 1);
    bot.save();
    const text = `${at === -1 ? 'Ta participation est enregistrée. Clique à nouveau pour te retirer.' : 'Tu ne participes plus à ce giveaway.'}\n-# Participants : ${gw.participants.length}`;
    // Vieux message : on ne le touche plus, la réponse donne le bon nombre.
    if (old(gw)) return answer(i, text);
    const updated = await i.update(render(gw, i.guild)).then(() => true, e => console.error('[giveaway]', e.message));
    return updated ? i.followUp(say(text)).catch(() => {}) : answer(i, text);
  }

  function participantsView(gw, page) {
    const all = gw.participants || [];
    const pages = Math.max(1, Math.ceil(all.length / PAGE));
    const p = Math.min(Math.max(0, page), pages - 1);
    const lines = all.slice(p * PAGE, (p + 1) * PAGE).map((id, n) => `${p * PAGE + n + 1}. <@${id}>`);
    return box([
      `## Participants\n**Total :** ${all.length}`, '-', lines.join('\n') || 'Personne pour l’instant.',
      pages > 1 && row(
        button(`gw_page:${gw.id}:${p - 1}`, 'Précédent').setDisabled(p === 0),
        button(`gw_page:${gw.id}:${p + 1}`, 'Suivant').setDisabled(p === pages - 1)),
      pages > 1 && `-# Page ${p + 1} sur ${pages}`,
    ], { ephemeral: true });
  }

  // « Récupérer mon lot » : seulement les gagnants, une fois chacun.
  async function onClaim(i, gw) {
    const id = i.user.id;
    if (!gw.ended || !gw.winners.includes(id)) return answer(i, gw.claim?.lost?.includes(id) ? 'Le délai est passé, un autre gagnant a été tiré.' : 'Tu ne fais pas partie des gagnants de ce giveaway.');
    if (!gw.claim) return answer(i, 'Le délai pour réclamer est terminé.');
    if (gw.claim.done.includes(id)) return answer(i, 'Ton lot est déjà réclamé. L’organisateur va te contacter.');
    gw.claim.done.push(id);
    if (!waiting(gw).length) gw.claim.until = Date.now(); // tout le monde a répondu : plus rien à surveiller
    bot.saveNow();
    await i.reply({
      ...box([brut(td(`<@${id}> a réclamé **${gw.prize}**.${gw.hostId ? ` <@${gw.hostId}>, tu peux lui remettre son lot.` : ''}`))]),
      allowedMentions: { parse: [], users: gw.hostId ? [gw.hostId] : [] },
    }).catch(() => {});
  }

  // « Refaire le tirage » : une confirmation d’abord, un clic de trop ferait perdre son lot à un gagnant.
  async function onReroll(i, gw, confirmed) {
    if (i.user.id !== gw.hostId && !i.memberPermissions?.has(P.ManageMessages) && !bot.canManage(i)) return answer(i, 'Seuls l’organisateur et le staff peuvent refaire le tirage.');
    if (!gw.ended) return answer(i, 'Ce giveaway n’est pas encore terminé.');
    if (!confirmed) {
      return i.reply(box([
        brut(td(`${gw.winners.length > 1 ? 'Les gagnants actuels perdent' : 'Le gagnant actuel perd'} **${gw.prize}** : ${mentions(gw.winners) || 'aucun'}.`)),
        row(button(`gw_rerollok:${gw.id}`, 'Refaire le tirage')),
      ], { ephemeral: true })).catch(() => {});
    }
    await i.deferUpdate().catch(() => {});
    const out = await reroll(i.client, gw).catch(e => e);
    const text = out instanceof Error ? out.message : out.length ? 'Nouveau tirage fait.' : 'Il n’y a plus personne d’autre à tirer.';
    await i.editReply({ components: say(text).components, flags: V2 }).catch(() => {});
  }

  const ACTIONS = {
    gw_join: onJoin,
    gw_list: (i, gw) => i.reply(participantsView(gw, 0)).catch(() => {}),
    gw_page: (i, gw, page) => i.update({ ...participantsView(gw, Number(page)), flags: V2 }).catch(() => {}),
    gw_claim: onClaim,
    gw_reroll: (i, gw) => onReroll(i, gw, false),
    gw_rerollok: (i, gw) => onReroll(i, gw, true),
  };

  async function onInteraction(i) {
    const [kind, ref, page] = String(i.customId || '').split(':');
    if (kind === 'gw_p') { await panel.onInteraction(i); return true; }
    if (!Object.hasOwn(ACTIONS, kind) || !i.isButton()) return false;
    if (!i.guildId) return true;
    const gw = bot.button(i.guildId, ref, i.message?.id);
    if (gw) await ACTIONS[kind](i, gw, page);
    else await answer(i, 'Ce giveaway est introuvable.');
    return true;
  }

  // ---------- Réactions ----------

  async function onReaction(reaction, user, added) {
    if (!reaction?.message?.id || !user?.id) return false;
    const gw = bot.all().find(g => g.messageId === reaction.message.id);
    if (!gw || gw.ended || gw.mode !== 'reaction' || user.id === reaction.client?.user?.id) return false;
    if (user.partial) user = await user.fetch().catch(() => user);
    if (user.bot || !emojiMatches(reaction.emoji, gw.emoji)) return false;
    gw.participants ??= [];
    const at = gw.participants.indexOf(user.id);
    if (added && gw.paused && at === -1) {
      // Réaction pendant la pause : pas comptée, et retirée pour pouvoir la remettre ensuite.
      gw.frozen = [...new Set([...(gw.frozen || []), user.id])];
      bot.save();
      await reaction.users?.remove(user.id).catch(() => {});
      return true;
    }
    if (added && gw.frozen) gw.frozen = gw.frozen.filter(id => id !== user.id);
    if (added && at === -1) gw.participants.push(user.id);
    else if (!added && at !== -1) gw.participants.splice(at, 1);
    else return true;
    bot.save();
    scheduleRefresh(reaction.client, gw);
    return true;
  }

  const core = {
    bot, box, say, row, button, titled, conditions, failed, refusal, render, create, end, reroll, replaceWinners,
    pause, unpause, update, tick, start, onInteraction, onReaction, claimMs,
    link, parseEmoji, parseDuration, formatDuration, cleanBonus, bonusLabel, draftOptions, MIN_MS, MAX_MS,
  };
  const panel = require('./gwpanel')(core);
  core.panel = panel;
  return core;
};
