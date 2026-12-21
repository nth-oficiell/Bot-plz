const { PermissionFlagsBits: P } = require('discord.js');
const { store, resolveUser, UserError } = require('../core');
const antiraid = require('../antiraid');

const deny = ctx => ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");
const allowed = ctx => ctx.can([P.Administrator]);
const ON = ['on', 'oui', 'true', 'activer', 'active', '1'];
const OFF = ['off', 'non', 'false', 'desactiver', 'désactiver', 'desactive', 'désactivé', '0'];
const parseOnOff = raw => {
  const v = String(raw || '').toLowerCase();
  if (ON.includes(v)) return true;
  if (OFF.includes(v)) return false;
  return null;
};
const word = v => (v ? 'activé' : 'désactivé');

function toggleCommand(name, label, keys) {
  return {
    name, description: `Activer ou désactiver ${label}`, category: 'protection', usage: '<on|off>',
    execute: ctx => {
      if (!allowed(ctx)) return deny(ctx);
      const value = parseOnOff(ctx.args[0]);
      if (value === null) return ctx.fail(`Utilisation : \`${ctx.prefix}${name} <on|off>\``);
      antiraid.setFlags(ctx.guild.id, keys, value);
      return ctx.ok('Protection', `**${label[0].toUpperCase()}${label.slice(1)}** est maintenant **${word(value)}**.`);
    }
  };
}

function groupCommand(name, label, prefixKey) {
  const keys = { create: `${prefixKey}create`, delete: `${prefixKey}delete`, update: `${prefixKey}update` };
  return {
    name, description: `Configurer l'${label} (on, off, create, delete, update)`, category: 'protection', usage: '<on|off|create|delete|update> [on|off]',
    execute: ctx => {
      if (!allowed(ctx)) return deny(ctx);
      const sub = String(ctx.args[0] || '').toLowerCase();
      if (sub === 'on' || sub === 'off') {
        antiraid.setFlags(ctx.guild.id, Object.values(keys), sub === 'on');
        return ctx.ok('Protection', `**L'${label}** est maintenant **${word(sub === 'on')}**.`);
      }
      if (!keys[sub]) return ctx.fail(`Utilisation : \`${ctx.prefix}${name} <on|off|create|delete|update> [on|off]\``);
      const value = parseOnOff(ctx.args[1]);
      if (value === null) return ctx.fail(`Utilisation : \`${ctx.prefix}${name} ${sub} <on|off>\``);
      antiraid.setFlag(ctx.guild.id, keys[sub], value);
      return ctx.ok('Protection', `**L'${label} ${sub}** est maintenant **${word(value)}**.`);
    }
  };
}

module.exports = [
  toggleCommand('antiadmin', "l'anti admin", ['antiadmin']),
  toggleCommand('antiban', "l'anti ban", ['antiban']),
  toggleCommand('antibot', "l'anti bot", ['antibot']),
  toggleCommand('antidown', "l'anti down", ['antidown']),
  toggleCommand('antieveryone', "l'anti everyone", ['antieveryone']),
  toggleCommand('antiupdate', "l'anti update du serveur", ['antiupdate']),
  toggleCommand('antiwebhook', "l'anti webhook", ['antiwebhook']),
  groupCommand('antichannel', 'antichannel', 'antichannel'),
  groupCommand('antirole', 'antirole', 'antirole'),
  {
    name: 'antilink', description: "Configurer l'antilink (all, invite, off)", category: 'protection', usage: '<all|invite|off>',
    execute: ctx => {
      if (!allowed(ctx)) return deny(ctx);
      const raw = String(ctx.args[0] || '').toLowerCase();
      const mode = { all: 'all', tous: 'all', links: 'all', lien: 'all', invite: 'invite', invitations: 'invite', off: 'off', non: 'off', desactiver: 'off', désactiver: 'off', desactive: 'off' }[raw];
      if (!mode) return ctx.fail(`Utilisation : \`${ctx.prefix}antilink <all|invite|off>\``);
      antiraid.setAntilink(ctx.guild.id, mode);
      const text = {
        all: "**L'Antilink** détecte maintenant **tous les liens**.",
        invite: "**L'Antilink** détecte maintenant **les invitations de serveurs**.",
        off: "**L'Antilink** est maintenant **désactivé**."
      }[mode];
      return ctx.ok('Antilink', text);
    }
  },
  {
    name: 'secur', description: 'Afficher le panneau des sécurités ou tout activer / désactiver', category: 'protection', usage: '[on|off]',
    execute: ctx => {
      if (!allowed(ctx)) return deny(ctx);
      const raw = ctx.args[0];
      if (raw !== undefined) {
        const value = parseOnOff(raw);
        if (value === null) return ctx.fail(`Utilisation : \`${ctx.prefix}secur [on|off]\``);
        antiraid.setAll(ctx.guild.id, value);
      }
      return ctx.channel.send(antiraid.renderSecur(ctx.guild, ctx.author.id, ctx.prefix));
    }
  },
  {
    name: 'punition', description: "Configurer la punition de l'antiraid (derank, kick, ban)", category: 'protection', usage: '[derank|kick|ban]',
    execute: ctx => {
      if (!allowed(ctx)) return deny(ctx);
      const type = String(ctx.args[0] || '').toLowerCase();
      if (type) {
        if (!['derank', 'kick', 'ban'].includes(type)) return ctx.fail(`Utilisation : \`${ctx.prefix}punition [derank|kick|ban]\``);
        const s = antiraid.settings(ctx.guild.id);
        s.punition = type;
        store.save();
      }
      return ctx.channel.send(antiraid.renderPunition(ctx.guild, ctx.author.id));
    }
  },
  {
    name: 'server', description: 'Verrouiller ou déverrouiller le serveur (les nouveaux membres sont expulsés)', category: 'protection', usage: '<lock|unlock>',
    execute: ctx => {
      if (!allowed(ctx)) return deny(ctx);
      const raw = String(ctx.args[0] || '').toLowerCase();
      const lock = ['lock', 'verrouiller', 'fermer'].includes(raw);
      const unlock = ['unlock', 'deverrouiller', 'déverrouiller', 'ouvrir'].includes(raw);
      if (!lock && !unlock) return ctx.fail(`Utilisation : \`${ctx.prefix}server <lock|unlock>\``);
      const s = antiraid.settings(ctx.guild.id);
      if (lock && s.locked) return ctx.note('Serveur', '**Le serveur est déjà verrouillé.**');
      if (unlock && !s.locked) return ctx.note('Serveur', "**Le serveur n'est pas verrouillé.**");
      s.locked = lock;
      store.save();
      return ctx.ok('Serveur', `Le serveur est maintenant **${lock ? 'verrouillé' : 'déverrouillé'}**.`);
    }
  },
  {
    name: 'bypass', description: "Gérer la whitelist de l'antiraid (membres ignorés par les protections)", category: 'protection', usage: '<add|remove|list> [@membre]',
    execute: async ctx => {
      if (!allowed(ctx)) return deny(ctx);
      const s = antiraid.settings(ctx.guild.id);
      const list = Array.isArray(s.whitelist) ? s.whitelist.slice() : [];
      const action = String(ctx.args[0] || 'list').toLowerCase();
      if (action === 'list' || action === 'liste') {
        return ctx.note('Whitelist antiraid', list.length
          ? list.map(id => `- <@${id}> (\`${id}\`)`).join('\n')
          : "*Aucun membre dans la whitelist.*\nLe propriétaire du serveur et le bot sont toujours ignorés.");
      }
      if (!['add', 'ajouter', 'remove', 'retirer'].includes(action)) return ctx.fail(`Utilisation : \`${ctx.prefix}bypass <add|remove|list> [@membre]\``);
      const raw = ctx.args[1];
      if (!raw) return ctx.fail(`Utilisation : \`${ctx.prefix}bypass ${action} <@membre>\``);
      const user = await resolveUser(ctx.client, raw).catch(() => null);
      if (!user) throw new UserError('Membre introuvable.');
      const add = action === 'add' || action === 'ajouter';
      if (add) {
        if (list.includes(user.id)) return ctx.fail('Ce membre est déjà dans la whitelist.');
        list.push(user.id);
      } else {
        if (!list.includes(user.id)) return ctx.fail("Ce membre n'est pas dans la whitelist.");
        list.splice(list.indexOf(user.id), 1);
      }
      s.whitelist = list;
      store.save();
      return ctx.ok('Whitelist antiraid', `${user} a été ${add ? 'ajouté à' : 'retiré de'} la whitelist.`);
    }
  }
];
