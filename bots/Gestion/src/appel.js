// Demande de déban : un membre banni conteste, avec le panneau d'un salon ou avec le bouton reçu en MP.
// Sa demande arrive dans un salon du staff, qui accepte (débannit) ou refuse en un bouton.
// +appel : réglages (salon du staff, serveur concerné, MP au moment du ban).
const { ActionRowBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, PermissionFlagsBits, StringSelectMenuBuilder } = require('discord.js');
const { card, V2, modal, short, paragraph } = require('./ui');
const { isBotOwner, isBotBuyer } = require('./slash-core');
const store = require('./store');
const P = require('./panneaux');

const KEY = 'appeals';
const DEF = { on: false, channel: null, target: null, cases: {} };
const conf = gid => store.get(gid, KEY, DEF);
const { secret, btn } = P;
const recent = new Map(); // `${gid}:${uid}` -> heure du MP, pour ne pas l'envoyer deux fois

// ---------- Réglages (page « Demande de déban » de panneaux.js) ----------
// Le serveur dont on lève les bans : celui-ci, ou un autre quand le panneau est sur un serveur de déban.
const targetOf = guild => guild.client.guilds.cache.get(conf(guild.id).target) || guild;
async function canBan(guild, user) {
  if (guild.ownerId === user.id || isBotOwner(user) || isBotBuyer(user)) return true;
  const m = guild.members.cache.get(user.id) || await guild.members.fetch(user.id).catch(() => null);
  return !!m?.permissions.has(PermissionFlagsBits.BanMembers);
}
// Seulement les serveurs où cette personne peut bannir : les autres serveurs du bot ne la regardent pas.
async function targets(guild, user) {
  const all = [...guild.client.guilds.cache.values()].filter(g => g.id !== guild.id);
  const near = all.length > 30 ? all.filter(g => g.ownerId === user.id || g.members.cache.has(user.id)) : all;
  const ok = await Promise.all(near.map(g => canBan(g, user)));
  return near.filter((g, n) => ok[n]).slice(0, 24);
}

async function settings(guild, user) {
  const c = conf(guild.id), target = targetOf(guild), others = await targets(guild, user);
  const waiting = Object.values(c.cases).filter(k => !k.state).length;
  return {
    lines: [
      'Un membre banni conteste son ban, avec le panneau ou avec le bouton reçu en MP. Sa demande arrive dans le salon choisi, et le staff accepte (le ban est levé) ou refuse.',
      `**Salon des demandes :** ${c.channel ? `<#${c.channel}>` : 'aucun, choisis-en un'}\n**Bans concernés :** ${target.id === guild.id ? 'ce serveur' : target.name}\n**MP au moment du ban :** ${c.on ? 'activé' : 'désactivé'}\n**Demandes en attente :** ${waiting}`,
      '-# Un membre banni ne voit plus ce serveur : mets le panneau sur un serveur de déban et choisis ici le serveur concerné, ou active le MP.',
    ],
    rows: [
      new ChannelSelectMenuBuilder().setCustomId('ap_chan').setPlaceholder('Salon où arrivent les demandes').setChannelTypes(ChannelType.GuildText).setMinValues(1).setMaxValues(1),
      ...(others.length ? [new StringSelectMenuBuilder().setCustomId('ap_target').setPlaceholder('Serveur dont les bans sont levés').addOptions(
        { label: 'Ce serveur', value: 'here', default: target.id === guild.id },
        ...others.map(g => ({ label: g.name.slice(0, 100), value: g.id, default: g.id === target.id })))] : []),
    ],
    actions: [['dm', c.on ? 'Désactiver le MP au moment du ban' : 'Activer le MP au moment du ban', 'Le banni reçoit un bouton pour contester']],
  };
}
async function action(i, what) {
  if (what !== 'dm') return;
  const c = conf(i.guildId);
  c.on = !c.on; store.save();
  return P.back(i, 'deban', c.on ? 'MP activé.' : 'MP désactivé.');
}
const command = i => P.open(i, 'deban');

// ---------- MP au banni ----------
function dmCard(guild, reason, can) {
  return card(null, [
    `## Banni de ${P.nameOf(guild)}`,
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
function staffCard(client, gid, uid, done) {
  const k = conf(gid).cases[uid] || {};
  const srv = k.srv && k.srv !== gid ? client.guilds.cache.get(k.srv) : null;
  return card(null, [
    `## ${P.emo(client, `${P.GAVEL} Nouvelle demande de déban`)}`,
    `**Utilisateur :** ${P.who(uid)}\n**Raison du ban :** ${k.reason || 'Aucune raison'}`,
    k.real && k.real !== k.reason ? `**Raison notée au moment du ban :** ${k.real}` : null,
    srv ? `**Serveur :** ${srv.name}` : null,
    `\n**Explications :**\n${k.text}`,
    done ? '-' : null,
    done ? `-# ${k.state === 'yes' ? 'Demande acceptée, ban levé' : 'Demande refusée'} par <@${k.by}>.` : null,
  ], done ? [] : [new ActionRowBuilder().addComponents(
    btn(`ap_yes:${gid}:${uid}`, 'Accepter et débannir', ButtonStyle.Success),
    btn(`ap_no:${gid}:${uid}`, 'Refuser', ButtonStyle.Danger))]);
}

async function onInteraction(i) {
  const [id, gid, uid] = i.customId.split(':');

  if (id === 'ap_chan' || id === 'ap_target') {
    if (!P.isAdmin(i)) return i.reply(secret(P.NEED));
    const c = conf(i.guildId);
    if (id === 'ap_chan') c.channel = i.values?.[0] || null;
    else if (i.values[0] === 'here') c.target = null;
    else {
      const g = i.client.guilds.cache.get(i.values[0]);
      if (!g || !(await canBan(g, i.user))) return i.reply(secret('Il faut la permission « Bannir des membres » sur ce serveur-là.'));
      c.target = g.id;
    }
    store.save();
    await P.back(i, 'deban', id === 'ap_chan' ? 'Salon enregistré.' : 'Serveur enregistré.');
    return id === 'ap_target' ? P.refresh(i.guild, 'deban') : undefined; // le panneau porte le nom de ce serveur
  }

  // Bouton du panneau (ap_ask) : le serveur est celui du panneau. Bouton du MP (ap_open) : le serveur du ban.
  const guild = id === 'ap_ask' ? i.guild : i.client.guilds.cache.get(gid);
  if (!guild) return i.reply(secret('Je ne suis plus sur ce serveur.'));
  const c = conf(guild.id);

  if (id === 'ap_ask' || id === 'ap_open') {
    const dm = id === 'ap_open', srv = dm ? guild : targetOf(guild);
    if (!c.channel || (dm && !c.on)) return i.reply(secret('Les demandes de déban ne sont pas ouvertes pour le moment.'));
    if (!dm && c.target && srv.id !== c.target) return i.reply(secret('Je ne suis plus sur le serveur concerné. Préviens le staff.'));
    const test = !dm && P.isAdmin(i); // un administrateur peut essayer le panneau sans être banni
    const later = !test && P.wait(c.cases[i.user.id], 'demande');
    if (later) return i.reply(secret(later));
    const ban = await srv.bans.fetch(i.user.id).catch(() => null);
    if (!ban && !test) return i.reply(secret(`Tu n’es pas banni de **${P.nameOf(guild, srv.name)}**.`));
    return i.showModal(modal(`ap_send:${guild.id}:${srv.id}`, 'Demande de déban', [
      ['Raison du ban', short('reason', true, { max: 200, value: ban?.reason?.slice(0, 200), placeholder: 'Pourquoi as-tu été banni ?' })],
      ['Explications', paragraph('why', true, { min: 10, max: 1500, placeholder: 'Explique ce qui s’est passé et pourquoi lever ton ban.' })],
    ]));
  }

  if (id === 'ap_send') {
    const later = !(i.guild && P.isAdmin(i)) && P.wait(c.cases[i.user.id], 'demande');
    if (later) return i.reply(secret(later));
    const ch = guild.channels.cache.get(c.channel);
    if (!ch) return i.reply(secret('Le salon des demandes n’existe plus. Contacte le staff autrement.'));
    const val = f => i.fields.getTextInputValue(f).trim();
    const k = c.cases[i.user.id] = { text: val('why'), reason: val('reason'), srv: uid || guild.id, at: Date.now() };
    const ban = await i.client.guilds.cache.get(k.srv)?.bans.fetch(i.user.id).catch(() => null);
    if (ban?.reason) k.real = ban.reason.slice(0, 500);
    const sent = await ch.send({ components: [staffCard(i.client, guild.id, i.user.id)], flags: V2, allowedMentions: P.NONE }).catch(() => null);
    if (!sent) { delete c.cases[i.user.id]; store.save(); return i.reply(secret('Je n’arrive pas à écrire dans le salon des demandes. Préviens le staff.')); }
    k.msg = sent.id;
    store.save();
    return i.reply(secret('## Demande envoyée', `Ta demande est arrivée chez le staff de **${P.nameOf(guild)}**. Tu recevras la réponse en MP, si tes messages privés sont ouverts.`));
  }

  if (id === 'ap_yes' || id === 'ap_no') {
    const k = c.cases[uid], srv = k && i.client.guilds.cache.get(k.srv || gid);
    if (!k || (k.msg && i.message && k.msg !== i.message.id)) return i.reply(secret('Cette demande n’existe plus, ou ce membre en a envoyé une plus récente.'));
    if (!srv) return i.reply(secret('Je ne suis plus sur le serveur concerné.'));
    if (!(srv.id === i.guildId ? i.memberPermissions?.has(PermissionFlagsBits.BanMembers) : await canBan(srv, i.user))) return i.reply(secret(`Il faut la permission « Bannir des membres »${srv.id === i.guildId ? '' : ` sur **${srv.name}**`}.`));
    if (k.state) return i.reply(secret('Cette demande a déjà reçu une réponse.'));
    const yes = id === 'ap_yes';
    k.state = yes ? 'yes' : 'no'; k.by = i.user.id; k.done = Date.now(); // noté avant d'attendre : deux clics ne comptent qu'une fois
    if (yes) {
      const why = await srv.bans.remove(uid, `Demande de déban acceptée par ${i.user.tag}`).then(() => null, e => (e?.code === 10026 ? null : globalThis.__glowWhy?.(e) || 'Discord a refusé.'));
      if (why) { k.state = undefined; k.done = undefined; return i.reply(secret(`Je n’arrive pas à débannir ce membre. ${why}`)); }
    }
    store.save();
    const name = P.nameOf(guild, srv.name), user = await i.client.users.fetch(uid).catch(() => null);
    await user?.send({ components: [card(null, [
      yes ? '## Demande de déban acceptée' : '## Demande de déban refusée',
      yes ? `Ton ban de **${name}** est levé. Tu peux revenir sur le serveur.` : `Le staff de **${name}** a refusé de lever ton ban. Tu pourras refaire une demande dans 7 jours.`,
    ])], flags: V2 }).catch(() => {});
    const done = staffCard(i.client, gid, uid, true);
    delete k.text; delete k.real; // la carte garde le texte, inutile de le garder en double
    return i.update({ components: [done], flags: V2, allowedMentions: P.NONE });
  }
}

module.exports = { command, notify, onBanAdd, onInteraction, settings, action, targetOf, conf };
