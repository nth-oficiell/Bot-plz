const { build } = require('../slash-core');

const LABELS = {
  info: 'Informations',
  utilitaires: 'Utilitaires',
  protection: 'Protection du serveur',
  moderation: 'Modération',
  logs: 'Logs',
  permission: 'Permission',
  vocal: 'Gestion des vocals',
  fun: 'Fun',
  invites: 'Traqueur d’invitations'
};

const CATALOGS = [
  require('./catalog-info'),
  require('./catalog-config'),
  require('./catalog-giveaway'),
  require('./catalog-fun'),
  require('./catalog-moderation'),
  require('./catalog-warnlist'),
  require('./catalog-tempmute'),
  require('./catalog-protection'),
  require('./catalog-logs'),
  require('./catalog-permission'),
  require('./catalog-vocal'),
  require('./catalog-invites'),
  require('./catalog-communaute')
];

const defs = Object.assign({}, ...CATALOGS);

for (const [key, def] of Object.entries(defs)) {
  if (!def.name) def.name = key;
  if (def.name !== key) throw new Error(`Commande ${key} : nom incohérent (${def.name}).`);
}


// +perm affiche les rôles de chaque permission (Permission 1 à Perm Admin).
{
  const permissions = require('../permissions');
  const owner = require('../owner');
  defs.perm.execute = i => i.reply(permissions.renderPerm(i.guild, owner.guildPrefix(i?.guildId || i?.guild?.id)));
}

// Aides communes à +setcmd et +delcmd : alias (bl → blacklist), action et niveau placés avant ou après.
{
  const permissions = require('../permissions');
  const core = require('../slash-core');
  const aliases = require('../aliases');
  const subperms = require('../subperms');
  const clean = raw => String(raw || '').trim().toLowerCase().replace(/^[^a-z0-9]+/, '').replace(/\s+/g, ' ');
  const known = raw => {
    const c = clean(raw);
    if (!c) return null;
    if (c === 'mybot' || permissions.isKnownCommand(c)) return c;
    const r = aliases.resolve(c);
    return permissions.isKnownCommand(r) ? r : null;
  };
  const split = (rawCmd, rawLevel) => {
    const cmdWords = String(rawCmd || '').trim().split(/\s+/).filter(Boolean);
    const lvlWords = String(rawLevel || '').trim().split(/\s+/).filter(Boolean);
    const full = permissions.parseLevel(lvlWords.join(' '));
    if (full !== null) return { level: full, words: cmdWords };
    for (const n of [2, 1]) {
      if (lvlWords.length <= n) continue;
      const l = permissions.parseLevel(lvlWords.slice(-n).join(' '));
      if (l !== null) return { level: l, words: [...cmdWords, ...lvlWords.slice(0, -n)] };
    }
    return null;
  };
  const levelName = n => (n === 0 ? 'Public' : n === 12 ? 'Gestions' : n === 13 ? 'Perm Admin' : `Perm${n}`);

  // +setcmd : règle une action (blvoc add 11) ou toute la commande.
  defs.setcmd.execute = i => {
    const p = require('../owner').guildPrefix(i?.guildId || i?.guild?.id);
    const manage = core.isBotOwner(i.user) || core.isBotBuyer(i.user) || require('../permctx').isBypass() || i.user.id === i.guild.ownerId
      || !!i.member?.permissions?.has(core.P.Administrator) || permissions.memberLevel(i.guild, i.member, i.user.id) >= permissions.MAX_LEVEL;
    if (!manage) return core.fail(i, "Tu n'as pas la permission d'utiliser cette commande.");
    const say = body => core.respond(i, { body, ephemeral: false });
    const st = permissions.state(i.guildId);
    const rawCmd = String(i.options.getString('commande') || '').trim();
    const parsed = split(rawCmd, i.options.getString('niveau'));
    if (!rawCmd || !parsed) return core.fail(i, `Utilisation : \`${p}setcmd <commande> <action> <niveau>\` (niveau : public, 1 à 11, perm1 à perm11, gestion ou admin)`);
    const { level } = parsed, words = parsed.words;
    const first = clean(words[0] || '');
    if (first === 'all') {
      const targets = permissions.commandNames().filter(c => !permissions.EXEMPT.has(c));
      for (const c of targets) st.levels[c] = level;
      permissions.save();
      return say(`**${targets.length}** commande(s) sont maintenant accessibles à partir de la **${levelName(level)}**`);
    }
    // La commande d'un autre bot (« -absence »…) passe avant celles de ce bot.
    const away = permissions.elsewhere({ client: i.client, guild: i.guild, userId: i.user.id, prefix: p, raw: words.join(' '), level });
    if (away) return away.ok ? say(away.text) : core.fail(i, away.text);
    const full = known(words.join(' '));
    const cmd = full || (words.length > 1 ? known(words[0]) : null);
    if (!cmd) return core.fail(i, `Commande inconnue : \`${clean(words.join(' '))}\``);
    // « blvoc add 11 » : règle seulement l'action add, pas toute la commande.
    const action = !full && words.length > 1 ? subperms.validAction(cmd, words.slice(1).join(' ')) : null;
    if (!action && !full && words.length > 1) {
      const list = subperms.names(cmd);
      return core.fail(i, list.length ? `\`${p}${cmd}\` n'a pas d'action « ${words.slice(1).join(' ').slice(0, 40)} ». Ses actions : ${list.map(x => `\`${x}\``).join(', ')}.` : `\`${p}${cmd}\` n'a pas d'action : écris seulement \`${p}setcmd ${cmd} <niveau>\`.`);
    }
    const key = action ? `${cmd} ${action}` : cmd;
    st.levels[key] = level;
    permissions.save();
    return say(`La commande \`${p}${key}\` est maintenant accessible à partir de la **${levelName(level)}**`);
  };

  // +delcmd : enlève une règle de niveau (commande, action ou all) posée par +setcmd.
  defs.delcmd = {
    category: 'permission',
    perms: core.P.Administrator,
    name: 'delcmd',
    description: "Supprimer le niveau de permission d'une commande (ou de toutes)",
    options: b => b
      .addStringOption(o => o.setName('commande').setDescription('Nom de la commande ou all').setRequired(true))
      .addStringOption(o => o.setName('niveau').setDescription('Niveau (public, 1 à 11, perm1 à perm11, gestion ou admin)').setRequired(true)),
    execute: i => {
      const p = require('../owner').guildPrefix(i?.guildId || i?.guild?.id);
      const manage = core.isBotOwner(i.user) || core.isBotBuyer(i.user) || require('../permctx').isBypass() || i.user.id === i.guild.ownerId
        || !!i.member?.permissions?.has(core.P.Administrator) || permissions.memberLevel(i.guild, i.member, i.user.id) >= permissions.MAX_LEVEL;
      if (!manage) return core.fail(i, "Tu n'as pas la permission d'utiliser cette commande.");
      const say = body => core.respond(i, { body, ephemeral: false });
      const st = permissions.state(i.guildId);
      const rawCmd = String(i.options.getString('commande') || '').trim();
      const parsed = split(rawCmd, i.options.getString('niveau'));
      if (!rawCmd || !parsed) return core.fail(i, `Utilisation : \`${p}delcmd <commande> [action] <niveau>\` (niveau : public, 1 à 11, perm1 à perm11, gestion ou admin)`);
      const { level, words } = parsed;
      const first = clean(words[0] || '');
      if (first === 'all') {
        let n = 0;
        for (const [c, lvl] of Object.entries(st.levels)) if (lvl === level) { delete st.levels[c]; n++; }
        permissions.save();
        return say(`**${n}** commande(s) de la **${levelName(level)}** remises par défaut`);
      }
      // La commande d'un autre bot (« -absence »…) passe avant celles de ce bot.
      const away = permissions.elsewhere({ client: i.client, guild: i.guild, userId: i.user.id, prefix: p, raw: words.join(' '), level, remove: true });
      if (away) return away.ok ? say(away.text) : core.fail(i, away.text);
      const full = known(words.join(' '));
      const cmd = full || (words.length > 1 ? known(words[0]) : null);
      if (!cmd) return core.fail(i, `Commande inconnue : \`${clean(words.join(' '))}\``);
      const action = !full && words.length > 1 ? subperms.validAction(cmd, words.slice(1).join(' ')) : null;
      const key = action ? `${cmd} ${action}` : cmd;
      if (st.levels[key] === undefined) return core.fail(i, `\`${p}${key}\` n'a pas de niveau réglé.`);
      if (st.levels[key] !== level) return core.fail(i, `\`${p}${key}\` n'est pas réglée sur la **${levelName(level)}**.`);
      delete st.levels[key];
      permissions.save();
      return say(`La commande \`${p}${key}\` est remise par défaut`);
    }
  };
}

// +hide / +unhide : sur une catégorie, cache ou affiche aussi tous ses salons.
{
  const { ChannelType } = require('discord.js');
  const core = require('../slash-core');
  const logs = require('../logs');
  for (const [name, hide] of [['hide', true], ['unhide', false]]) {
    const def = defs[name];
    if (!def) continue;
    def.execute = async i => {
      const denied = "Tu n'as pas la permission d'utiliser cette commande.";
      if (typeof core.hasModAccess === 'function' ? !core.hasModAccess(i.member, i.user, i.guildId, [core.P.ManageChannels]) : !i.member?.permissions?.has?.(core.P.ManageChannels)) {
        return core.fail(i, denied);
      }
      const channel = i.options.getChannel('salon') || i.channel;
      const isCat = channel.type === ChannelType.GuildCategory;
      const targets = isCat ? [channel, ...[...i.guild.channels.cache.values()].filter(c => c.parentId === channel.id && !c.isThread())] : [channel];
      const reason = `${isCat ? 'Catégorie' : 'Salon'} ${hide ? 'caché' : 'visible'} par ${i.user.tag}`;
      let n = 0;
      for (const ch of targets) {
        try { await ch.permissionOverwrites.edit(i.guild.id, { ViewChannel: hide ? false : null }, { reason }); n++; } catch {}
      }
      if (!n) return core.fail(i, isCat ? "Je n'ai pas la permission de modifier cette catégorie." : "Je n'ai pas la permission de modifier ce salon.");
      const word = isCat ? `la catégorie <#${channel.id}>${n > 1 ? ` et ses **${n - 1}** salon(s)` : ''}` : `le salon <#${channel.id}>`;
      await core.respond(i, { body: hide ? `Les membres ne peuvent plus voir ${word}` : `Les membres peuvent à nouveau voir ${word}`, ephemeral: false });
      logs.record(i.guild, { type: name, userId: null, moderatorId: i.user.id, body: `${i.user} a utilisé la commande \`${name}\` sur ${isCat ? 'la catégorie' : 'le salon'} <#${channel.id}>` }).catch(() => {});
    };
  }
}

// Permissions par action : chaque commande passe par subperms.block (règle « +setcmd cmd action niveau »).
{
  const subperms = require('../subperms');
  for (const [name, def] of Object.entries(defs)) {
    if (typeof def.execute !== 'function') continue;
    const run = def.execute;
    def.execute = async (i, client, sub) => {
      const stop = subperms.block(name, i, sub);
      if (stop) return stop;
      return run(i, client, sub);
    };
  }
}

const built = new Map();
function all(includePrefixOnly = false) {
  return Object.values(defs).filter(def => includePrefixOnly || !def.prefixOnly).map(def => ({
    name: def.name,
    description: def.description,
    category: def.category
  }));
}
function make(name) {
  if (!built.has(name)) {
    const def = defs[name];
    if (!def) throw new Error(`Commande inconnue : ${name}`);
    built.set(name, build(def));
  }
  return built.get(name);
}
function names() {
  return Object.keys(defs);
}

module.exports = { LABELS, all, make, names, defs };
