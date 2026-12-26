// Appel de ban : un membre banni reçoit en MP un bouton pour contester son ban.
// Sa demande arrive dans un salon du staff, qui accepte (débannit) ou refuse en un bouton.
// +appel : panneau de réglage (activer, salon du staff).
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { card, V2, modal, paragraph } = require('./ui');
const store = require('./store');

const KEY = 'appeals';
const DEF = { on: false, channel: null, cases: {} };
const BLUE = 0x5865F2, RED = 0xED4245, GREEN = 0x57F287;
const conf = gid => store.get(gid, KEY, DEF);
const secret = (t, color = RED) => ({ components: [card(color, [t])], flags: V2 | MessageFlags.Ephemeral });
const btn = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const recent = new Map(); // `${gid}:${uid}` -> heure du MP, pour ne pas l'envoyer deux fois

// ---------- Réglages ----------
function panel(guild, note) {
  const c = conf(guild.id);
  const rows = [
    new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder().setCustomId('ap_chan').setPlaceholder('Salon où arrivent les appels').setChannelTypes(ChannelType.GuildText).setMinValues(1).setMaxValues(1)),
    new ActionRowBuilder().addComponents(btn('ap_toggle', c.on ? 'Désactiver' : 'Activer', c.on ? ButtonStyle.Danger : ButtonStyle.Success)),
  ];
  return card(BLUE, [
    '## Appels de ban',
    'Quand un membre est banni, il reçoit en MP un bouton pour contester. Sa demande arrive dans le salon choisi, et le staff accepte ou refuse.',
    `**État :** ${c.on ? 'activé' : 'désactivé'}\n**Salon :** ${c.channel ? `<#${c.channel}>` : 'aucun'}`,
    !c.channel ? '-# Choisis un salon pour que les appels arrivent quelque part.' : null,
    '-# Le MP n’arrive que si le membre accepte les MP du bot. Il est envoyé avant le ban quand celui-ci passe par la commande ban.',
    note ? `-# ${note}` : null,
  ], rows);
}

const isAdmin = i => i.memberPermissions?.has(PermissionFlagsBits.ManageGuild);

async function command(i) {
  if (!isAdmin(i)) return i.reply(secret('Il faut la permission « Gérer le serveur ».'));
  return i.reply({ components: [panel(i.guild)], flags: V2 });
}

// ---------- MP au banni ----------
function dmCard(guild, reason, can) {
  return card(RED, [
    `## Banni de ${guild.name}`,
    `**Raison :** ${reason || 'Aucune raison'}`,
    can ? 'Si tu penses que c’est une erreur, tu peux contester ce ban. Le staff lira ta demande.' : null,
  ], can ? [new ActionRowBuilder().addComponents(btn(`ap_open:${guild.id}`, 'Contester mon ban', ButtonStyle.Primary))] : []);
}

// Envoyé par la commande ban, avant le ban. Renvoie true si le MP est parti.
async function notify(guild, user, reason) {
  const c = conf(guild.id);
  const can = c.on && !!c.channel;
  if (c.cases[user.id]?.state) { delete c.cases[user.id]; store.save(); } // nouveau ban : nouvel appel possible
  recent.set(`${guild.id}:${user.id}`, Date.now());
  return user.send({ components: [dmCard(guild, reason, can)], flags: V2 }).then(() => true).catch(() => false);
}

// Ban fait ailleurs (menu Discord, autre bot) : on tente le MP s'il n'est pas déjà parti.
async function onBanAdd(ban) {
  const k = `${ban.guild.id}:${ban.user.id}`;
  if (Date.now() - (recent.get(k) || 0) < 60_000) return;
  const c = conf(ban.guild.id);
  if (!c.on || !c.channel) return;
  recent.set(k, Date.now());
  if (c.cases[ban.user.id]?.state) { delete c.cases[ban.user.id]; store.save(); }
  const full = await ban.guild.bans.fetch(ban.user.id).catch(() => null);
  await ban.user.send({ components: [dmCard(ban.guild, full?.reason, true)], flags: V2 }).catch(() => {});
}

// ---------- Demande et décision ----------
function staffCard(gid, uid, text, state) {
  const c = conf(gid).cases[uid] || {};
  const rows = state ? [] : [new ActionRowBuilder().addComponents(
    btn(`ap_yes:${gid}:${uid}`, 'Accepter et débannir', ButtonStyle.Success),
    btn(`ap_no:${gid}:${uid}`, 'Refuser', ButtonStyle.Danger))];
  return card(state === 'yes' ? GREEN : state === 'no' ? RED : BLUE, [
    '## Appel de ban',
    `**Membre :** <@${uid}> (${uid})`,
    c.reason ? `**Raison du ban :** ${c.reason}` : null,
    `**Sa demande :**\n${text}`,
    state ? `-# ${state === 'yes' ? 'Accepté' : 'Refusé'} par <@${c.by}>.` : null,
  ], rows);
}

async function onInteraction(i) {
  const [id, gid, uid] = i.customId.split(':');

  if (id === 'ap_chan' || id === 'ap_toggle') {
    if (!isAdmin(i)) return i.reply(secret('Il faut la permission « Gérer le serveur ».'));
    const c = conf(i.guildId);
    let note;
    if (id === 'ap_chan') { c.channel = i.values?.[0] || null; note = 'Salon enregistré.'; }
    else { c.on = !c.on; note = c.on ? 'Appels activés.' : 'Appels désactivés.'; }
    store.save();
    return i.update({ components: [panel(i.guild, note)], flags: V2 });
  }

  const guild = i.client.guilds.cache.get(gid);
  if (!guild) return i.reply(secret('Je ne suis plus sur ce serveur.'));
  const c = conf(gid);

  if (id === 'ap_open') {
    if (!c.on || !c.channel) return i.reply(secret('Les appels sont fermés sur ce serveur.'));
    const prev = c.cases[i.user.id];
    if (prev) return i.reply(secret(prev.state ? `Ton appel a déjà été ${prev.state === 'yes' ? 'accepté' : 'refusé'}.` : 'Ton appel est déjà envoyé, le staff va le lire.', BLUE));
    if (!(await guild.bans.fetch(i.user.id).catch(() => null))) return i.reply(secret('Tu n’es plus banni de ce serveur.', BLUE));
    return i.showModal(modal(`ap_send:${gid}`, 'Contester mon ban', [
      ['Pourquoi lever ton ban ?', paragraph('why', true, { min: 20, max: 1500, placeholder: 'Explique ce qui s’est passé et pourquoi tu mérites une seconde chance.' })],
    ]));
  }

  if (id === 'ap_send') {
    if (c.cases[i.user.id]) return i.reply(secret('Ton appel est déjà envoyé.', BLUE));
    const ch = guild.channels.cache.get(c.channel);
    if (!ch) return i.reply(secret('Le salon des appels n’existe plus. Contacte le staff autrement.'));
    const text = i.fields.getTextInputValue('why').trim();
    const ban = await guild.bans.fetch(i.user.id).catch(() => null);
    c.cases[i.user.id] = { text, reason: ban?.reason || null, at: Date.now() };
    const msg = await ch.send({ components: [staffCard(gid, i.user.id, text)], flags: V2, allowedMentions: { parse: [] } }).catch(() => null);
    if (!msg) { delete c.cases[i.user.id]; store.save(); return i.reply(secret('Je n’arrive pas à écrire dans le salon des appels.')); }
    store.save();
    return i.reply({ components: [card(GREEN, ['## Appel envoyé', `Ta demande est arrivée chez le staff de **${guild.name}**. Tu recevras la réponse ici.`])], flags: V2 });
  }

  if (id === 'ap_yes' || id === 'ap_no') {
    if (!i.memberPermissions?.has(PermissionFlagsBits.BanMembers)) return i.reply(secret('Il faut la permission « Bannir des membres ».'));
    const k = c.cases[uid];
    if (!k) return i.reply(secret('Cet appel n’existe plus.'));
    if (k.state) return i.reply(secret('Cet appel a déjà reçu une réponse.', BLUE));
    const yes = id === 'ap_yes';
    if (yes) {
      const ok = await guild.bans.remove(uid, `Appel accepté par ${i.user.tag}`).then(() => true).catch(e => e?.code === 10026);
      if (!ok) return i.reply(secret('Je n’arrive pas à débannir ce membre (permission « Bannir des membres » ?).'));
    }
    k.state = yes ? 'yes' : 'no'; k.by = i.user.id;
    store.save();
    const user = await i.client.users.fetch(uid).catch(() => null);
    await user?.send({ components: [card(yes ? GREEN : RED, [
      yes ? '## Appel accepté' : '## Appel refusé',
      yes ? `Ton ban de **${guild.name}** est levé. Tu peux revenir sur le serveur.` : `Le staff de **${guild.name}** a refusé de lever ton ban.`,
    ])], flags: V2 }).catch(() => {});
    return i.update({ components: [staffCard(gid, uid, k.text, k.state)], flags: V2, allowedMentions: { parse: [] } });
  }
}

module.exports = { command, notify, onBanAdd, onInteraction };
