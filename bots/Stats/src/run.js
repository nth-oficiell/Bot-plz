// Lance une commande (slash, préfixe) ou répond à un bouton, un menu ou une recherche.
const { ActionRowBuilder, MessageFlags, ModalBuilder, PermissionFlagsBits, TextInputBuilder, TextInputStyle } = require('discord.js');
const cmds = require('./cmds');
const ui = require('./ui');
const botconfig = require('./botconfig');
const t = require('./tracker');
const fond = require('./fond');

const build = (c, g, st) => c.build(g, st, botconfig.prefix());
// Une commande `staff` demande « Gérer le serveur », d'être owner du bot, ou un accès donné depuis Gestion.
const refused = (c, ctx) => {
  if (!c.staff) return null;
  const by = ctx.user || ctx.author;
  const ok = ctx.member?.permissions?.has?.(PermissionFlagsBits.ManageGuild) || ctx.client?.botOwner?.(by.id) || ctx.client?.commandGranted?.(ctx, c.name);
  return ok ? null : 'Il faut la permission **Gérer le serveur** pour cette commande.';
};
// L'image donnée avec une commande préfixe : dans le message, dans celui auquel il répond, ou l'aperçu d'un lien (il arrive un peu après).
async function imageFrom(message, words) {
  const here = fond.imageOf(message);
  if (here) return here;
  if (words.some(w => /^<?https?:/i.test(w))) {
    if (words.some(w => fond.viaDiscord({ url: w.replace(/^<|>$/g, '') }))) return null;
    await new Promise(r => setTimeout(r, 2500));
    return fond.imageOf(await message.channel.messages.fetch({ message: message.id, force: true }).catch(() => null));
  }
  return !words.length && message.reference?.messageId ? fond.imageOf(await message.fetchReference().catch(() => null)) : null;
}
// Prépare l'écran pendant que Discord confirme la réponse, au lieu d'attendre l'un puis l'autre.
async function together(answer, make) {
  const work = (async () => make())();
  work.catch(() => {}); // l'erreur est traitée quand l'écran est demandé
  await answer;
  return () => work;
}

function slash(name) {
  const c = cmds.C[name];
  return {
    data: cmds.slashData(c),
    async execute(i) {
      if (!i.guild) return i.reply(ui.note('Cette commande marche seulement sur un serveur.'));
      const st = cmds.fromSlash(c, i);
      const err = refused(c, i) || cmds.fill(c, st, i.user.id, i.channelId);
      if (err) return i.reply(ui.note(err));
      const picked = c.before && i.options.getAttachment('image');
      const screen = await together(i.deferReply(), async () => {
        const no = c.before && await c.before(i.guild, st, picked ? { url: picked.proxyURL || picked.url, width: picked.width, height: picked.height } : null);
        return no ? ui.note(no) : build(c, i.guild, st);
      });
      try { return await i.editReply(await screen()); } catch (e) {
        console.error('[stats]', name, e);
        return i.editReply(ui.note(globalThis.__glowWhy?.(e) || 'Une erreur est survenue. Réessaie dans un instant.')).catch(() => {});
      }
    },
  };
}

async function prefix(message, client) {
  const p = botconfig.prefix();
  if (!message.content.toLowerCase().startsWith(p.toLowerCase())) return;
  const words = message.content.slice(p.length).trim().split(/\s+/).filter(Boolean);
  const name = cmds.ALIASES[(words.shift() || '').toLowerCase()];
  if (!name) return;
  const c = cmds.C[name];
  if (!c) return; // « S?constructor »
  if (client.commandGate && !(await client.commandGate(message, name))) return;
  const send = x => message.channel.send({ ...x, flags: ui.V2 }).catch(e => console.error('[stats] envoi', e.message));
  const st = cmds.fromWords(c, words, message.author.id);
  const err = refused(c, message) || cmds.fill(c, st, message.author.id, message.channel.id);
  if (err && c.staff) return send(ui.note(err));
  if (err) return send(ui.note(`${err} Exemple : \`${p}${c.alias[0] || c.name} ${c.usage}\``.trim()));
  message.channel.sendTyping().catch(() => {});
  try {
    const no = c.before && await c.before(message.guild, st, await imageFrom(message, words));
    if (no) return send(ui.note(no));
    return send(await build(c, message.guild, st));
  } catch (e) { console.error('[stats]', name, e); }
}

async function interaction(i) {
  if (!i.guild || !i.customId?.startsWith('sx')) return;
  if (i.isModalSubmit() && i.customId.startsWith('sxm:')) return search(i);
  if (!i.customId.startsWith('sx:')) return;
  const d = cmds.decode(i.customId);
  if (!d) return;
  const { c, st, act } = d;
  if (st.by && st.by !== i.user.id) return i.reply(ui.note('Seule la personne qui a lancé la commande peut utiliser ces boutons.'));
  const no = refused(c, i);
  if (no) return i.reply(ui.note(no));
  if (act === 's.try') return tryOut(i, i.values[0]);
  if (act === 'find') {
    return i.showModal(new ModalBuilder().setCustomId(`sxm:${st.k}:${st.p}:${st.by}`).setTitle('Rechercher un membre')
      .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('q').setLabel('Pseudo ou identifiant').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(64))));
  }
  if (act.startsWith('b.')) { const [, f, ...v] = act.split('.'); st[f] = v.join('.'); }
  else if (act === 's.cat') { st.v = 'cat'; st.x = i.values[0]; st.pg = '0'; }
  else if (act === 's.cmd') { st.v = 'cmd'; st.x = i.values[0]; }
  else if (act.startsWith('s.')) st[act.slice(2)] = i.values[0];
  else if (act.startsWith('f.')) { st.v = 'cmd'; st.x = act.slice(2); }
  const screen = await together(i.deferUpdate(), async () => ({ no: c.before && await c.before(i.guild, st), made: await build(c, i.guild, st) }));
  try {
    const { no: why, made } = await screen();
    await i.editReply(made);
    return why ? await i.followUp(ui.note(why)) : undefined;
  } catch (e) { console.error('[stats]', c.name, e.message); }
}

// « Essayer une commande » dans l’aide : son écran, pour soi seulement, avec les choix de départ.
async function tryOut(i, name) {
  const c = cmds.C[name];
  if (!c) return;
  // Les réglages du serveur (commande coupée, salon, rôle) valent aussi pour un essai ; le refus est déjà répondu.
  if (i.client.commandGate && !(await i.client.commandGate(i, name))) return;
  const st = { by: i.user.id };
  const err = refused(c, i) || cmds.fill(c, st, i.user.id, i.channelId);
  if (err) return i.reply(ui.note(err));
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const no = c.before && await c.before(i.guild, st, null);
    return await i.editReply(no ? ui.note(no) : await build(c, i.guild, st));
  } catch (e) {
    console.error('[stats] essai', name, e.message);
    return i.editReply(ui.note(globalThis.__glowWhy?.(e) || 'Une erreur est survenue. Réessaie dans un instant.')).catch(() => {});
  }
}

// Recherche dans le classement complet : ouvre la page du membre trouvé.
async function search(i) {
  const [, k, p, by] = i.customId.split(':');
  const q = i.fields.getTextInputValue('q').trim().toLowerCase();
  await i.deferUpdate(); // la recherche chez Discord peut dépasser 3 secondes
  const idx = { m: 0, v: 1, s: 2 }[k] ?? 0;
  const rows = Object.entries(t.users(i.guild.id, ui.days(p))).filter(([, a]) => (a[idx] || 0) > 0).sort((a, b) => b[1][idx] - a[1][idx]);
  let pos = rows.findIndex(([u]) => u === q.replace(/\D/g, '') && q.replace(/\D/g, '').length > 15);
  if (pos < 0) {
    const found = await i.guild.members.fetch({ query: q, limit: 20 }).catch(() => null);
    const ids = new Set([...(found?.keys() || []), ...i.guild.members.cache.filter(m => m.displayName.toLowerCase().includes(q) || m.user.username.toLowerCase().includes(q)).keys()]);
    pos = rows.findIndex(([u]) => ids.has(u));
  }
  if (pos < 0) return i.followUp(ui.note('Ce membre n’est pas dans le classement de cette période.'));
  const st = { by, k, p, pg: String(Math.floor(pos / 10)) };
  return i.editReply(await build(cmds.C.leaderboard, i.guild, st));
}

module.exports = { slash, prefix, interaction };
