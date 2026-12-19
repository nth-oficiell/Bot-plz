const fs = require('fs');
const path = require('path');
const { AttachmentBuilder, PermissionFlagsBits: P } = require('discord.js');
const { settings, store, botconfig, resolveUser, parseId, COLORS } = require('../core');

const mention = id => `<@${id}> (\`${id}\`)`;

module.exports = [
  {
    name: 'owner', description: 'Lister les propriétaires du bot', category: 'owner', ownerOnly: true, allowMaintenance: true,
    execute: ctx => {
      const root = settings.ownerIds();
      const extra = settings.extraOwners();
      const lines = [
        ...root.map(id => `- ${mention(id)}${settings.isRootOwner({ id }) ? ' · propriétaire principal' : ''}`),
        ...extra.map(id => `- ${mention(id)} · ajouté via +owneradd`)
      ];
      return ctx.note(`Owners du bot (${lines.length})`, `${lines.join('\n') || '*Aucun owner.*'}\n\n\`${ctx.prefix}owneradd <@user>\` · \`${ctx.prefix}ownerremove <@user>\` · \`${ctx.prefix}ownerinfo <@user>\``);
    }
  },
  {
    name: 'owneradd', description: 'Ajouter un propriétaire du bot', category: 'owner', rootOnly: true, allowMaintenance: true, usage: '<@user|id>',
    execute: async ctx => {
      const user = await resolveUser(ctx.client, ctx.args[0]);
      if (settings.isOwner(user)) return ctx.fail('Cet utilisateur est déjà owner.');
      settings.addOwner(user.id, ctx.author.id);
      return ctx.ok('Owner ajouté', `${mention(user.id)} a maintenant accès à toutes les commandes du bot.`);
    }
  },
  {
    name: 'ownerremove', description: 'Retirer un propriétaire ajouté du bot', category: 'owner', rootOnly: true, allowMaintenance: true, usage: '<@user|id>',
    execute: async ctx => {
      const user = await resolveUser(ctx.client, ctx.args[0]);
      if (settings.isRootOwner(user)) return ctx.fail('Impossible de retirer le propriétaire principal défini dans config.js.');
      if (settings.ownerIds().includes(user.id)) return ctx.fail('Ce propriétaire vient de config.js et ne peut pas être retiré ici.');
      if (!settings.removeOwner(user.id)) return ctx.fail("Cet utilisateur n'est pas dans la liste des owners ajoutés.");
      return ctx.ok('Owner retiré', `${mention(user.id)} n'est plus owner du bot.`);
    }
  },
  {
    name: 'ownerinfo', description: 'Afficher les informations d\'un propriétaire du bot', category: 'owner', ownerOnly: true, allowMaintenance: true, usage: '<@user|id>',
    execute: async ctx => {
      const id = parseId(ctx.args[0]);
      if (!id) return ctx.fail('Utilisation : `+ownerinfo <@user|id>`');
      const user = await resolveUser(ctx.client, id).catch(() => null);
      const isRoot = settings.isRootOwner({ id });
      const isExtra = settings.extraOwners().includes(id);
      if (!isRoot && !isExtra) return ctx.fail("Cet utilisateur n'est pas owner du bot.");
      return ctx.note('Informations owner', [
        `**Utilisateur :** ${user ? `${user.tag}` : 'inconnu'} (${mention(id)})`,
        `**Type :** ${isRoot ? 'propriétaire principal (config.js)' : 'owner ajouté'}`,
        user ? `**Compte créé :** <t:${Math.floor(user.createdTimestamp / 1000)}:D>` : null
      ].filter(Boolean).join('\n'));
    }
  },
  {
    name: 'buyer', description: 'Lister les buyers du bot', category: 'owner', buyerOnly: true, allowMaintenance: true,
    execute: ctx => {
      const list = settings.buyerList();
      if (!list.length) return ctx.note('Buyers du bot', `Aucun buyer enregistré.\n\n\`${ctx.prefix}buyeradd <@user> [note]\` pour en ajouter un.`);
      const lines = list.map((b, n) => `**${n + 1}.** <@${b.id}> (\`${b.id}\`)${b.note ? ` — ${b.note}` : ''}${b.at ? ` · <t:${Math.floor(b.at / 1000)}:R>` : ''}`);
      return ctx.note(`Buyers du bot (${list.length})`, lines.join('\n').slice(0, 3900));
    }
  },
  {
    name: 'buyeradd', description: 'Ajouter un buyer au bot', category: 'owner', ownerOnly: true, allowMaintenance: true, usage: '<@user|id> [note]',
    execute: async ctx => {
      const user = await resolveUser(ctx.client, ctx.args[0]);
      const note = ctx.args.slice(1).join(' ').slice(0, 200);
      const users = settings.buyerList();
      const existing = users.find(b => b.id === user.id);
      if (existing) {
        existing.note = note || existing.note || '';
        store.set(settings.GLOBAL, 'buyers', { users });
        return ctx.ok('Buyer mis à jour', `${mention(user.id)} est déjà buyer.${note ? ` Note : ${note}` : ''}`);
      }
      settings.addBuyer({ id: user.id, tag: user.tag, note, at: Date.now(), by: ctx.author.id });
      return ctx.ok('Buyer ajouté', `${mention(user.id)} est maintenant buyer du bot.${note ? `\n**Note :** ${note}` : ''}`);
    }
  },
  {
    name: 'buyerremove', description: 'Retirer un buyer du bot', category: 'owner', ownerOnly: true, allowMaintenance: true, usage: '<@user|id>',
    execute: async ctx => {
      const user = await resolveUser(ctx.client, ctx.args[0]);
      if (!settings.removeBuyer(user.id)) return ctx.fail("Cet utilisateur n'est pas buyer.");
      return ctx.ok('Buyer retiré', `${mention(user.id)} n'est plus buyer du bot.`);
    }
  },
  {
    name: 'buyerinfo', description: 'Afficher les informations d\'un buyer', category: 'owner', buyerOnly: true, allowMaintenance: true, usage: '<@user|id>',
    execute: async ctx => {
      const id = parseId(ctx.args[0]);
      if (!id) return ctx.fail('Utilisation : `+buyerinfo <@user|id>`');
      const entry = settings.buyerList().find(b => b.id === id);
      const user = await resolveUser(ctx.client, id).catch(() => null);
      if (!entry) return ctx.note('Informations buyer', `${user ? `**Utilisateur :** ${user.tag} ` : ''}(${mention(id)})\n**Statut :** pas buyer.`);
      return ctx.note('Informations buyer', [
        `**Utilisateur :** ${user ? `${user.tag}` : 'inconnu'} (${mention(id)})`,
        `**Ajouté le :** ${entry.at ? `<t:${Math.floor(entry.at / 1000)}:D>` : 'inconnu'}`,
        `**Ajouté par :** ${entry.by ? `<@${entry.by}>` : 'inconnu'}`,
        `**Note :** ${entry.note || '*Aucune*'}`
      ].join('\n'));
    }
  },
  {
    name: 'buyerclear', description: 'Supprimer tous les buyers du bot', category: 'owner', ownerOnly: true, allowMaintenance: true, usage: '[confirmer]',
    execute: ctx => {
      const count = settings.buyerList().length;
      if (count === 0) return ctx.note('Buyers', 'Aucun buyer à supprimer.');
      if ((ctx.args[0] || '').toLowerCase() !== 'confirmer') return ctx.fail(`Cette action supprime ${count} buyer(s). Utilise \`${ctx.prefix}buyerclear confirmer\`.`);
      settings.clearBuyers();
      return ctx.ok('Buyers supprimés', `${count} buyer(s) ont été retirés.`);
    }
  },
  {
    name: 'prefix', description: 'Afficher ou modifier le préfixe du bot', category: 'owner', allowMaintenance: true, usage: '[nouveau préfixe | reset | serveur <préfixe>]',
    execute: ctx => {
      const current = settings.getPrefix(ctx.guild.id);
      const arg = ctx.args[0];
      if (!arg) {
        return ctx.note('Préfixe', `**Préfixe actuel :** \`${current}\`\n**Préfixe global :** ${settings.globalPrefix() ? `\`${settings.globalPrefix()}\`` : 'aucun'}\n**Préfixe config.js :** \`${botconfig.get().prefix || '+'}\`\n\n\`${current}prefix <nouveau>\` ou \`${current}prefix set <nouveau>\` change le préfixe pour tous les serveurs.\n\`${current}prefix serveur <nouveau>\` change le préfixe seulement sur ce serveur.\n\`${current}prefix reset\` revient au préfixe par défaut.\n\nTu peux aussi mentionner le bot : \`@${ctx.client.user.username} help\`.`);
      }
      const isGuildOwner = ctx.guild.ownerId === ctx.author.id;
      const allowed = isGuildOwner || settings.isOwner(ctx.author) || settings.isBuyer(ctx.author) || ctx.can([P.ManageGuild]) || ctx.can([P.Administrator]);
      if (!allowed) return ctx.fail("Il faut être propriétaire du serveur, administrateur ou avoir la permission « Gérer le serveur » (ou être owner/buyer du bot) pour changer le préfixe.");
      const low = arg.toLowerCase();
      if (low === 'reset' || low === 'defaut' || low === 'default') {
        settings.resetPrefix(ctx.guild.id);
        settings.resetGlobalPrefix();
        const back = settings.defaultPrefix();
        return ctx.ok('Préfixe réinitialisé', `Le préfixe est de nouveau \`${back}\` sur tous les serveurs.\nExemple : \`${back}help\`.`);
      }
      let mode = 'global';
      let value = arg;
      if (low === 'serveur' || low === 'server' || low === 'local') { mode = 'guild'; value = ctx.args[1]; }
      else if (low === 'global') { value = ctx.args[1]; }
      else if (['set', 'definir', 'définir', 'changer', 'change'].includes(low)) { value = ctx.args[1]; }
      if (!value) return ctx.fail(`Utilisation : \`${current}prefix <nouveau>\`, \`${current}prefix serveur <nouveau>\` ou \`${current}prefix reset\`.`);
      if (value.length < 1 || value.length > 5 || /\s/.test(value)) return ctx.fail('Le préfixe doit faire entre 1 et 5 caractères, sans espace. Exemples : `+`, `!`, `?`, `.$`.');
      if (mode === 'guild') {
        settings.setPrefix(ctx.guild.id, value);
        return ctx.ok('Préfixe modifié', `Le préfixe du bot sur ce serveur est maintenant \`${value}\`.\nExemple : \`${value}help\`.\n-# Les autres serveurs gardent leur préfixe actuel.`);
      }
      settings.setGlobalPrefix(value);
      settings.resetPrefix(ctx.guild.id);
      return ctx.ok('Préfixe modifié', `Le préfixe du bot est maintenant \`${value}\` sur tous les serveurs.\nExemple : \`${value}help\`.`);
    }
  },
  {
    name: 'maintenance', description: 'Activer ou désactiver le mode maintenance du bot', category: 'owner', ownerOnly: true, allowMaintenance: true, usage: '[on|off|message]',
    execute: ctx => {
      const action = (ctx.args[0] || '').toLowerCase();
      const cur = settings.maintenance();
      if (!action || action === 'etat' || action === 'status') {
        return ctx.note('Maintenance', `**Statut :** ${cur.enabled ? '✅ activée' : '❌ désactivée'}\n**Message :** ${cur.message}\n\n\`${ctx.prefix}maintenance on <message>\` · \`${ctx.prefix}maintenance off\``);
      }
      if (action === 'off' || action === 'desactiver') {
        settings.setMaintenance(false);
        return ctx.ok('Maintenance désactivée', 'Le bot répond de nouveau à tout le monde.');
      }
      if (action === 'on' || action === 'activer') {
        const message = ctx.args.slice(1).join(' ') || 'Le bot est en maintenance.';
        settings.setMaintenance(true, message.slice(0, 500));
        return ctx.ok('Maintenance activée', `Seuls les owners, buyers et administrateurs peuvent utiliser le bot.\n**Message :** ${message}`);
      }
      return ctx.fail('Utilisation : `+maintenance [on|off] [message]`');
    }
  },
  {
    name: 'backup', description: 'Créer une sauvegarde JSON des réglages du bot', category: 'owner', ownerOnly: true, allowMaintenance: true,
    execute: async ctx => {
      store.save();
      const file = path.join(__dirname, '..', '..', 'data', 'guilds.json');
      const buf = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.from(JSON.stringify(store.peek(settings.GLOBAL, 'owners') ? {} : {}, null, 2));
      const name = `gestion-v4-backup-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
      await ctx.channel.send({
        content: `📦 Sauvegarde des réglages de **${ctx.guild.name}** (owners, buyers, préfixes, configurations).`,
        files: [new AttachmentBuilder(buf, { name })]
      }).catch(e => console.error('[backup]', e));
    }
  }
];
