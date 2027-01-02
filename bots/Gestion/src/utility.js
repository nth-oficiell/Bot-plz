const { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits: P } = require('discord.js');
const store = require('./store');
const owners = require('./owners');
const buyers = require('./buyers');
const permissions = require('./permissions');
const { td, V2, ephemeral, brut, ContainerBuilder } = require('./ui');

const NONE = { parse: [] };
const EMOJI = /<(a?):(\w{2,32}):(\d{17,20})>/g;
const data = (g) => store.get(g, 'utility', { afk: {}, sticky: {}, autoClear: true });

const box = (text, ...rows) => ({ components: [new ContainerBuilder().addTextDisplayComponents(td(text)), ...rows], flags: V2, allowedMentions: NONE });
const say = (message, text) => message.channel.send(box(require('./owner').withPrefix(text, message.guild?.id)));

// Permission Discord requise par commande (afk et firstmessage sont ouvertes à tous)
const NEEDED = {
  clearafk: P.ManageMessages, sticky: P.ManageMessages, delsticky: P.ManageMessages,
  clearemojis: P.Administrator, create: P.ManageGuildExpressions, delete: P.ManageGuildExpressions,
  emojirename: P.ManageGuildExpressions, editsticker: P.ManageGuildExpressions,
};
const COMMANDS = ['afk', 'firstmessage', ...Object.keys(NEEDED)];

const allowed = (member, perm) =>
  owners.isOwner(member.id) || buyers.isBuyer(member.id) || member.permissions.has(perm);

const emojiName = (n) => (String(n || '').replace(/\W/g, '_').slice(0, 32).padEnd(2, '_'));

async function run(message, cmd, args) {
  const { guild, channel, member, author } = message;
  if (NEEDED[cmd] && !permissions.isBypass?.() && !allowed(member, NEEDED[cmd])) return say(message, 'Tu n\'as pas la permission d\'utiliser cette commande.');
  const d = data(guild.id);
  const raw = args.join(' ');
  try {
    switch (cmd) {
      case 'afk':
        d.afk[author.id] = { reason: raw.slice(0, 200) || 'Aucune raison', since: Date.now() };
        store.save();
        return say(message, `<@${author.id}> est maintenant AFK : ${d.afk[author.id].reason}`);

      case 'clearafk': {
        if (args[0]?.toLowerCase() === 'auto' && ['on', 'off'].includes(args[1]?.toLowerCase())) {
          d.autoClear = args[1].toLowerCase() === 'on';
          store.save();
          return say(message, `Suppression automatique de l'AFK ${d.autoClear ? 'activée' : 'désactivée'}.`);
        }
        const id = message.mentions.users.first()?.id || args[0]?.match(/^\d{17,20}$/)?.[0];
        if (!id) return say(message, 'Utilisation : `+clearafk <@user>` ou `+clearafk auto <on/off>`');
        if (!d.afk[id]) return say(message, 'Cette personne n\'est pas AFK.');
        delete d.afk[id];
        store.save();
        return say(message, `Statut AFK retiré à <@${id}>.`);
      }

      case 'clearemojis': {
        const emojis = await guild.emojis.fetch();
        if (!emojis.size) return say(message, 'Aucun émoji sur le serveur.');
        return channel.send(box(`Supprimer les **${emojis.size}** émojis du serveur ? Cette action est définitive.`,
          new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`ut_clear:${author.id}`).setLabel('Supprimer les émojis').setStyle(ButtonStyle.Danger),
            new ButtonBuilder().setCustomId(`ut_cancel:${author.id}`).setLabel('Annuler').setStyle(ButtonStyle.Secondary))));
      }

      case 'create': {
        const found = [...raw.matchAll(EMOJI)].map((m) => ({ name: m[2], url: `https://cdn.discordapp.com/emojis/${m[3]}.${m[1] ? 'gif' : 'png'}` }));
        const custom = args.filter((a) => !/^<a?:/.test(a) && !/^https?:/i.test(a)).join('_');
        for (const a of message.attachments.values()) found.push({ name: a.name.replace(/\.\w+$/, ''), url: a.url });
        for (const a of args) if (/^https?:\/\//i.test(a)) found.push({ name: 'emoji', url: a });
        if (!found.length) return say(message, 'Utilisation : `+create <émojis/image> [nom]`');
        const list = found.slice(0, 20);
        const done = [];
        let failed = 0;
        for (let n = 0; n < list.length; n++) {
          const name = custom ? `${custom}${list.length > 1 ? n + 1 : ''}` : list[n].name;
          try { done.push(await guild.emojis.create({ attachment: list[n].url, name: emojiName(name), reason: `+create par ${author.tag}` })); } catch { failed++; }
        }
        return say(message, `${done.length} émoji(s) créé(s) ${done.join(' ')}${failed ? `\n${failed} échec(s) (limite du serveur, image trop lourde ou permission manquante)` : ''}`);
      }

      case 'delete': {
        const emojis = await guild.emojis.fetch();
        const ids = [...new Set(raw.match(/\d{17,20}/g) || [])].filter((id) => emojis.has(id));
        if (!ids.length) return say(message, 'Utilisation : `+delete <émojis>` (émojis de ce serveur)');
        let n = 0;
        for (const id of ids.slice(0, 20)) await emojis.get(id).delete(`+delete par ${author.tag}`).then(() => n++).catch(() => {});
        return say(message, `${n} émoji(s) supprimé(s).`);
      }

      case 'emojirename': {
        const id = args[0]?.match(/\d{17,20}/)?.[0];
        const emoji = id && (await guild.emojis.fetch()).get(id);
        if (!emoji || !args[1]) return say(message, 'Utilisation : `+emojirename <emoji> <name>`');
        const updated = await emoji.edit({ name: emojiName(args[1]) });
        return say(message, `Émoji renommé : ${updated} \`${updated.name}\``);
      }

      case 'editsticker': {
        const usage = 'Utilisation (en réponse à un sticker) : `+editsticker <name/description/tag/del> <valeur/clear>`';
        const ref = message.reference ? await message.fetchReference().catch(() => null) : null;
        const found = message.stickers.first() || ref?.stickers.first();
        const action = args[0]?.toLowerCase();
        const value = args.slice(1).join(' ');
        if (!found || !['name', 'description', 'tag', 'del'].includes(action)) return say(message, usage);
        const sticker = await guild.stickers.fetch(found.id).catch(() => null);
        if (!sticker) return say(message, 'Ce sticker n\'appartient pas à ce serveur.');
        if (action === 'del') { await sticker.delete(); return say(message, 'Sticker supprimé.'); }
        if (!value) return say(message, usage);
        if (value.toLowerCase() === 'clear') {
          if (action !== 'description') return say(message, 'Seule la description peut être vidée.');
          await sticker.edit({ description: '' });
        } else {
          await sticker.edit(action === 'tag' ? { tags: value } : { [action]: value });
        }
        return say(message, 'Sticker modifié.');
      }

      case 'sticky': {
        if (!raw) return say(message, 'Utilisation : `+sticky <message>`');
        const text = message.content.slice(message.content.toLowerCase().indexOf('sticky') + 6).trim().slice(0, 1800);
        const old = d.sticky[channel.id];
        if (old) await channel.messages.delete(old.last).catch(() => {});
        const sent = await brut(() => channel.send(box(text)));
        d.sticky[channel.id] = { text, last: sent.id };
        store.save();
        return message.delete().catch(() => {});
      }

      case 'delsticky': {
        const id = args[0]?.match(/\d{17,20}/)?.[0] || channel.id;
        const target = guild.channels.cache.get(id);
        if (!target || !d.sticky[id]) return say(message, 'Aucun message collé dans ce salon.');
        await target.messages.delete(d.sticky[id].last).catch(() => {});
        delete d.sticky[id];
        store.save();
        return say(message, `Message collé retiré de <#${id}>.`);
      }

      case 'firstmessage': {
        const id = args[0]?.match(/\d{17,20}/)?.[0] || channel.id;
        const target = guild.channels.cache.get(id);
        if (!target?.isTextBased() || !target.permissionsFor(member).has([P.ViewChannel, P.ReadMessageHistory])) return say(message, 'Salon introuvable ou inaccessible.');
        const first = (await target.messages.fetch({ after: '0', limit: 1 })).first();
        if (!first) return say(message, 'Aucun message dans ce salon.');
        return say(message, `**Premier message de <#${id}>**\n**Auteur :** <@${first.author.id}>\n**Lien :** ${first.url}\n-# Envoyé le <t:${Math.floor(first.createdTimestamp / 1000)}:f>`);
      }
    }
  } catch (e) {
    console.error(`[+${cmd}]`, e);
    return say(message, `Impossible : ${e.message}`);
  }
}

// Appelé sur chaque message : AFK et messages collés
const timers = new Map();
async function passive(message, prefix) {
  const gid = message.guild.id;
  const u = store.peek(gid, 'utility');
  if (!u) return;
  const isAfkCmd = message.content.toLowerCase().startsWith(`${prefix}afk`);
  if (u.afk?.[message.author.id] && u.autoClear !== false && !isAfkCmd) {
    delete u.afk[message.author.id];
    store.save();
    await say(message, `Bon retour <@${message.author.id}>, ton statut AFK a été retiré.`);
  }
  const lines = [...message.mentions.users.keys()].filter((id) => id !== message.author.id && u.afk?.[id]).slice(0, 5)
    .map((id) => `<@${id}> est AFK : ${u.afk[id].reason} (<t:${Math.floor(u.afk[id].since / 1000)}:R>)`);
  if (lines.length) await say(message, lines.join('\n'));

  const channel = message.channel;
  if (!u.sticky?.[channel.id] || message.content.toLowerCase().startsWith(`${prefix}delsticky`)) return;
  // Attend 3 s de calme avant de renvoyer le message collé (évite le spam)
  clearTimeout(timers.get(channel.id));
  timers.set(channel.id, setTimeout(async () => {
    try {
      const s = u.sticky[channel.id];
      if (!s) return;
      await channel.messages.delete(s.last).catch(() => {});
      s.last = (await brut(() => channel.send(box(s.text)))).id;
      store.save();
    } catch (e) { console.error('[sticky]', e); }
  }, 3000));
}

async function onInteraction(i) {
  const [action, uid] = i.customId.split(':');
  if (i.user.id !== uid) return i.reply(ephemeral('Ce menu ne t\'appartient pas.'));
  if (action === 'ut_cancel') return i.update(box('Suppression annulée.'));
  await i.update(box('Suppression des émojis en cours...'));
  let n = 0;
  for (const e of (await i.guild.emojis.fetch()).values()) await e.delete(`+clearemojis par ${i.user.tag}`).then(() => n++).catch(() => {});
  return i.message.edit(box(`${n} émoji(s) supprimé(s).`));
}

module.exports = { COMMANDS, run, passive, onInteraction };
