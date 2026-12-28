// « Créer la configuration » (+panneaux) : crée les salons d'un panneau, les règle, puis envoie le panneau.
// Ce qui existe déjà est gardé : un second clic ne crée que ce qui manque.
const { ChannelType, OverwriteType, PermissionFlagsBits: F } = require('discord.js');
const store = require('./store');

const MOD = [F.BanMembers, F.KickMembers, F.ModerateMembers, F.ManageGuild];
// panel : salon du panneau. inbox : salon privé où arrivent les demandes, vu par les rôles qui ont une des permissions de `who`.
const PLAN = {
  deban: { panel: 'demande-de-deban', topic: 'Contester un ban', inbox: 'demandes-deban', who: [F.BanMembers] },
  absences: { panel: 'panneau-absences', topic: 'Déclarer une absence ou un retour', hidden: true, inbox: 'absences-staff', who: MOD },
  recrutement: { panel: 'recrutement-staff', topic: 'Postuler pour rejoindre l’équipe', inbox: 'candidatures', who: [F.ManageRoles, F.ManageGuild] },
  roleperso: { panel: 'roles-perso', topic: 'Le rôle perso des boosters' },
};
const TALK = [F.SendMessages, F.SendMessagesInThreads, F.CreatePublicThreads, F.CreatePrivateThreads, F.AddReactions];

// Pourquoi on ne peut pas lancer la création.
function refusal(i) {
  if (!i.memberPermissions.has(F.ManageChannels)) return 'Il faut la permission « Gérer les salons ».';
  if (!i.guild.members.me.permissions.has(F.ManageChannels)) return 'Il me manque la permission « Gérer les salons ». Donne-la à mon rôle, puis recommence.';
  return null;
}

function overwrites(guild, roles, hidden, quiet) {
  const me = guild.members.me, ok = bits => bits.filter(b => me.permissions.has(b)); // Discord refuse un réglage que le bot n'a pas lui-même
  return [
    { id: guild.id, type: OverwriteType.Role, deny: ok([...(hidden ? [F.ViewChannel] : []), ...(quiet ? TALK : [])]) },
    { id: me.id, type: OverwriteType.Member, allow: ok([F.ViewChannel, F.SendMessages, F.ReadMessageHistory, F.EmbedLinks, F.AttachFiles]) },
    ...(hidden ? roles.map(id => ({ id, type: OverwriteType.Role, allow: ok([F.ViewChannel]) })) : []),
  ];
}
// Les administrateurs voient déjà tout : inutile de les ajouter à chaque salon.
const staffRoles = (guild, who = MOD) => [...guild.roles.cache.values()].filter(r => r.id !== guild.id && !r.managed && !r.permissions.has(F.Administrator) && r.permissions.any(who)).map(r => r.id).slice(0, 20);

// Renvoie la phrase à afficher. `conf` : réglages de panneaux.js. +setupall donne en plus `named` (façon d'écrire les salons),
// `staff` (rôles à qui montrer les salons privés s'il n'y en a pas d'autre), `track` (retient ce qui est créé)
// `pub` (permissions des panneaux publics, sur un serveur où il faut un rôle pour voir les salons) et `strict` (une erreur n'est pas avalée).
async function run(guild, kinds, conf, { named = n => n, staff = [], track, pub, strict } = {}) {
  const P = require('./panneaux'), made = [], notes = [];
  const here = id => (id ? guild.channels.cache.get(id) : null);
  const reason = 'Panneaux : création de la configuration';
  const create = async (k, name, topic, permissionOverwrites) => {
    if (!here(conf.cat)) { conf.cat = (await guild.channels.create({ name: 'Panneaux', type: ChannelType.GuildCategory, reason })).id; track?.channels.push(conf.cat); store.save(); }
    const ch = await guild.channels.create({ name: named(name, k), topic, type: ChannelType.GuildText, parent: conf.cat, permissionOverwrites, reason });
    made.push(`<#${ch.id}>`); track?.channels.push(ch.id);
    return ch;
  };
  try {
    for (const k of kinds) {
      const plan = PLAN[k], mod = P.KINDS[k].mod(), c = mod.conf(guild.id);
      const chosen = (c.staff || []).filter(id => guild.roles.cache.has(id)), able = staffRoles(guild, plan.who), roles = chosen.length ? chosen : able.length ? able : staff;
      if (plan.inbox && !here(c.channel)) {
        c.channel = (await create(k, plan.inbox, `${P.KINDS[k].label} : ce que reçoit le staff`, overwrites(guild, roles, true))).id;
        store.save();
        if (!roles.length) notes.push(`Seuls les administrateurs voient <#${c.channel}> : ajoute ton staff dans les permissions du salon.`);
      }
      if (k === 'absences' && !guild.roles.cache.has(c.role)) {
        const role = await guild.roles.create({ name: 'Absent', permissions: [], mentionable: false, reason }).catch(() => null);
        if (role) { c.role = role.id; store.save(); made.push(`<@&${role.id}>`); track?.roles.push(role.id); } else notes.push('Je n’ai pas pu créer le rôle « Absent » (permission « Gérer les rôles »).');
      }
      await P.refresh(guild, k); // oublie les panneaux supprimés à la main
      if (!conf.posts[k]?.length) {
        const rooms = (conf.rooms ??= {});
        const ch = here(rooms[k]) || await create(k, plan.panel, plan.topic, !plan.hidden && pub ? pub() : overwrites(guild, roles, plan.hidden, true));
        rooms[k] = ch.id; store.save();
        if (!(await P.publish(guild, k, ch))) notes.push(`Je n’arrive pas à écrire dans <#${ch.id}>.`);
      }
      if (k === 'deban' && mod.targetOf(guild).id === guild.id) {
        if (!c.on) { c.on = true; store.save(); }
        notes.push('Un membre banni ne voit plus ce serveur : il reçoit donc le bouton en MP au moment du ban.');
      }
      if (k === 'recrutement' && !c.role) notes.push('Il te reste à choisir le rôle donné aux candidatures acceptées (page « Recrutement staff »).');
    }
  } catch (e) { if (strict) throw e; notes.unshift(`Je me suis arrêté en route. ${globalThis.__glowWhy?.(e) || 'Discord a refusé.'} Corrige, puis reclique : je reprendrai où j’en étais.`); }
  return [made.length ? `Créé : ${made.join(', ')}.` : 'Tout était déjà en place.', ...notes].join(' ');
}

module.exports = { run, refusal, overwrites, staffRoles };
