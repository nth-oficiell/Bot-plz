// +autoreact : le bot réagit avec un ou plusieurs emojis à chaque message d'un salon,
// aux nouveaux messages et, si on le demande, aux messages déjà postés (les 100 derniers).
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, MessageFlags, PermissionFlagsBits, StringSelectMenuBuilder } = require('discord.js');
const { card, V2, modal, short, radio } = require('./ui');
const store = require('./store');

const MAX_SALONS = 20, MAX_EMOJIS = 10, PAST = 100;
const conf = gid => store.get(gid, 'autoreact', { list: [] });
const secret = t => ({ components: [card(null, [t])], flags: V2 | MessageFlags.Ephemeral });
const canManage = i => i.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
const btn = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);

// « 👍 ❤️ <:glow:123> » : emojis Unicode et emojis du serveur, séparés par des espaces ou des virgules.
// Dans une fenêtre Discord, « :oui: » reste du texte : on retrouve l'emoji par son nom (serveur, puis bot).
function parseEmojis(text, guild) {
  const out = [];
  const byName = name => {
    const pool = [...(guild?.emojis?.cache?.values() || []), ...(guild?.client?.emojis?.cache?.values() || []), ...(guild?.client?.application?.emojis?.cache?.values() || [])];
    const e = pool.find(x => x.name === name) || pool.find(x => x.name?.toLowerCase() === name.toLowerCase());
    return e ? `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` : null;
  };
  text = String(text || '').replace(/(^|[^<a\w]):(\w{2,32}):(?!\d)/g, (all, pre, name) => { const e = byName(name); return e ? `${pre} ${e} ` : all; });
  const re = /<a?:\w{2,32}:(\d{17,20})>|(\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*)/gu;
  for (const m of String(text || '').matchAll(re)) {
    const e = m[1] ? m[0] : m[2];
    if (!out.includes(e)) out.push(e);
    if (out.length >= MAX_EMOJIS) break;
  }
  return out;
}

function panel(gid, note) {
  const list = conf(gid).list;
  const rows = [new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder().setCustomId('ark_pick').setPlaceholder(list.length >= MAX_SALONS ? `${MAX_SALONS} salons au plus` : 'Ajouter ou modifier un salon')
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.PublicThread, ChannelType.GuildForum).setMinValues(1).setMaxValues(1).setDisabled(list.length >= MAX_SALONS))];
  if (list.length) rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('ark_del').setPlaceholder('Retirer un salon')
    .addOptions(list.map((r, n) => ({ label: `Salon ${n + 1}`, description: r.emojis.join(' ').slice(0, 100), value: String(n) })))));
  return card(null, [
    '## Réactions automatiques',
    'Le bot ajoute les emojis choisis sous chaque message des salons de la liste.',
    list.length ? list.map((r, n) => `**${n + 1}.** <#${r.channel}> : ${r.emojis.join(' ')}${r.bots ? '' : ' (pas les bots)'}`).join('\n') : 'Aucun salon pour l’instant. Choisis un salon dans le menu.',
    `-# ${list.length}/${MAX_SALONS} salons, ${MAX_EMOJIS} emojis au plus par salon.${note ? ` ${note}` : ''}`,
  ], rows);
}

async function react(message, emojis) {
  for (const e of emojis) {
    if (message.reactions?.cache?.get(e.match(/(\d{17,20})>$/)?.[1] || e)?.me) continue;
    try { await message.react(e); } catch (err) {
      // Emoji inconnu ou plus de permission : on arrête pour ce message.
      if ([10014, 50013, 50001, 90001].includes(err?.code)) return err.code;
    }
  }
  return 0;
}

async function onMessage(message) {
  if (!message.guild || message.author?.id === message.client.user?.id) return;
  const list = store.peek(message.guild.id, 'autoreact')?.list;
  if (!list?.length) return;
  const r = list.find(x => x.channel === message.channel.id || x.channel === message.channel.parentId);
  if (!r || (message.author?.bot && !r.bots) || message.system) return;
  await react(message, r.emojis);
}

// Les messages déjà là : en fond, sans bloquer la réponse au panneau.
async function past(channel, emojis, bots) {
  if (!channel?.messages?.fetch) return;
  const msgs = await channel.messages.fetch({ limit: PAST }).catch(() => null);
  if (!msgs) return;
  for (const m of [...msgs.values()].reverse()) {
    if (m.system || m.author.id === channel.client.user.id || (m.author.bot && !bots)) continue;
    const code = await react(m, emojis);
    if (code === 10014 || code === 50013 || code === 50001) return;
  }
}

async function autoreact(i) {
  if (!canManage(i)) return i.reply(secret('Il faut la permission « Gérer le serveur ».'));
  return i.reply({ components: [panel(i.guildId)], flags: V2 });
}

async function onInteraction(i) {
  if (!canManage(i)) return i.reply(secret('Il faut la permission « Gérer le serveur ».'));
  const id = i.customId;
  if (id === 'ark_pick') {
    const cid = i.values[0];
    const cur = conf(i.guildId).list.find(r => r.channel === cid);
    return i.showModal(modal(`ark_save:${cid}`, 'Réactions automatiques', [
      ['Emojis (séparés par des espaces)', short('emojis', true, { max: 400, placeholder: '👍 ❤️ :oui:', value: cur?.emojis.join(' ') })],
      ['Messages déjà postés', radio('past', [['oui', 'Réagir aussi aux 100 derniers messages', 'En plus des nouveaux messages'], ['non', 'Seulement les nouveaux messages', 'À partir de maintenant']])],
      ['Messages des bots', radio('bots', [['non', 'Ignorer les bots', 'Seulement les messages des membres'], ['oui', 'Réagir aussi aux bots', 'Tous les messages']])],
    ]));
  }
  if (id.startsWith('ark_save:')) {
    const cid = id.split(':')[1];
    const emojis = parseEmojis(i.fields.getTextInputValue('emojis'), i.guild);
    if (!emojis.length) return i.reply(secret('Aucun emoji reconnu. Mets par exemple « 👍 ❤️ :oui: » (le nom d’un emoji du serveur entre deux-points).'));
    let pastMode = 'non', bots = 'non';
    try { pastMode = i.fields.getRadioGroup('past') || pastMode; } catch {}
    try { bots = i.fields.getRadioGroup('bots') || bots; } catch {}
    const c = conf(i.guildId);
    const was = c.list.findIndex(r => r.channel === cid);
    if (was < 0 && c.list.length >= MAX_SALONS) return i.reply(secret(`${MAX_SALONS} salons au plus.`));
    const entry = { channel: cid, emojis, bots: bots === 'oui' };
    if (was >= 0) c.list[was] = entry; else c.list.push(entry);
    store.save();
    if (pastMode === 'oui') past(i.guild.channels.cache.get(cid), emojis, entry.bots).catch(() => {});
    return i.update({ components: [panel(i.guildId, pastMode === 'oui' ? 'Salon enregistré. Le bot réagit aux derniers messages, ça peut prendre une minute.' : 'Salon enregistré.')], flags: V2 });
  }
  if (id === 'ark_del') {
    const c = conf(i.guildId);
    c.list.splice(Number(i.values[0]), 1);
    store.save();
    return i.update({ components: [panel(i.guildId, 'Salon retiré.')], flags: V2 });
  }
}

module.exports = { autoreact, onInteraction, onMessage, parseEmojis };
