const { ChannelType } = require('discord.js');
const { P, fail, respond, hasModAccess, roleAbove } = require('../slash-core');
const logs = require('../logs');
const voice = require('../voice');
const permissions = require('../permissions');

const VOICE_TYPES = [ChannelType.GuildVoice, ChannelType.GuildStageVoice];
const isVoice = c => !!c && VOICE_TYPES.includes(c.type);
const defs = {};
const deny = i => fail(i, "Tu n'as pas la permission d'utiliser cette commande.");
const allowed = (i, perm) => hasModAccess(i.member, i.user, i.guildId, [perm]);
const say = (i, body) => respond(i, { body, ephemeral: false });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const choices = (...names) => names.map(n => ({ name: n, value: n }));
const base = { category: 'vocal' };

const voiceOpt = (o, name = 'salon', desc = 'Salon vocal') => o.setName(name).setDescription(desc).addChannelTypes(...VOICE_TYPES);
const userOpt = o => o.setName('membre').setDescription('Membre (mention ou ID)').setRequired(true);
const reasonOpt = o => o.setName('raison').setDescription('Raison').setMaxLength(400);
const reasonOf = i => (i.options.getString('raison') || '').trim() || 'Aucune raison';
const voiceChannels = guild => [...guild.channels.cache.values()].filter(isVoice);
const myChannel = i => i.member?.voice?.channel || null;

async function memberOf(i) {
  const user = i.options.getUser('membre');
  if (!user) throw new Error('Membre introuvable.');
  const member = await i.guild.members.fetch(user.id).catch(() => null);
  if (!member) throw new Error("Ce membre n'est pas sur le serveur.");
  return member;
}

async function moveAll(members, dest, reason) {
  let n = 0;
  for (const m of members) {
    if (m.voice.channelId === dest.id) continue;
    await m.voice.setChannel(dest, reason).then(() => n++).catch(() => {});
  }
  return n;
}

function listPayload(i, title, items, emptyText) {
  return respond(i, { title, body: `${items.length ? items.join('\n') : emptyText}\n\n**Total :** ${items.length}`, ephemeral: false });
}

// ---------- Mute / sourdine / déconnexion ----------
function voiceState(name, description, apply, doneText, mutes) {
  defs[name] = {
    ...base,
    name,
    description,
    perms: mutes === 'deaf' ? P.DeafenMembers : P.MuteMembers,
    options: b => b.addUserOption(userOpt).addStringOption(reasonOpt),
    execute: async i => {
      const perm = mutes === 'deaf' ? P.DeafenMembers : P.MuteMembers;
      if (!allowed(i, perm)) return deny(i);
      const member = await memberOf(i);
      if (!member.voice.channelId) return fail(i, "Ce membre n'est pas dans un salon vocal.");
      const reason = reasonOf(i);
      await apply(member, `${i.user.tag} : ${reason}`);
      await member.user.send(require('../kit').note(`${doneText.dm} sur **${i.guild.name}**${doneText.reason ? `, raison : **${reason}**` : ''}.`)).catch(() => {});
      await say(i, `${member} ${doneText.chat}`);
      await logs.record(i.guild, { type: name, userId: member.id, moderatorId: i.user.id, reason });
    }
  };
}
voiceState('voicemute', 'Mute un membre en vocal', (m, r) => m.voice.setMute(true, r), { dm: 'Tu as été **mute vocal**', chat: 'a été mute en vocal', reason: true }, 'mute');
voiceState('unvoicemute', 'Unmute un membre en vocal', (m, r) => m.voice.setMute(false, r), { dm: "Tu n'es plus **mute vocal**", chat: 'a été unmute en vocal', reason: false }, 'mute');
voiceState('voicedeaf', 'Mute casque un membre en vocal', (m, r) => m.voice.setDeaf(true, r), { dm: 'Tu as été mis **en sourdine casque**', chat: 'a été mis en sourdine casque', reason: true }, 'deaf');
voiceState('unvoicedeaf', 'Unmute casque un membre en vocal', (m, r) => m.voice.setDeaf(false, r), { dm: "Tu n'es plus **en sourdine casque**", chat: "n'est plus en sourdine casque", reason: false }, 'deaf');

defs.voicekick = {
  ...base,
  name: 'voicekick',
  description: 'Déconnecter un membre de son salon vocal',
  perms: P.MoveMembers,
  options: b => b.addUserOption(userOpt).addStringOption(reasonOpt),
  execute: async i => {
    if (!allowed(i, P.MoveMembers)) return deny(i);
    const member = await memberOf(i);
    if (!member.voice.channelId) return fail(i, "Ce membre n'est pas dans un salon vocal.");
    const reason = reasonOf(i);
    await member.voice.disconnect(`${i.user.tag} : ${reason}`);
    await say(i, `${member} a été déconnecté de son salon vocal`);
    await logs.record(i.guild, { type: 'voicekick', userId: member.id, moderatorId: i.user.id, reason });
  }
};

defs.voicemove = {
  ...base,
  name: 'voicemove',
  description: 'Déplacer un membre dans un salon vocal',
  perms: P.MoveMembers,
  options: b => b.addUserOption(userOpt).addChannelOption(o => voiceOpt(o, 'salon', 'Salon de destination (défaut : ton salon vocal)')),
  execute: async i => {
    if (!allowed(i, P.MoveMembers)) return deny(i);
    const member = await memberOf(i);
    const dest = i.options.getChannel('salon') || myChannel(i);
    if (!dest) return fail(i, 'Indique un salon vocal ou rejoins-en un.');
    if (!member.voice.channelId) return fail(i, "Ce membre n'est pas dans un salon vocal.");
    await member.voice.setChannel(dest, `Déplacé par ${i.user.tag}`);
    return say(i, `${member} a été déplacé dans <#${dest.id}>`);
  }
};

// ---------- Déplacements de masse ----------
defs.bring = {
  ...base,
  name: 'bring',
  description: 'Déplacer tous les membres d\'un salon vocal (ou de tous) vers un autre salon',
  perms: P.MoveMembers,
  options: b => b
    .addStringOption(o => o.setName('cible').setDescription('all = tous les salons vocaux').addChoices({ name: 'Tous les salons vocaux', value: 'all' }))
    .addChannelOption(o => voiceOpt(o, 'salon1', 'Salon source (ou destination avec all)'))
    .addChannelOption(o => voiceOpt(o, 'salon2', 'Salon de destination')),
  execute: async i => {
    if (!allowed(i, P.MoveMembers)) return deny(i);
    await i.deferReply();
    const all = i.options.getString('cible') === 'all';
    const first = i.options.getChannel('salon1');
    const second = i.options.getChannel('salon2');
    let sources;
    let dest;
    if (all) {
      dest = first || myChannel(i);
      sources = voiceChannels(i.guild).filter(c => c.id !== dest?.id);
    } else {
      const src = first || myChannel(i);
      if (!src) return fail(i, 'Indique le salon vocal source.');
      dest = second || (first ? myChannel(i) : null);
      sources = [src];
    }
    if (!dest) return fail(i, 'Indique un salon de destination ou rejoins un salon vocal.');
    const members = sources.flatMap(c => [...c.members.values()]);
    if (!members.length) return fail(i, 'Aucun membre à déplacer.');
    const n = await moveAll(members, dest, `Bring par ${i.user.tag}`);
    return say(i, `**${n}** membre(s) déplacé(s) vers <#${dest.id}>`);
  }
};

defs.bringcc = {
  ...base,
  name: 'bringcc',
  description: 'Déplacer aléatoirement les membres d\'un salon vers les vocaux d\'une catégorie',
  perms: P.MoveMembers,
  options: b => b
    .addChannelOption(o => o.setName('cible').setDescription('Catégorie (ou un salon vocal de la catégorie)').setRequired(true)
      .addChannelTypes(ChannelType.GuildCategory, ...VOICE_TYPES))
    .addChannelOption(o => voiceOpt(o, 'source', 'Salon source (défaut : ton salon vocal)')),
  execute: async i => {
    if (!allowed(i, P.MoveMembers)) return deny(i);
    await i.deferReply();
    const target = i.options.getChannel('cible');
    const categoryId = target.type === ChannelType.GuildCategory ? target.id : target.parentId;
    if (!categoryId) return fail(i, "Ce salon n'est dans aucune catégorie.");
    const source = i.options.getChannel('source') || myChannel(i);
    if (!source) return fail(i, 'Indique le salon vocal source ou rejoins-en un.');
    const dests = voiceChannels(i.guild).filter(c => c.parentId === categoryId && c.id !== source.id);
    if (!dests.length) return fail(i, 'Aucun salon vocal dans cette catégorie.');
    const members = [...source.members.values()];
    if (!members.length) return fail(i, 'Aucun membre à déplacer.');
    let n = 0;
    for (const m of members) {
      const dest = dests[Math.floor(Math.random() * dests.length)];
      await m.voice.setChannel(dest, `Bringcc par ${i.user.tag}`).then(() => n++).catch(() => {});
    }
    return say(i, `**${n}** membre(s) déplacé(s) aléatoirement dans la catégorie **${i.guild.channels.cache.get(categoryId)?.name}**`);
  }
};

defs.rolemove = {
  ...base,
  name: 'rolemove',
  description: 'Déplacer tous les membres ayant un rôle vers un salon vocal',
  perms: P.MoveMembers,
  options: b => b
    .addRoleOption(o => o.setName('role').setDescription('Rôle (mention ou ID)').setRequired(true))
    .addChannelOption(o => voiceOpt(o, 'salon', 'Salon de destination (défaut : ton salon vocal)')),
  execute: async i => {
    if (!allowed(i, P.MoveMembers)) return deny(i);
    await i.deferReply();
    const role = i.options.getRole('role');
    const dest = i.options.getChannel('salon') || myChannel(i);
    if (!dest) return fail(i, 'Indique un salon vocal ou rejoins-en un.');
    const members = voiceChannels(i.guild).flatMap(c => [...c.members.values()]).filter(m => m.roles.cache.has(role.id));
    if (!members.length) return fail(i, `Aucun membre avec le rôle **${role.name}** n'est en vocal.`);
    const n = await moveAll(members, dest, `Rolemove par ${i.user.tag}`);
    return say(i, `**${n}** membre(s) avec le rôle ${role} déplacé(s) vers <#${dest.id}>`);
  }
};

defs.cleanup = {
  ...base,
  name: 'cleanup',
  description: 'Déconnecter tous les membres d\'un salon vocal ou du serveur',
  perms: P.MoveMembers,
  options: b => b
    .addStringOption(o => o.setName('cible').setDescription('all = tout le serveur').addChoices({ name: 'Tout le serveur', value: 'all' }))
    .addChannelOption(o => voiceOpt(o, 'salon', 'Salon vocal à vider (défaut : ton salon vocal)')),
  execute: async i => {
    if (!allowed(i, P.MoveMembers)) return deny(i);
    await i.deferReply();
    const all = i.options.getString('cible') === 'all';
    const channel = i.options.getChannel('salon') || myChannel(i);
    if (!all && !channel) return fail(i, 'Indique un salon vocal, `all`, ou rejoins un salon vocal.');
    const members = (all ? voiceChannels(i.guild) : [channel]).flatMap(c => [...c.members.values()]);
    if (!members.length) return fail(i, 'Aucun membre à déconnecter.');
    let n = 0;
    for (const m of members) await m.voice.disconnect(`Cleanup par ${i.user.tag}`).then(() => n++).catch(() => {});
    await say(i, all ? `**${n}** membre(s) déconnecté(s) du serveur` : `**${n}** membre(s) déconnecté(s) de <#${channel.id}>`);
    await logs.record(i.guild, { type: 'cleanup', userId: null, moderatorId: i.user.id, body: `${i.user} a utilisé \`cleanup\` : ${n} membre(s) déconnecté(s)` });
  }
};

// ---------- Recherche, joinvoc, wakeup ----------
defs.find = {
  ...base,
  name: 'find',
  description: 'Trouver un membre dans un salon vocal du serveur',
  perms: P.MoveMembers,
  options: b => b.addUserOption(userOpt),
  execute: async i => {
    if (!allowed(i, P.MoveMembers)) return deny(i);
    const member = await memberOf(i);
    const channel = member.voice.channel;
    if (!channel) return say(i, `${member} n'est dans aucun salon vocal`);
    return say(i, `${member} est dans <#${channel.id}> (**${channel.members.size}** membre(s) dans le salon)`);
  }
};

defs.joinvoc = {
  ...base,
  name: 'joinvoc',
  description: 'Rejoindre le salon vocal d\'un membre',
  perms: P.MoveMembers,
  options: b => b.addUserOption(userOpt),
  execute: async i => {
    if (!allowed(i, P.MoveMembers)) return deny(i);
    const member = await memberOf(i);
    const channel = member.voice.channel;
    if (!channel) return fail(i, "Ce membre n'est pas dans un salon vocal.");
    if (!i.member.voice.channelId) return fail(i, 'Tu dois être connecté à un salon vocal pour être déplacé.');
    if (voice.state(i.guildId).antijoinvoc.includes(channel.id) && !voice.isOwnerLike(i.guild, i.user.id)) {
      return fail(i, 'Ce salon est protégé contre le joinvoc.');
    }
    await i.member.voice.setChannel(channel, 'Joinvoc');
    return say(i, `Tu as rejoint ${member} dans <#${channel.id}>`);
  }
};

defs.wakeup = {
  ...base,
  name: 'wakeup',
  description: 'Déplacer un membre dans plusieurs salons vocaux pour le réveiller',
  perms: P.MoveMembers,
  options: b => b
    .addUserOption(userOpt)
    .addIntegerOption(o => o.setName('nombre').setDescription('Nombre de déplacements (1 à 15, défaut : 5)').setMinValue(1).setMaxValue(15))
    .addStringOption(o => o.setName('mode').setDescription('random (aléatoire) ou ordre (ordre du serveur)').addChoices(...choices('random', 'ordre'))),
  execute: async i => {
    if (!allowed(i, P.MoveMembers)) return deny(i);
    const member = await memberOf(i);
    const origin = member.voice.channel;
    if (!origin) return fail(i, "Ce membre n'est pas dans un salon vocal.");
    const count = Math.min(Math.max(i.options.getInteger('nombre') || 5, 1), 15);
    const mode = i.options.getString('mode') || 'random';
    const pool = voiceChannels(i.guild).filter(c => c.id !== origin.id && c.viewable);
    if (!pool.length) return fail(i, 'Il faut au moins un autre salon vocal.');
    await say(i, `${member} est en train d'être réveillé (**${count}** déplacements)`);
    const ordered = [...pool].sort((a, b) => a.rawPosition - b.rawPosition);
    for (let n = 0; n < count; n++) {
      const dest = mode === 'ordre' ? ordered[n % ordered.length] : pool[Math.floor(Math.random() * pool.length)];
      const fresh = await i.guild.members.fetch(member.id).catch(() => null);
      if (!fresh?.voice.channelId) break;
      await fresh.voice.setChannel(dest, `Wakeup par ${i.user.tag}`).catch(() => {});
      await sleep(900);
    }
    const last = await i.guild.members.fetch(member.id).catch(() => null);
    if (last?.voice.channelId) await last.voice.setChannel(origin, 'Wakeup : retour au salon').catch(() => {});
  }
};

// ---------- Configuration : antijoinvoc, blvoc, voiceroles ----------
const ACTIONS = choices('add', 'remove', 'clear', 'list');

defs.antijoinvoc = {
  ...base,
  name: 'antijoinvoc',
  description: 'Configurer les salons protégés contre le joinvoc',
  perms: P.ManageGuild,
  options: b => b
    .addStringOption(o => o.setName('action').setDescription('add, remove, clear ou list (vide = list)').addChoices(...ACTIONS))
    .addChannelOption(o => voiceOpt(o, 'salon', 'Salon vocal (défaut : ton salon vocal)')),
  execute: i => {
    if (!allowed(i, P.ManageGuild)) return deny(i);
    const st = voice.state(i.guildId);
    const action = i.options.getString('action') || 'list';
    const channel = i.options.getChannel('salon') || myChannel(i);
    if (action === 'list') return listPayload(i, 'Salons protégés contre le join vocal', st.antijoinvoc.map(id => `- <#${id}>`), 'Aucun salon répertorié');
    if (action === 'clear') {
      st.antijoinvoc = [];
      voice.save();
      return say(i, 'Plus aucun salon n\'est protégé contre le joinvoc');
    }
    if (!channel) return fail(i, 'Indique un salon vocal ou rejoins-en un.');
    if (action === 'add') {
      if (st.antijoinvoc.includes(channel.id)) return fail(i, 'Ce salon est déjà protégé.');
      st.antijoinvoc.push(channel.id);
      voice.save();
      return say(i, `<#${channel.id}> est maintenant protégé contre le joinvoc`);
    }
    if (!st.antijoinvoc.includes(channel.id)) return fail(i, "Ce salon n'est pas protégé.");
    st.antijoinvoc = st.antijoinvoc.filter(id => id !== channel.id);
    voice.save();
    return say(i, `<#${channel.id}> n'est plus protégé contre le joinvoc`);
  }
};

defs.blvoc = {
  ...base,
  name: 'blvoc',
  description: 'Gérer la blacklist vocale (membres ou rôles déconnectés des vocaux)',
  perms: P.ManageGuild,
  options: b => b
    .addStringOption(o => o.setName('action').setDescription('add, remove, clear ou list (vide = list)').addChoices(...ACTIONS))
    .addStringOption(o => o.setName('cible').setDescription('@rôle ou ID/@membre')),
  execute: i => {
    if (!allowed(i, P.ManageGuild)) return deny(i);
    const st = voice.state(i.guildId);
    const action = i.options.getString('action') || 'list';
    if (action === 'list') {
      return listPayload(i, 'Blacklist vocale', st.blvoc.map(id => `- ${permissions.mentionId(i.guild, id)}`), 'Aucun élément dans la blacklist vocale');
    }
    if (action === 'clear') {
      st.blvoc = [];
      voice.save();
      return say(i, 'La blacklist vocale a été vidée');
    }
    const targets = permissions.parseTargets(i.guild, i.options.getString('cible'));
    if (!targets.length) return fail(i, 'Mentionne un rôle ou un membre (ou donne un ID).');
    if (action === 'add') {
      for (const t of targets) if (!st.blvoc.includes(t.id)) st.blvoc.push(t.id);
      voice.save();
      return say(i, `${targets.map(permissions.mention).join(', ')} ajouté à la blacklist vocale`);
    }
    const removed = targets.filter(t => st.blvoc.includes(t.id));
    if (!removed.length) return fail(i, "Cet élément n'est pas dans la blacklist vocale.");
    st.blvoc = st.blvoc.filter(id => !removed.some(t => t.id === id));
    voice.save();
    return say(i, `${removed.map(permissions.mention).join(', ')} retiré de la blacklist vocale`);
  }
};

defs.voiceroles = {
  ...base,
  name: 'voiceroles',
  description: 'Rôles ajoutés quand un membre rejoint un vocal, retirés quand il le quitte',
  perms: P.ManageRoles,
  options: b => b
    .addStringOption(o => o.setName('action').setDescription('add, remove, clear ou list (vide = list)').addChoices(...ACTIONS))
    .addRoleOption(o => o.setName('role').setDescription('Rôle concerné')),
  execute: i => {
    if (!allowed(i, P.ManageRoles)) return deny(i);
    const st = voice.state(i.guildId);
    const action = i.options.getString('action') || 'list';
    const role = i.options.getRole('role');
    if (action === 'list') return listPayload(i, 'Voiceroles', st.voiceroles.map(id => `- <@&${id}>`), 'Aucun rôle voicerole configuré');
    if (action === 'clear') {
      st.voiceroles = [];
      voice.save();
      return say(i, 'Tous les voiceroles ont été supprimés');
    }
    if (!role) return fail(i, 'Mentionne un rôle.');
    if (action === 'add') {
      if (role.managed || role.id === i.guild.id) return fail(i, 'Ce rôle ne peut pas être attribué.');
      if (!role.editable) return fail(i, "Ce rôle est au-dessus de mon rôle le plus haut : je ne peux pas l'attribuer.");
      if (roleAbove(i, role)) return fail(i, 'Ce rôle est au-dessus ou égal à ton rôle le plus haut.');
      if (st.voiceroles.includes(role.id)) return fail(i, 'Ce rôle est déjà un voicerole.');
      st.voiceroles.push(role.id);
      voice.save();
      return say(i, `${role} sera donné en rejoignant un vocal et retiré en le quittant`);
    }
    if (!st.voiceroles.includes(role.id)) return fail(i, "Ce rôle n'est pas un voicerole.");
    st.voiceroles = st.voiceroles.filter(id => id !== role.id);
    voice.save();
    return say(i, `${role} n'est plus un voicerole`);
  }
};

// ---------- Vocaux temporaires ----------
const tempvoice = require('../tempvoice');
const PV_ACTIONS = ['rename', 'set', 'open', 'private', 'add', 'del', 'kick', 'mute', 'unmute', 'deaf', 'undeaf', 'kickall', 'muteall', 'unmuteall', 'deafall', 'undeafall', 'invite', 'limit', 'close', 'transfer'];

defs.tempvoice = {
  ...base,
  name: 'tempvoice',
  prefixOnly: true,
  description: 'Configurer les vocaux temporaires (salon source, panel, rôles, commandes)',
  perms: P.ManageGuild,
  execute: i => {
    if (!allowed(i, P.ManageGuild)) return deny(i);
    return i.reply(tempvoice.renderSettings(i.guild, i.user.id, 'main'));
  }
};

defs.pv = {
  ...base,
  name: 'pv',
  prefixOnly: true,
  description: 'Gérer ton salon vocal temporaire (rename, mute, kick, limit, transfer...)',
  options: b => b
    .addStringOption(o => o.setName('action').setDescription('Action à effectuer').setRequired(true).addChoices(...choices(...PV_ACTIONS)))
    .addStringOption(o => o.setName('valeur').setDescription('Nom, membre, rôle, nombre ou visible/invisible')),
  execute: async i => {
    const action = i.options.getString('action');
    const value = (i.options.getString('valeur') || '').trim();
    const channel = tempvoice.ownedChannel(i.guild, i.member);
    if (!channel) return fail(i, 'Va dans ton salon vocal temporaire pour utiliser cette commande.');
    const owner = i.member;
    const text = await tempvoice.perform(i.guild, channel, owner, action, value);
    if (action === 'close') return;
    return say(i, text);
  }
};

module.exports = defs;
