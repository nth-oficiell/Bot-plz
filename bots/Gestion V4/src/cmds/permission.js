const { PermissionFlagsBits: P } = require('discord.js');
const { store, resolveChannel } = require('../core');
const perms = require('../permissions');

const levelName = n => (n === 0 ? 'Public' : `Perm${n}`);
const cleanCmd = raw => String(raw || '').trim().toLowerCase().replace(/^[^a-z0-9]+/, '');
const canManage = ctx => ctx.guild.ownerId === ctx.author.id || perms.memberLevel(ctx.guild, ctx.member, ctx.author.id) >= 9 || ctx.can([P.Administrator]);
// « -absence » : la commande d'un autre bot. Répond et renvoie la réponse si c'en était une.
const other = (ctx, raw, what) => {
  const r = perms.elsewhere({ client: ctx.client, guild: ctx.guild, userId: ctx.author.id, prefix: ctx.prefix, raw, ...what });
  return r && (r.ok ? ctx.ok('Permission', r.text) : ctx.fail(r.text));
};
const deny = ctx => ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");

module.exports = [
  {
    name: 'perm', description: 'Afficher la liste des rôles par permission', category: 'permission',
    execute: ctx => ctx.channel.send(perms.renderPerm(ctx.guild, ctx.prefix))
  },
  {
    name: 'helpall', description: 'Afficher les commandes accessibles par niveau de permission', category: 'permission',
    execute: ctx => ctx.channel.send(perms.renderHelpAll(ctx.guild, ctx.author.id, '0', 0, ctx.prefix))
  },
  {
    name: 'block', description: 'Bloquer une commande (ou toutes) dans un salon ; relancer pour débloquer', category: 'permission', usage: '<commande|all|list> [#salon]',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const st = perms.state(ctx.guild.id);
      const cmd = cleanCmd(ctx.args[0]);
      if (!cmd) return ctx.fail(`Utilisation : \`${ctx.prefix}block <commande|all|list> [#salon]\``);
      const channel = ctx.args[1] ? resolveChannel(ctx.guild, ctx.args[1]) : ctx.channel;
      if (!channel) return ctx.fail('Salon introuvable.');
      if (cmd === 'list' || cmd === 'liste') {
        const lines = [];
        if (st.blocked.length) lines.push(`**Toutes les commandes :** ${st.blocked.map(id => `<#${id}>`).join(' ')}`);
        for (const [c, ids] of Object.entries(st.blockedCmds)) if (ids.length) lines.push(`**${ctx.prefix}${c} :** ${ids.map(id => `<#${id}>`).join(' ')}`);
        return ctx.note('Commandes bloquées', lines.length ? lines.join('\n') : '*Aucun blocage.*');
      }
      if (cmd === 'all' || cmd === 'toutes') {
        if (st.blocked.includes(channel.id)) {
          st.blocked = st.blocked.filter(id => id !== channel.id);
          perms.save();
          return ctx.ok('Commandes débloquées', `Les commandes du bot sont à nouveau autorisées dans <#${channel.id}>.`);
        }
        st.blocked.push(channel.id);
        perms.save();
        return ctx.ok('Commandes bloquées', `Toutes les commandes du bot sont maintenant bloquées dans <#${channel.id}>.`);
      }
      if (!perms.isKnownCommand(cmd)) return ctx.fail(`Commande inconnue : \`${cmd}\``);
      const list = st.blockedCmds[cmd] || [];
      if (list.includes(channel.id)) {
        st.blockedCmds[cmd] = list.filter(id => id !== channel.id);
        if (!st.blockedCmds[cmd].length) delete st.blockedCmds[cmd];
        perms.save();
        return ctx.ok('Commande débloquée', `La commande \`${ctx.prefix}${cmd}\` est à nouveau autorisée dans <#${channel.id}>.`);
      }
      st.blockedCmds[cmd] = [...list, channel.id];
      perms.save();
      return ctx.ok('Commande bloquée', `La commande \`${ctx.prefix}${cmd}\` est maintenant bloquée dans <#${channel.id}>.`);
    }
  },
  {
    name: 'public', description: 'Gérer les commandes publiques (global ou par salon)', category: 'permission', usage: '<on|off|allow|deny|reset|list> [#salon]',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const st = perms.state(ctx.guild.id);
      const action = String(ctx.args[0] || 'list').toLowerCase();
      const channel = ctx.args[1] ? resolveChannel(ctx.guild, ctx.args[1]) : ctx.channel;
      if (['on', 'off'].includes(action)) {
        st.public.enabled = action === 'on';
        perms.save();
        return ctx.ok('Commandes publiques', `Les commandes publiques sont maintenant **${action === 'on' ? 'activées' : 'désactivées'}** pour tout le serveur.`);
      }
      if (['allow', 'deny'].includes(action)) {
        if (!channel) return ctx.fail('Salon introuvable.');
        st.public.channels[channel.id] = action === 'allow';
        perms.save();
        return ctx.ok('Commandes publiques', `Les commandes publiques sont **${action === 'allow' ? 'autorisées' : 'refusées'}** dans <#${channel.id}>.`);
      }
      if (action === 'reset') {
        if (!channel) return ctx.fail('Salon introuvable.');
        delete st.public.channels[channel.id];
        perms.save();
        return ctx.ok('Commandes publiques', `<#${channel.id}> est resynchronisé avec l'état global des commandes publiques (**${st.public.enabled ? 'activées' : 'désactivées'}**).`);
      }
      if (action === 'list' || action === 'liste') {
        const lines = Object.entries(st.public.channels).map(([id, v]) => `- <#${id}> : ${v ? 'autorisées' : 'refusées'}`);
        return ctx.note('Commandes publiques', `**État global :** ${st.public.enabled ? 'activées' : 'désactivées'}\n${lines.length ? lines.join('\n') : '*Aucun salon configuré.*'}`);
      }
      return ctx.fail(`Utilisation : \`${ctx.prefix}public <on|off|allow|deny|reset|list> [#salon]\``);
    }
  },
  {
    name: 'setperm', description: 'Donner un niveau de permission à un rôle ou un membre', category: 'permission', usage: '<niveau 1-9> <@membre|@role|ID...>',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const level = perms.parseLevel(ctx.args[0]);
      if (!level || level < 1 || level > 9) return ctx.fail('Niveau invalide : utilise un nombre de 1 à 9 (ex : `3` ou `perm3`).');
      const targets = perms.parseTargets(ctx.guild, ctx.args.slice(1).join(' '));
      if (!targets.length) return ctx.fail('Mentionne au moins un rôle ou un membre (ou donne un ID).');
      const st = perms.state(ctx.guild.id);
      const list = st.grants[level] || [];
      for (const t of targets) if (!list.includes(t.id)) list.push(t.id);
      st.grants[level] = list;
      perms.save();
      return ctx.ok('Permission', `${targets.map(perms.mention).join(', ')} ${targets.length > 1 ? 'ont maintenant' : 'a maintenant'} accès à la **${levelName(level)}**.`);
    }
  },
  {
    name: 'delperm', description: 'Retirer un niveau de permission à un rôle, un membre ou tous', category: 'permission', usage: '<niveau 0-9> <@membre|@role|ID...|all>',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const level = perms.parseLevel(ctx.args[0]);
      if (level === null) return ctx.fail('Niveau invalide : utilise un nombre de 0 à 9.');
      const st = perms.state(ctx.guild.id);
      const raw = ctx.args.slice(1).join(' ').trim();
      if (raw.toLowerCase() === 'all' || raw.toLowerCase() === 'tous') {
        delete st.grants[level];
        perms.save();
        return ctx.ok('Permission', `Tous les accès à la **${levelName(level)}** ont été supprimés.`);
      }
      const targets = perms.parseTargets(ctx.guild, raw);
      if (!targets.length) return ctx.fail('Mentionne un rôle ou un membre (ou donne un ID, ou `all`).');
      const list = st.grants[level] || [];
      const removed = targets.filter(t => list.includes(t.id));
      if (!removed.length) return ctx.fail(`Cette cible n'a pas accès à la **${levelName(level)}**.`);
      st.grants[level] = list.filter(id => !removed.some(t => t.id === id));
      perms.save();
      return ctx.ok('Permission', `${removed.map(perms.mention).join(', ')} n'a plus accès à la **${levelName(level)}**.`);
    }
  },
  {
    name: 'change', description: 'Gérer les permissions des commandes (individuel ou transfert total)', category: 'permission', usage: '<commande|all> <niveau|@membre|@role> [niveau de destination]',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const st = perms.state(ctx.guild.id);
      const cmd = cleanCmd(ctx.args[0]);
      const arg = String(ctx.args[1] || '').trim();
      const rest = ctx.args.slice(2).join(' ').trim();
      if (!cmd || !arg) return ctx.fail(`Utilisation : \`${ctx.prefix}change <commande|all> <niveau|@membre|@role> [niveau de destination]\``);
      const away = other(ctx, ctx.args[0], { level: perms.parseLevel(/^perm$/i.test(arg) ? arg + rest : arg), ids: perms.parseTargets(ctx.guild, `${arg} ${rest}`).map(t => t.id) });
      if (away) return away;
      if (cmd === 'all' || cmd === 'toutes') {
        const from = perms.parseLevel(arg);
        const to = perms.parseLevel(rest);
        if (from === null || to === null) return ctx.fail(`Utilisation : \`${ctx.prefix}change all <niveau> <niveau de destination>\``);
        let n = 0;
        for (const [c, lvl] of Object.entries(st.levels)) {
          if (lvl === from) { st.levels[c] = to; n++; }
        }
        perms.save();
        return ctx.ok('Permission', `**${n}** commande(s) transférée(s) de la **${levelName(from)}** vers la **${levelName(to)}**.`);
      }
      if (!perms.isKnownCommand(cmd)) return ctx.fail(`Commande inconnue : \`${cmd}\``);
      const level = perms.parseLevel(arg);
      if (level !== null) {
        st.levels[cmd] = level;
        perms.save();
        return ctx.ok('Permission', `La commande \`${ctx.prefix}${cmd}\` est maintenant accessible à partir de la **${levelName(level)}**.`);
      }
      const targets = perms.parseTargets(ctx.guild, [arg, rest].filter(Boolean).join(' '));
      if (!targets.length) return ctx.fail('Donne un niveau (public, 1 à 9) ou mentionne un rôle / un membre.');
      const list = st.specific[cmd] || [];
      for (const t of targets) if (!list.includes(t.id)) list.push(t.id);
      st.specific[cmd] = list;
      perms.save();
      return ctx.ok('Permission', `${targets.map(perms.mention).join(', ')} peut maintenant utiliser \`${ctx.prefix}${cmd}\`.`);
    }
  },
  {
    name: 'setcmd', description: "Définir le niveau de permission d'une commande (ou de toutes)", category: 'permission', usage: '<commande|all> <niveau>',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const st = perms.state(ctx.guild.id);
      const cmd = cleanCmd(ctx.args[0]);
      const level = perms.parseLevel(ctx.args[1]);
      if (!cmd || level === null) return ctx.fail(`Utilisation : \`${ctx.prefix}setcmd <commande|all> <niveau>\` (niveau : public, 1 à 9 ou perm1 à perm9)`);
      const away = other(ctx, ctx.args[0], { level });
      if (away) return away;
      if (cmd === 'all' || cmd === 'toutes') {
        const targets = perms.commandNames().filter(c => !perms.EXEMPT.has(c));
        for (const c of targets) st.levels[c] = level;
        perms.save();
        return ctx.ok('Permission', `**${targets.length}** commande(s) réglée(s) sur la **${levelName(level)}**.`);
      }
      if (!perms.isKnownCommand(cmd)) return ctx.fail(`Commande inconnue : \`${cmd}\``);
      st.levels[cmd] = level;
      perms.save();
      return ctx.ok('Permission', `La commande \`${ctx.prefix}${cmd}\` est maintenant accessible à partir de la **${levelName(level)}**.`);
    }
  },
  {
    name: 'unchange', description: "Retirer l'accessibilité d'une commande (niveau ou accès spécifique)", category: 'permission', usage: '<commande|all> <niveau|@membre|@role>',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const st = perms.state(ctx.guild.id);
      const cmd = cleanCmd(ctx.args[0]);
      const arg = String(ctx.args[1] || '').trim();
      const rest = ctx.args.slice(2).join(' ').trim();
      if (!cmd || !arg) return ctx.fail(`Utilisation : \`${ctx.prefix}unchange <commande|all> <niveau|@membre|@role>\``);
      const level = perms.parseLevel(arg);
      const away = other(ctx, ctx.args[0], { level, ids: perms.parseTargets(ctx.guild, `${arg} ${rest}`).map(t => t.id), remove: true });
      if (away) return away;
      if (cmd === 'all' || cmd === 'toutes') {
        if (level !== null) {
          let n = 0;
          for (const [c, lvl] of Object.entries(st.levels)) if (lvl === level) { delete st.levels[c]; n++; }
          perms.save();
          return ctx.ok('Permission', `**${n}** commande(s) de la **${levelName(level)}** remises par défaut.`);
        }
        const targets = perms.parseTargets(ctx.guild, [arg, rest].filter(Boolean).join(' '));
        if (!targets.length) return ctx.fail('Donne un niveau ou mentionne un rôle / un membre.');
        for (const c of Object.keys(st.specific)) st.specific[c] = st.specific[c].filter(id => !targets.some(t => t.id === id));
        perms.save();
        return ctx.ok('Permission', `Les accès spécifiques de ${targets.map(perms.mention).join(', ')} ont été retirés.`);
      }
      if (!perms.isKnownCommand(cmd)) return ctx.fail(`Commande inconnue : \`${cmd}\``);
      if (level !== null) {
        if (st.levels[cmd] !== level) return ctx.fail(`\`${ctx.prefix}${cmd}\` n'est pas réglée sur la **${levelName(level)}**.`);
        delete st.levels[cmd];
        perms.save();
        return ctx.ok('Permission', `La commande \`${ctx.prefix}${cmd}\` est remise par défaut.`);
      }
      const targets = perms.parseTargets(ctx.guild, [arg, rest].filter(Boolean).join(' '));
      const list = st.specific[cmd] || [];
      const removed = targets.filter(t => list.includes(t.id));
      if (!removed.length) return ctx.fail("Cette cible n'a pas d'accès spécifique à cette commande.");
      st.specific[cmd] = list.filter(id => !removed.some(t => t.id === id));
      perms.save();
      return ctx.ok('Permission', `${removed.map(perms.mention).join(', ')} ne peut plus utiliser \`${ctx.prefix}${cmd}\` par accès spécifique.`);
    }
  },
  {
    name: 'permbots', description: 'Choisir quelle perm donne accès aux commandes de tes autres bots', category: 'permission',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const others = globalThis.__glowPermBots;
      if (!others) return ctx.fail('Indisponible pour le moment : le manager doit être redémarré.');
      return ctx.channel.send(perms.renderOthers(others.home(ctx.client, ctx.guild, ctx.author.id)));
    }
  },
  {
    name: 'resetperm', description: "Supprimer une permission (rôles, membres, commandes) ou les accès d'une cible", category: 'permission', usage: '<all|public|role|command|specific|niveau|@membre|@role>',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const st = perms.state(ctx.guild.id);
      const raw = ctx.args.join(' ').trim();
      if (!raw) return ctx.fail(`Utilisation : \`${ctx.prefix}resetperm <all|public|role|command|specific|niveau|@membre|@role>\``);
      const word = raw.toLowerCase();
      // Les règles posées sur les autres bots suivent.
      const also = (what, ids) => { const n = globalThis.__glowPermBots?.reset({ client: ctx.client, guild: ctx.guild, userId: ctx.author.id, what, ids }) || 0; return n ? `\nEt sur tes autres bots : **${n}** commande${n > 1 ? 's' : ''}.` : ''; };
      if (word === 'all' || word === 'tout') {
        st.grants = {}; st.levels = {}; st.specific = {}; st.public = { enabled: true, channels: {} };
        perms.save();
        return ctx.ok('Permission', `Toutes les permissions du serveur ont été réinitialisées.${also('all')}`);
      }
      if (word === 'public') {
        st.public = { enabled: true, channels: {} };
        perms.save();
        return ctx.ok('Permission', 'La configuration des commandes publiques a été réinitialisée.');
      }
      if (word === 'role' || word === 'roles') {
        for (const n of Object.keys(st.grants)) st.grants[n] = st.grants[n].filter(id => !ctx.guild.roles.cache.has(id));
        perms.save();
        return ctx.ok('Permission', 'Tous les rôles ont été retirés des niveaux de permission.');
      }
      if (word === 'command' || word === 'commande') {
        st.levels = {};
        perms.save();
        return ctx.ok('Permission', `Tous les niveaux de commandes ont été réinitialisés.${also('command')}`);
      }
      if (word === 'specific' || word === 'specifique' || word === 'spécifique') {
        st.specific = {};
        perms.save();
        return ctx.ok('Permission', `Tous les accès spécifiques aux commandes ont été supprimés.${also('specific')}`);
      }
      const level = perms.parseLevel(raw);
      if (level !== null && level >= 1) {
        delete st.grants[level];
        perms.save();
        return ctx.ok('Permission', `La **${levelName(level)}** a été réinitialisée.`);
      }
      const targets = perms.parseTargets(ctx.guild, raw);
      if (!targets.length) return ctx.fail('Cible invalide : all, public, role, command, specific, niveau, @membre ou @role.');
      for (const n of Object.keys(st.grants)) st.grants[n] = st.grants[n].filter(id => !targets.some(t => t.id === id));
      for (const c of Object.keys(st.specific)) st.specific[c] = st.specific[c].filter(id => !targets.some(t => t.id === id));
      perms.save();
      return ctx.ok('Permission', `Tous les accès de ${targets.map(perms.mention).join(', ')} ont été supprimés.${also('ids', targets.map(t => t.id))}`);
    }
  },
  {
    name: 'noperm', description: "Configurer le message (ou le délai) quand un membre n'a pas la permission", category: 'permission', usage: '<set|off|default> [message|délai en secondes]',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const st = perms.state(ctx.guild.id);
      const action = String(ctx.args[0] || '').toLowerCase();
      const value = ctx.args.slice(1).join(' ').trim();
      if (!['set', 'off', 'default'].includes(action)) return ctx.fail(`Utilisation : \`${ctx.prefix}noperm <set|off|default> [message|délai]\``);
      if (action === 'off') {
        st.noperm.mode = 'off';
        perms.save();
        return ctx.ok('Permission', "Le bot ne répond plus quand un membre n'a pas la permission.");
      }
      if (action === 'default') {
        st.noperm = { mode: 'default', message: '', delay: 0 };
        perms.save();
        return ctx.ok('Permission', 'Le message par défaut est rétabli.');
      }
      if (!value) return ctx.fail(`Utilisation : \`${ctx.prefix}noperm set <message>\` ou \`${ctx.prefix}noperm set 5s\` pour supprimer la réponse après un délai.`);
      const delay = value.match(/^(\d{1,3})\s*s?$/);
      if (delay) {
        st.noperm.delay = Math.min(Number(delay[1]), 120);
        perms.save();
        return ctx.ok('Permission', `Le message sera supprimé après **${st.noperm.delay}** secondes.`);
      }
      st.noperm.mode = 'set';
      st.noperm.message = value.slice(0, 300);
      perms.save();
      return ctx.ok('Permission', `Message défini : ${st.noperm.message}`);
    }
  },
  {
    name: 'configperm', description: 'Sauvegarder, charger, supprimer ou lister les configurations de permissions', category: 'permission', usage: '<create|delete|load|list|view> [nom]',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const action = String(ctx.args[0] || 'list').toLowerCase();
      const name = ctx.args.slice(1).join(' ').trim().toLowerCase().slice(0, 32);
      const all = perms.configs(ctx.guild.id);
      if (action === 'list' || action === 'liste') {
        const names = Object.keys(all);
        return ctx.note('Sauvegardes de permissions', names.length ? names.map(n => `- \`${n}\``).join('\n') : '*Aucune sauvegarde.*');
      }
      if (!['create', 'delete', 'load', 'view'].includes(action)) return ctx.fail(`Utilisation : \`${ctx.prefix}configperm <create|delete|load|list|view> [nom]\``);
      if (!name) return ctx.fail(`Utilisation : \`${ctx.prefix}configperm ${action} <nom>\``);
      if (action === 'create') {
        if (!all[name] && Object.keys(all).length >= 10) return ctx.fail('Limite de 10 sauvegardes atteinte : supprime-en une avant.');
        all[name] = perms.snapshot(ctx.guild.id);
        store.save();
        return ctx.ok('Permission', `Configuration **${name}** sauvegardée.`);
      }
      if (!all[name]) return ctx.fail(`Aucune sauvegarde nommée \`${name}\`.`);
      if (action === 'delete') {
        delete all[name];
        store.save();
        return ctx.ok('Permission', `Configuration **${name}** supprimée.`);
      }
      if (action === 'load') {
        perms.applySnapshot(ctx.guild.id, all[name]);
        return ctx.ok('Permission', `Configuration **${name}** chargée.`);
      }
      const snap = all[name];
      const levels = Object.entries(snap.grants || {}).map(([n, ids]) => `Perm${n} : ${ids.length} accès`).join('\n') || 'Aucun niveau attribué';
      return ctx.note(`Configuration ${name}`, `${levels}\n**Commandes avec niveau :** ${Object.keys(snap.levels || {}).length}\n**Commandes avec accès spécifiques :** ${Object.keys(snap.specific || {}).length}\n**Commandes publiques :** ${snap.public?.enabled === false ? 'désactivées' : 'activées'}`);
    }
  }
];
