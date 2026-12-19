const { ChannelType, PermissionFlagsBits: P } = require('discord.js');
const {
  COLORS, store, botconfig, resolveRole, resolveChannel, UserError
} = require('../core');
const logs = require('../logs');
const automod = require('../automod');
const joinsettings = require('../joinsettings');
const leave = require('../leave');
const soutien = require('../soutien');
const honeypot = require('../honeypot');
const container = require('../container');
const ghostping = require('../ghostping');

const canManage = ctx => ctx.can([P.ManageGuild]);
const canAdmin = ctx => ctx.can([P.Administrator]);
const deny = ctx => ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");

function toggleAutomod(key, label) {
  return {
    name: key, description: `Activer ou désactiver l'option ${label} de l'automod`, category: 'config', usage: '[on|off]',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const s = automod.settings(ctx.guild.id);
      const arg = (ctx.args[0] || '').toLowerCase();
      if (!arg) return ctx.note(`Automod : ${label}`, `**Statut :** ${s[key] ? '✅ activé' : '❌ désactivé'}\n\n\`${ctx.prefix}${key} on\` ou \`${ctx.prefix}${key} off\``);
      if (!['on', 'off', 'oui', 'non', 'true', 'false', 'activer', 'desactiver'].includes(arg)) return ctx.fail(`Utilisation : \`${ctx.prefix}${key} on|off\``);
      s[key] = ['on', 'oui', 'true', 'activer'].includes(arg);
      store.set(ctx.guild.id, automod.KEY, s);
      return ctx.ok(`Automod : ${label}`, `**Statut :** ${s[key] ? '✅ activé' : '❌ désactivé'}`);
    }
  };
}

function roleListCommand({ name, description, key, label, max = 10, perm = P.ManageRoles }) {
  return {
    name, description, category: 'config', usage: '[ajouter|retirer|vider]',
    execute: ctx => {
      if (!ctx.can([perm])) return deny(ctx);
      const cfg = store.peek(ctx.guild.id, key) || { roles: [] };
      const roles = Array.isArray(cfg.roles) ? cfg.roles.slice() : [];
      return ctx.note(label, roles.length ? roles.map(id => `- <@&${id}>`).join('\n') : `*Aucun rôle configuré.*\n\n\`${ctx.prefix}${name}add @role\` · \`${ctx.prefix}${name}remove @role\` · \`${ctx.prefix}${name}clear\``);
    }
  };
}

module.exports = [
  {
    name: 'config', description: 'Afficher un résumé de la configuration du serveur', category: 'config',
    execute: ctx => {
      const gid = ctx.guild.id;
      const l = logs.getConfig(gid);
      const modRoles = store.peek(gid, 'modroles')?.roles || [];
      const muteRole = store.peek(gid, 'muterole')?.roleId;
      const autoRoles = store.peek(gid, 'autorole')?.roles || [];
      const join = store.peek(gid, 'join');
      const sou = store.peek(gid, 'soutien');
      const hp = store.peek(gid, 'honeypot');
      const gp = ghostping.channels(gid);
      const am = automod.settings(gid);
      const lv = store.peek(gid, 'leave');
      const onOff = v => (v ? '✅' : '❌');
      return ctx.note('Configuration du serveur', [
        `**Préfixe :** \`${ctx.prefix}\``,
        `**Logs :** ${l.channelId ? `<#${l.channelId}>` : 'aucun'} · messages ${onOff(l.events.messages)} · modération ${onOff(l.events.moderation)} · membres ${onOff(l.events.members)}`,
        `**Rôles modérateurs :** ${modRoles.length ? modRoles.map(id => `<@&${id}>`).join(', ') : 'aucun'}`,
        `**Rôle mute :** ${muteRole ? `<@&${muteRole}>` : 'aucun'}`,
        `**Autorole :** ${autoRoles.length ? autoRoles.map(id => `<@&${id}>`).join(', ') : 'aucun'}`,
        `**Bienvenue :** ${join?.enabled ? `✅ <#${join.channelId}>` : '❌'} · **Départ :** ${lv?.enabled ? `✅ <#${lv.channelId}>` : '❌'}`,
        `**Soutien :** statut ${onOff(sou?.statusEnabled)} · tag ${onOff(sou?.tagEnabled)}`,
        `**Honeypot :** ${onOff(hp?.enabled)} · **Ghostping :** ${gp.length} salon(s)`,
        `**Automod :** antilien ${onOff(am.antilink)} · anti-invite ${onOff(am.antiinvite)} · antispam ${onOff(am.antispam)} · anticaps ${onOff(am.anticaps)} · antimentions ${onOff(am.antimention)} · mots ${am.badwords.length}`,
        `**Commandes :** \`${ctx.prefix}help\` · \`${ctx.prefix}panel\` pour le panneau complet`
      ].join('\n'));
    }
  },
  {
    name: 'panel', description: 'Ouvrir le panneau de gestion du serveur', category: 'config', usage: '',
    execute: ctx => {
      if (!canAdmin(ctx)) return deny(ctx);
      const panel = require('../panel');
      return ctx.channel.send(panel.renderHome(ctx.guild, ctx.author.id)).catch(e => { throw e; });
    }
  },
  {
    name: 'logs', description: 'Afficher la configuration des logs', category: 'config',
    execute: ctx => {
      const l = logs.getConfig(ctx.guild.id);
      return ctx.note('Logs', `**Salon :** ${l.channelId ? `<#${l.channelId}>` : 'aucun'}\n**Messages :** ${l.events.messages ? '✅' : '❌'} · **Modération :** ${l.events.moderation ? '✅' : '❌'} · **Membres :** ${l.events.members ? '✅' : '❌'}\n\n\`${ctx.prefix}setlogs #salon\` · \`${ctx.prefix}setlogs off\` · \`${ctx.prefix}logevents <messages|moderation|members> <on|off>\``);
    }
  },
  {
    name: 'setlogs', description: 'Définir ou désactiver le salon des logs', category: 'config', usage: '<#salon|off>',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const arg = ctx.args[0];
      if (!arg) return ctx.note('Salon des logs', `Salon actuel : ${logs.getConfig(ctx.guild.id).channelId ? `<#${logs.getConfig(ctx.guild.id).channelId}>` : 'aucun'}.\nUtilisation : \`${ctx.prefix}setlogs #salon\` ou \`${ctx.prefix}setlogs off\`.`);
      if (['off', 'desactiver', 'non'].includes(arg.toLowerCase())) {
        logs.setConfig(ctx.guild.id, { channelId: null });
        return ctx.ok('Logs désactivés', "Le bot n'enverra plus de logs.");
      }
      const ch = resolveChannel(ctx.guild, arg, [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
      if (!ch) return ctx.fail('Salon textuel introuvable. Exemple : `+setlogs #logs`');
      logs.setConfig(ctx.guild.id, { channelId: ch.id });
      return ctx.ok('Salon des logs défini', `Les logs seront envoyés dans <#${ch.id}>.`);
    }
  },
  {
    name: 'logevents', description: 'Activer ou désactiver une catégorie de logs', category: 'config', usage: '[messages|moderation|members] [on|off]',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const l = logs.getConfig(ctx.guild.id);
      const event = (ctx.args[0] || '').toLowerCase();
      const state = (ctx.args[1] || '').toLowerCase();
      if (!event || !logs.EVENT_DEFAULTS[event]) return ctx.note('Événements de logs', `**messages :** ${l.events.messages ? '✅' : '❌'}\n**moderation :** ${l.events.moderation ? '✅' : '❌'}\n**members :** ${l.events.members ? '✅' : '❌'}\n\nUtilisation : \`${ctx.prefix}logevents <messages|moderation|members> <on|off>\``);
      if (!['on', 'off', 'oui', 'non'].includes(state)) return ctx.fail(`Utilisation : \`${ctx.prefix}logevents ${event} on|off\``);
      const next = logs.setConfig(ctx.guild.id, { events: { [event]: ['on', 'oui'].includes(state) } });
      return ctx.ok('Événements de logs', `**${event} :** ${next.events[event] ? '✅ activé' : '❌ désactivé'}`);
    }
  },
  {
    ...roleListCommand({ name: 'autorole', description: 'Lister les rôles donnés automatiquement aux nouveaux membres', key: 'autorole', label: 'Autorole' })
  },
  {
    name: 'autoroleadd', description: 'Ajouter un rôle automatique pour les nouveaux membres', category: 'config', usage: '<@role>',
    execute: ctx => {
      if (!ctx.can([P.ManageRoles])) return deny(ctx);
      const role = resolveRole(ctx.guild, ctx.args[0]);
      if (!role || role.id === ctx.guild.id) return ctx.fail('Rôle invalide.');
      if (role.managed) return ctx.fail('Ce rôle est géré par une intégration et ne peut pas être attribué.');
      if (!role.editable) return ctx.fail('Ce rôle est au-dessus de mon rôle le plus haut.');
      const roles = (store.peek(ctx.guild.id, 'autorole')?.roles || []).slice();
      if (roles.includes(role.id)) return ctx.fail('Ce rôle est déjà dans la liste.');
      if (roles.length >= 10) return ctx.fail('Limite de 10 rôles automatiques atteinte.');
      roles.push(role.id);
      store.set(ctx.guild.id, 'autorole', { roles });
      return ctx.ok('Rôle automatique ajouté', `<@&${role.id}> sera donné aux nouveaux membres.`);
    }
  },
  {
    name: 'autoroleremove', description: 'Retirer un rôle automatique', category: 'config', usage: '<@role>',
    execute: ctx => {
      if (!ctx.can([P.ManageRoles])) return deny(ctx);
      const role = resolveRole(ctx.guild, ctx.args[0]);
      if (!role) return ctx.fail('Rôle invalide.');
      const roles = (store.peek(ctx.guild.id, 'autorole')?.roles || []).slice();
      if (!roles.includes(role.id)) return ctx.fail("Ce rôle n'est pas dans la liste.");
      store.set(ctx.guild.id, 'autorole', { roles: roles.filter(id => id !== role.id) });
      return ctx.ok('Rôle automatique retiré', `<@&${role.id}> ne sera plus donné aux nouveaux membres.`);
    }
  },
  {
    name: 'autoroleclear', description: 'Supprimer tous les rôles automatiques', category: 'config',
    execute: ctx => {
      if (!ctx.can([P.ManageRoles])) return deny(ctx);
      store.set(ctx.guild.id, 'autorole', { roles: [] });
      return ctx.ok('Autorole vidé', 'Les nouveaux membres ne recevront plus de rôle automatique.');
    }
  },
  {
    ...roleListCommand({ name: 'modrole', description: 'Lister les rôles autorisés à modérer', key: 'modroles', label: 'Rôles modérateurs' })
  },
  {
    name: 'modroleadd', description: 'Ajouter un rôle modérateur', category: 'config', usage: '<@role>',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const role = resolveRole(ctx.guild, ctx.args[0]);
      if (!role || role.id === ctx.guild.id) return ctx.fail('Rôle invalide.');
      const roles = (store.peek(ctx.guild.id, 'modroles')?.roles || []).slice();
      if (roles.includes(role.id)) return ctx.fail('Ce rôle est déjà dans la liste.');
      if (roles.length >= 10) return ctx.fail('Limite de 10 rôles modérateurs atteinte.');
      roles.push(role.id);
      store.set(ctx.guild.id, 'modroles', { roles });
      return ctx.ok('Rôle modérateur ajouté', `<@&${role.id}> peut maintenant utiliser les commandes de modération.`);
    }
  },
  {
    name: 'modroleremove', description: 'Retirer un rôle modérateur', category: 'config', usage: '<@role>',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const role = resolveRole(ctx.guild, ctx.args[0]);
      if (!role) return ctx.fail('Rôle invalide.');
      const roles = (store.peek(ctx.guild.id, 'modroles')?.roles || []).slice();
      if (!roles.includes(role.id)) return ctx.fail("Ce rôle n'est pas dans la liste.");
      store.set(ctx.guild.id, 'modroles', { roles: roles.filter(id => id !== role.id) });
      return ctx.ok('Rôle modérateur retiré', `<@&${role.id}> ne peut plus modérer via le bot.`);
    }
  },
  {
    name: 'modroleclear', description: 'Supprimer tous les rôles modérateurs', category: 'config',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      store.set(ctx.guild.id, 'modroles', { roles: [] });
      return ctx.ok('Rôles modérateurs vidés', 'Seuls les membres avec les permissions Discord pourront modérer.');
    }
  },
  {
    name: 'muterole', description: 'Afficher le rôle de mute configuré', category: 'config',
    execute: ctx => {
      const cur = store.peek(ctx.guild.id, 'muterole')?.roleId;
      return ctx.note('Rôle de mute', cur ? `Le rôle actuel est <@&${cur}>.\n\n\`${ctx.prefix}setmuterole @role\` · \`${ctx.prefix}setmuterole off\`` : `Aucun rôle de mute configuré : les mutes utilisent l'exclusion temporaire Discord.\n\n\`${ctx.prefix}setmuterole @role\``);
    }
  },
  {
    name: 'setmuterole', description: 'Définir ou retirer le rôle ajouté lors d\'un mute', category: 'config', usage: '<@role|off>',
    execute: ctx => {
      if (!ctx.can([P.ManageRoles])) return deny(ctx);
      const arg = ctx.args[0];
      if (!arg) return ctx.fail(`Utilisation : \`${ctx.prefix}setmuterole @role\` ou \`${ctx.prefix}setmuterole off\``);
      if (['off', 'aucun', 'retirer', 'none'].includes(arg.toLowerCase())) {
        store.set(ctx.guild.id, 'muterole', { roleId: null });
        return ctx.ok('Rôle de mute retiré', "Les mutes utiliseront uniquement l'exclusion temporaire Discord.");
      }
      const role = resolveRole(ctx.guild, arg);
      if (!role || role.id === ctx.guild.id || role.managed) return ctx.fail('Rôle invalide.');
      if (!role.editable) return ctx.fail('Ce rôle est au-dessus de mon rôle le plus haut.');
      store.set(ctx.guild.id, 'muterole', { roleId: role.id });
      return ctx.ok('Rôle de mute défini', `<@&${role.id}> sera ajouté lors des mutes et retiré lors des unmutes.`);
    }
  },
  {
    name: 'setleave', description: 'Configurer le salon et le message de départ', category: 'config', usage: '<#salon|off|on> [message]',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const cur = { ...leave.DEFAULTS, ...(store.peek(ctx.guild.id, 'leave') || {}) };
      const arg = ctx.args[0];
      if (!arg) return ctx.note('Message de départ', `**Statut :** ${cur.enabled ? '✅ activé' : '❌ désactivé'}\n**Salon :** ${cur.channelId ? `<#${cur.channelId}>` : 'aucun'}\n**Message :** ${cur.message}\n\n\`${ctx.prefix}setleave #salon [message]\` · \`${ctx.prefix}setleave off\` · \`${ctx.prefix}setleave on\``);
      if (['off', 'desactiver'].includes(arg.toLowerCase())) {
        cur.enabled = false;
        store.set(ctx.guild.id, 'leave', cur);
        return ctx.ok('Message de départ désactivé', 'Les départs ne seront plus annoncés.');
      }
      if (['on', 'activer'].includes(arg.toLowerCase())) {
        if (!cur.channelId) return ctx.fail(`Choisis d'abord un salon : \`${ctx.prefix}setleave #salon\`.`);
        cur.enabled = true;
        store.set(ctx.guild.id, 'leave', cur);
        return ctx.ok('Message de départ activé', `Les départs seront annoncés dans <#${cur.channelId}>.`);
      }
      const ch = resolveChannel(ctx.guild, arg, [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
      if (!ch) return ctx.fail('Salon textuel introuvable.');
      cur.channelId = ch.id;
      cur.enabled = true;
      const text = ctx.args.slice(1).join(' ');
      if (text) cur.message = text.slice(0, 1000);
      store.set(ctx.guild.id, 'leave', cur);
      return ctx.ok('Message de départ enregistré', `**Statut :** ✅ activé\n**Salon :** <#${ch.id}>\n**Message :** ${cur.message}`);
    }
  },
  {
    name: 'leave', description: 'Afficher la configuration du message de départ', category: 'config',
    execute: ctx => {
      const cur = { ...leave.DEFAULTS, ...(store.peek(ctx.guild.id, 'leave') || {}) };
      return ctx.note('Message de départ', `**Statut :** ${cur.enabled ? '✅ activé' : '❌ désactivé'}\n**Salon :** ${cur.channelId ? `<#${cur.channelId}>` : 'aucun'}\n**Message :** ${cur.message}\n\n\`${ctx.prefix}setleave #salon [message]\``);
    }
  },
  toggleAutomod('antilink', 'antilien'),
  toggleAutomod('antiinvite', 'anti-invitation Discord'),
  toggleAutomod('antispam', 'antispam'),
  toggleAutomod('anticaps', 'anticaps'),
  toggleAutomod('antimention', 'antimentions'),
  {
    name: 'automodseuils', description: 'Afficher ou modifier les seuils de l\'automod', category: 'config', usage: '[clé valeur]',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const s = automod.settings(ctx.guild.id);
      const th = s.thresholds;
      const keys = {
        spamcount: ['spamCount', 2, 20, 1], spamwindow: ['spamWindowMs', 1, 60, 1000], capsmin: ['capsMin', 4, 100, 1],
        capspercent: ['capsPercent', 30, 100, 1], mentionusers: ['mentionUsers', 1, 20, 1], mentionroles: ['mentionRoles', 1, 20, 1]
      };
      if (ctx.args.length < 2) {
        return ctx.note('Seuils automod', [
          `**spamcount :** ${th.spamCount} messages`,
          `**spamwindow :** ${Math.round(th.spamWindowMs / 1000)} secondes`,
          `**capsmin :** ${th.capsMin} lettres`,
          `**capspercent :** ${th.capsPercent}%`,
          `**mentionusers :** ${th.mentionUsers} mentions`,
          `**mentionroles :** ${th.mentionRoles} mentions de rôles`,
          `\n\`${ctx.prefix}automodseuils <clé> <valeur>\` — clés : ${Object.keys(keys).join(', ')}`
        ].join('\n'));
      }
      const def = keys[(ctx.args[0] || '').toLowerCase()];
      if (!def) return ctx.fail(`Clé inconnue. Clés : ${Object.keys(keys).join(', ')}`);
      const raw = Number(ctx.args[1]);
      const [key, min, max, mult] = def;
      if (!Number.isFinite(raw) || raw < min || raw > max) return ctx.fail(`Valeur invalide (entre ${min} et ${max}).`);
      th[key] = Math.round(raw * mult);
      s.thresholds = th;
      store.set(ctx.guild.id, automod.KEY, s);
      return ctx.ok('Seuil mis à jour', `**${key} :** ${raw}${key === 'spamWindowMs' ? 's' : ''}`);
    }
  },
  {
    name: 'automodexempt', description: 'Gérer les rôles et salons exemptés de l\'automod', category: 'config', usage: '[role|salon <cible> | clear]',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const s = automod.settings(ctx.guild.id);
      const action = (ctx.args[0] || '').toLowerCase();
      if (!action) {
        return ctx.note('Exemptions automod', `**Rôles exemptés :** ${s.exemptRoles.length ? s.exemptRoles.map(id => `<@&${id}>`).join(', ') : 'aucun'}\n**Salons exemptés :** ${s.exemptChannels.length ? s.exemptChannels.map(id => `<#${id}>`).join(', ') : 'aucun'}\n\n\`${ctx.prefix}automodexempt role @role\` (ajoute/retire)\n\`${ctx.prefix}automodexempt salon #salon\` (ajoute/retire)\n\`${ctx.prefix}automodexempt clear\``);
      }
      if (action === 'clear' || action === 'vider') {
        s.exemptRoles = [];
        s.exemptChannels = [];
        store.set(ctx.guild.id, automod.KEY, s);
        return ctx.ok('Exemptions vidées', "Tous les rôles et salons exemptés ont été retirés.");
      }
      if (action === 'role' || action === 'roles') {
        const role = resolveRole(ctx.guild, ctx.args[1]);
        if (!role) return ctx.fail('Rôle introuvable.');
        if (s.exemptRoles.includes(role.id)) s.exemptRoles = s.exemptRoles.filter(id => id !== role.id);
        else s.exemptRoles.push(role.id);
        store.set(ctx.guild.id, automod.KEY, s);
        return ctx.ok('Exemptions automod', `<@&${role.id}> ${s.exemptRoles.includes(role.id) ? 'est maintenant exempté' : "n'est plus exempté"}.`);
      }
      if (action === 'salon' || action === 'channel' || action === 'channels') {
        const ch = resolveChannel(ctx.guild, ctx.args[1]);
        if (!ch) return ctx.fail('Salon introuvable.');
        if (s.exemptChannels.includes(ch.id)) s.exemptChannels = s.exemptChannels.filter(id => id !== ch.id);
        else s.exemptChannels.push(ch.id);
        store.set(ctx.guild.id, automod.KEY, s);
        return ctx.ok('Exemptions automod', `<#${ch.id}> ${s.exemptChannels.includes(ch.id) ? 'est maintenant exempté' : "n'est plus exempté"}.`);
      }
      return ctx.fail('Utilisation : `+automodexempt [role|salon <cible>|clear]`');
    }
  },
  {
    name: 'badwords', description: 'Lister les mots interdits par l\'automod', category: 'config',
    execute: ctx => {
      const words = automod.settings(ctx.guild.id).badwords;
      return ctx.note(`Mots interdits (${words.length})`, words.length ? words.map(w => `- \`${w}\``).join('\n').slice(0, 3800) : `*Aucun mot interdit configuré.*\n\n\`${ctx.prefix}badwordadd <mot>\` · \`${ctx.prefix}badwordremove <mot>\` · \`${ctx.prefix}badwordclear\``);
    }
  },
  {
    name: 'badwordadd', description: 'Ajouter un mot interdit à l\'automod', category: 'config', usage: '<mot>',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const word = ctx.args.join(' ').trim().toLowerCase().slice(0, 50);
      if (!word) return ctx.fail(`Utilisation : \`${ctx.prefix}badwordadd <mot>\``);
      const s = automod.settings(ctx.guild.id);
      if (s.badwords.includes(word)) return ctx.fail('Ce mot est déjà dans la liste.');
      if (s.badwords.length >= 200) return ctx.fail('Limite de 200 mots interdits atteinte.');
      s.badwords.push(word);
      store.set(ctx.guild.id, automod.KEY, s);
      return ctx.ok('Mot interdit ajouté', `\`${word}\` sera supprimé automatiquement par l'automod.`);
    }
  },
  {
    name: 'badwordremove', description: 'Retirer un mot interdit de l\'automod', category: 'config', usage: '<mot>',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const word = ctx.args.join(' ').trim().toLowerCase();
      const s = automod.settings(ctx.guild.id);
      if (!s.badwords.includes(word)) return ctx.fail("Ce mot n'est pas dans la liste.");
      s.badwords = s.badwords.filter(w => w !== word);
      store.set(ctx.guild.id, automod.KEY, s);
      return ctx.ok('Mot interdit retiré', `\`${word}\` n'est plus filtré.`);
    }
  },
  {
    name: 'badwordclear', description: 'Vider la liste des mots interdits', category: 'config',
    execute: ctx => {
      if (!canManage(ctx)) return deny(ctx);
      const s = automod.settings(ctx.guild.id);
      const count = s.badwords.length;
      s.badwords = [];
      store.set(ctx.guild.id, automod.KEY, s);
      return ctx.ok('Mots interdits', `${count} mot(s) retiré(s).`);
    }
  },
  {
    name: 'joinsettings', description: 'Ouvrir le panneau des messages de bienvenue', category: 'config',
    execute: async ctx => {
      if (!canAdmin(ctx)) return deny(ctx);
      await joinsettings.open(ctx.message);
    }
  },
  {
    name: 'soutien', description: 'Ouvrir le panneau des rôles soutien (statut et tag)', category: 'config',
    execute: async ctx => {
      if (!canAdmin(ctx)) return deny(ctx);
      await soutien.open(ctx.message);
    }
  },
  {
    name: 'honeypot', description: 'Ouvrir le panneau de configuration du honeypot', category: 'config',
    execute: async ctx => {
      if (!canAdmin(ctx)) return deny(ctx);
      await honeypot.open(ctx.message);
    }
  },
  {
    name: 'container', description: 'Ouvrir le constructeur de containers Components V2', category: 'config',
    execute: async ctx => {
      if (!canAdmin(ctx)) return deny(ctx);
      return container.openBuilderMessage(ctx.message);
    }
  },
  {
    name: 'ghostping', description: 'Lister les salons ghostping configurés', category: 'config',
    execute: ctx => {
      if (!canAdmin(ctx)) return deny(ctx);
      return ctx.channel.send(ghostping.renderList(ctx.guild));
    }
  },
  {
    name: 'ghostpingadd', description: 'Ajouter un salon ghostping', category: 'config', usage: '<#salon>',
    execute: ctx => {
      if (!canAdmin(ctx)) return deny(ctx);
      const ch = resolveChannel(ctx.guild, ctx.args[0], [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
      if (!ch) return ctx.fail(`Utilisation : \`${ctx.prefix}ghostpingadd #salon\``);
      const list = ghostping.channels(ctx.guild.id);
      if (list.includes(ch.id)) return ctx.fail('Ce salon est déjà dans la liste ghostping.');
      ghostping.setChannels(ctx.guild.id, [...list, ch.id]);
      return ctx.ok('Salon ghostping ajouté', `<#${ch.id}> recevra une mention temporaire à chaque nouveau membre.`);
    }
  },
  {
    name: 'ghostpingremove', description: 'Retirer un salon ghostping', category: 'config', usage: '<#salon>',
    execute: ctx => {
      if (!canAdmin(ctx)) return deny(ctx);
      const ch = resolveChannel(ctx.guild, ctx.args[0], [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
      if (!ch) return ctx.fail(`Utilisation : \`${ctx.prefix}ghostpingremove #salon\``);
      const list = ghostping.channels(ctx.guild.id);
      if (!list.includes(ch.id)) return ctx.fail("Ce salon n'est pas dans la liste ghostping.");
      ghostping.setChannels(ctx.guild.id, list.filter(id => id !== ch.id));
      return ctx.ok('Salon ghostping retiré', `<#${ch.id}> ne recevra plus de mention temporaire.`);
    }
  },
  {
    name: 'ghostpingclear', description: 'Retirer tous les salons ghostping', category: 'config',
    execute: ctx => {
      if (!canAdmin(ctx)) return deny(ctx);
      ghostping.setChannels(ctx.guild.id, []);
      return ctx.ok('Ghostping vidé', 'Tous les salons ghostping ont été retirés.');
    }
  },
  {
    name: 'variables', description: 'Afficher les variables des messages de bienvenue et de départ', category: 'config',
    execute: ctx => ctx.channel.send(joinsettings.renderVariables(ctx.guild.id))
  },
  {
    name: 'testwelcome', description: 'Envoyer un aperçu du message de bienvenue configuré', category: 'config',
    execute: async ctx => {
      if (!canAdmin(ctx)) return deny(ctx);
      const preview = joinsettings.preview(ctx.member);
      if (!preview) return ctx.fail("Aucun message de bienvenue n'est configuré. Utilise `+joinsettings`.");
      try {
        await ctx.channel.send(preview);
        return ctx.ok('Aperçu envoyé', 'Le message de bienvenue a été envoyé dans ce salon.');
      } catch (e) {
        return ctx.fail(`Impossible d'envoyer l'aperçu : ${e.message}`);
      }
    }
  }
];
