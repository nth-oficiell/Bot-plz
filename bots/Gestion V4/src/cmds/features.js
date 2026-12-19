const { ChannelType, PermissionFlagsBits: P, AttachmentBuilder } = require('discord.js');
const {
  COLORS, payload, resolveRole, resolveChannel, resolveMember, parseId, UserError
} = require('../core');
const tickets = require('../tickets');
const verify = require('../verify');
const reactionroles = require('../reactionroles');
const autoresponder = require('../autoresponder');
const sticky = require('../sticky');
const suggestions = require('../suggestions');
const invites = require('../invites');

const deny = ctx => ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");
const textChannel = (ctx, arg, fallback = false) => arg ? resolveChannel(ctx.guild, arg, [ChannelType.GuildText, ChannelType.GuildAnnouncement]) : fallback ? ctx.channel : null;

function authorTag(tag) { return String(tag || 'inconnu').slice(0, 80); }

module.exports = [
  // ===== Tickets =====
  {
    name: 'ticketpanel', description: 'Envoyer le panneau d\'ouverture de tickets', category: 'features', usage: '[#salon]',
    execute: async ctx => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      const ch = textChannel(ctx, ctx.args[0], true);
      if (!ch?.isTextBased()) return ctx.fail('Salon textuel introuvable.');
      try {
        await ch.send(tickets.renderPanel());
        return ctx.ok('Panneau envoyé', `Le panneau de tickets a été envoyé dans <#${ch.id}>.`);
      } catch (e) { return ctx.fail(`Impossible d'envoyer le panneau : ${e.message}`); }
    }
  },
  {
    name: 'ticketconfig', description: 'Configurer le système de tickets', category: 'features', usage: '[activer|desactiver|categorie #cat|role @role|logs #salon]',
    execute: ctx => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      const cfg = tickets.config(ctx.guild.id);
      const action = (ctx.args[0] || '').toLowerCase();
      if (!action) {
        return ctx.note('Configuration des tickets', [
          `**Statut :** ${cfg.enabled ? '✅ activé' : '❌ désactivé'}`,
          `**Catégorie :** ${cfg.categoryId ? `<#${cfg.categoryId}>` : 'aucune'}`,
          `**Rôles staff :** ${cfg.staffRoles.length ? cfg.staffRoles.map(id => `<@&${id}>`).join(', ') : 'aucun'}`,
          `**Salon des logs :** ${cfg.logChannelId ? `<#${cfg.logChannelId}>` : 'aucun'}`,
          `**Tickets ouverts :** ${Object.keys(cfg.open).length} · **Total créés :** ${cfg.counter}`,
          `\n\`${ctx.prefix}ticketconfig activer|desactiver\`\n\`${ctx.prefix}ticketconfig categorie #categorie\`\n\`${ctx.prefix}ticketconfig role @role\` (ajoute/retire)\n\`${ctx.prefix}ticketconfig logs #salon\``
        ].join('\n'));
      }
      if (['activer', 'on'].includes(action)) {
        if (!cfg.categoryId) return ctx.fail("Choisis d'abord une catégorie : `+ticketconfig categorie #categorie`.");
        tickets.setConfig(ctx.guild.id, { enabled: true });
        return ctx.ok('Tickets activés', `Les membres peuvent ouvrir un ticket depuis le panneau (\`${ctx.prefix}ticketpanel\`).`);
      }
      if (['desactiver', 'off'].includes(action)) {
        tickets.setConfig(ctx.guild.id, { enabled: false });
        return ctx.ok('Tickets désactivés', "Les membres ne peuvent plus ouvrir de ticket.");
      }
      if (action === 'categorie' || action === 'catégorie' || action === 'category') {
        const cat = resolveChannel(ctx.guild, ctx.args[1], [ChannelType.GuildCategory]);
        if (!cat) return ctx.fail('Catégorie introuvable. Exemple : `+ticketconfig categorie 📩 Tickets`.');
        tickets.setConfig(ctx.guild.id, { categoryId: cat.id });
        return ctx.ok('Catégorie des tickets définie', `Les tickets seront créés dans **${cat.name}**.`);
      }
      if (action === 'role' || action === 'staff') {
        const role = resolveRole(ctx.guild, ctx.args[1]);
        if (!role || role.id === ctx.guild.id) return ctx.fail('Rôle introuvable.');
        const staffRoles = cfg.staffRoles.slice();
        const has = staffRoles.includes(role.id);
        tickets.setConfig(ctx.guild.id, { staffRoles: has ? staffRoles.filter(id => id !== role.id) : [...staffRoles, role.id] });
        return ctx.ok('Rôles staff', `<@&${role.id}> ${has ? "n'est plus staff des tickets" : 'peut maintenant gérer les tickets'}.`);
      }
      if (action === 'logs' || action === 'log') {
        const ch = resolveChannel(ctx.guild, ctx.args[1], [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
        if (!ch) return ctx.fail('Salon textuel introuvable.');
        tickets.setConfig(ctx.guild.id, { logChannelId: ch.id });
        return ctx.ok('Logs des tickets', `Les transcriptions et logs de tickets seront envoyés dans <#${ch.id}>.`);
      }
      return ctx.fail('Utilisation : `+ticketconfig [activer|desactiver|categorie #cat|role @role|logs #salon]`');
    }
  },
  {
    name: 'ticketclose', description: 'Fermer le ticket du salon actuel', category: 'features', usage: '[raison]',
    execute: async ctx => {
      const cfg = tickets.config(ctx.guild.id);
      const ticket = cfg.open[ctx.channel.id];
      if (!ticket) return ctx.fail("Ce salon n'est pas un ticket ouvert.");
      if (ctx.author.id !== ticket.userId && !tickets.isStaff(ctx.member, ctx.author, ctx.guild.id, cfg)) return deny(ctx);
      await tickets.closeTicket(ctx.guild, cfg, ctx.channel.id, ctx.author, ctx.args.join(' ').slice(0, 300) || 'Fermeture manuelle');
    }
  },
  {
    name: 'ticketadd', description: 'Ajouter un membre au ticket actuel', category: 'features', usage: '<@membre>',
    execute: async ctx => {
      const cfg = tickets.config(ctx.guild.id);
      if (!cfg.open[ctx.channel.id]) return ctx.fail("Ce salon n'est pas un ticket ouvert.");
      if (!tickets.isStaff(ctx.member, ctx.author, ctx.guild.id, cfg)) return deny(ctx);
      const member = await resolveMember(ctx, ctx.args[0], { hierarchy: false });
      await ctx.channel.permissionOverwrites.edit(member.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true }, { reason: `Ajouté au ticket par ${ctx.author.tag}` });
      return ctx.ok('Membre ajouté', `<@${member.id}> a été ajouté au ticket.`);
    }
  },
  {
    name: 'ticketremove', description: 'Retirer un membre du ticket actuel', category: 'features', usage: '<@membre>',
    execute: async ctx => {
      const cfg = tickets.config(ctx.guild.id);
      if (!cfg.open[ctx.channel.id]) return ctx.fail("Ce salon n'est pas un ticket ouvert.");
      if (!tickets.isStaff(ctx.member, ctx.author, ctx.guild.id, cfg)) return deny(ctx);
      const member = await resolveMember(ctx, ctx.args[0], { hierarchy: false });
      if (member.id === cfg.open[ctx.channel.id].userId) return ctx.fail('Impossible de retirer le créateur du ticket.');
      await ctx.channel.permissionOverwrites.edit(member.id, { ViewChannel: false, SendMessages: false, ReadMessageHistory: false, AttachFiles: false }, { reason: `Retiré du ticket par ${ctx.author.tag}` });
      return ctx.ok('Membre retiré', `<@${member.id}> a été retiré du ticket.`);
    }
  },
  {
    name: 'ticketclaim', description: 'Réclamer le ticket du salon actuel', category: 'features',
    execute: async ctx => {
      const cfg = tickets.config(ctx.guild.id);
      const ticket = cfg.open[ctx.channel.id];
      if (!ticket) return ctx.fail("Ce salon n'est pas un ticket ouvert.");
      if (!tickets.isStaff(ctx.member, ctx.author, ctx.guild.id, cfg)) return deny(ctx);
      if (ticket.claimedBy === ctx.author.id) return ctx.note('Ticket', 'Tu as déjà réclamé ce ticket.');
      ticket.claimedBy = ctx.author.id;
      tickets.setConfig(ctx.guild.id, cfg);
      await ctx.channel.send(payload({ title: 'Ticket réclamé', body: `<@${ctx.author.id}> prend en charge ce ticket.`, color: COLORS.blue, footer: `Ticket #${ticket.id}` })).catch(() => {});
      return ctx.ok('Ticket réclamé', 'Tu prends en charge ce ticket.');
    }
  },
  {
    name: 'ticketrename', description: 'Renommer le salon du ticket actuel', category: 'features', usage: '<nom>',
    execute: async ctx => {
      const cfg = tickets.config(ctx.guild.id);
      if (!cfg.open[ctx.channel.id]) return ctx.fail("Ce salon n'est pas un ticket ouvert.");
      if (!tickets.isStaff(ctx.member, ctx.author, ctx.guild.id, cfg)) return deny(ctx);
      const raw = ctx.args.join('-').toLowerCase().replace(/[^a-z0-9-_]/g, '').slice(0, 80);
      if (!raw) return ctx.fail('Nom invalide.');
      const name = `ticket-${raw}`.slice(0, 100);
      await ctx.channel.setName(name, `Ticket renommé par ${ctx.author.tag}`);
      return ctx.ok('Ticket renommé', `Le salon s'appelle maintenant **${name}**.`);
    }
  },
  {
    name: 'tickettranscript', description: 'Créer une transcription du ticket actuel', category: 'features',
    execute: async ctx => {
      const cfg = tickets.config(ctx.guild.id);
      const ticket = cfg.open[ctx.channel.id];
      if (!ticket) return ctx.fail("Ce salon n'est pas un ticket ouvert.");
      if (!tickets.isStaff(ctx.member, ctx.author, ctx.guild.id, cfg)) return deny(ctx);
      const text = await tickets.transcriptOf(ctx.channel);
      const file = new AttachmentBuilder(Buffer.from(`Ticket #${ticket.id}\nMembre : ${ticket.userId}\n\n${text}`, 'utf8'), { name: `ticket-${ticket.id}.txt` });
      const logCh = cfg.logChannelId ? ctx.guild.channels.cache.get(cfg.logChannelId) : null;
      if (logCh?.isTextBased()) {
        await logCh.send({ content: `📄 Transcription du ticket #${ticket.id} (<#${ctx.channel.id}>)`, files: [file], allowedMentions: { parse: [] } });
        return ctx.ok('Transcription envoyée', `La transcription a été envoyée dans <#${logCh.id}>.`);
      }
      await ctx.channel.send({ content: `📄 Transcription du ticket #${ticket.id}`, files: [file] });
    }
  },
  {
    name: 'ticketlist', description: 'Lister les tickets ouverts du serveur', category: 'features',
    execute: ctx => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      const cfg = tickets.config(ctx.guild.id);
      return ctx.note(`Tickets ouverts (${Object.keys(cfg.open).length})`, tickets.openMessage(cfg));
    }
  },

  // ===== Vérification =====
  {
    name: 'verify', description: 'Afficher la configuration de la vérification', category: 'features',
    execute: ctx => {
      const cfg = verify.config(ctx.guild.id);
      return ctx.note('Vérification', `**Statut :** ${cfg.enabled ? '✅ activé' : '❌ désactivé'}\n**Rôle :** ${cfg.roleId ? `<@&${cfg.roleId}>` : 'aucun'}\n\n\`${ctx.prefix}verifyrole @role\` · \`${ctx.prefix}verifypanel [#salon]\` · \`${ctx.prefix}verifytoggle on|off\``);
    }
  },
  {
    name: 'verifyrole', description: 'Définir le rôle donné par la vérification', category: 'features', usage: '<@role>',
    execute: ctx => {
      if (!ctx.can([P.ManageRoles])) return deny(ctx);
      const role = resolveRole(ctx.guild, ctx.args[0]);
      if (!role || role.id === ctx.guild.id || role.managed) return ctx.fail('Rôle invalide.');
      if (!role.editable) return ctx.fail('Ce rôle est au-dessus de mon rôle le plus haut.');
      verify.setConfig(ctx.guild.id, { roleId: role.id });
      return ctx.ok('Rôle de vérification défini', `<@&${role.id}> sera donné aux membres vérifiés.`);
    }
  },
  {
    name: 'verifypanel', description: 'Envoyer le panneau de vérification', category: 'features', usage: '[#salon]',
    execute: async ctx => {
      if (!ctx.can([P.ManageRoles])) return deny(ctx);
      const cfg = verify.config(ctx.guild.id);
      if (!cfg.roleId) return ctx.fail(`Définis d'abord le rôle : \`${ctx.prefix}verifyrole @role\`.`);
      const ch = textChannel(ctx, ctx.args[0], true);
      if (!ch?.isTextBased()) return ctx.fail('Salon textuel introuvable.');
      await ch.send(verify.renderPanel(ctx.guild));
      return ctx.ok('Panneau envoyé', `Le panneau de vérification a été envoyé dans <#${ch.id}>.`);
    }
  },
  {
    name: 'verifytoggle', description: 'Activer ou désactiver la vérification', category: 'features', usage: '<on|off>',
    execute: ctx => {
      if (!ctx.can([P.ManageRoles])) return deny(ctx);
      const cfg = verify.config(ctx.guild.id);
      const arg = (ctx.args[0] || '').toLowerCase();
      let enabled;
      if (['on', 'activer', 'oui'].includes(arg)) enabled = true;
      else if (['off', 'desactiver', 'non'].includes(arg)) enabled = false;
      else enabled = !cfg.enabled;
      if (enabled && !cfg.roleId) return ctx.fail(`Définis d'abord le rôle : \`${ctx.prefix}verifyrole @role\`.`);
      verify.setConfig(ctx.guild.id, { enabled });
      return ctx.ok('Vérification', `**Statut :** ${enabled ? '✅ activé' : '❌ désactivé'}`);
    }
  },

  // ===== Rôles par réaction =====
  {
    name: 'reactionrole', description: 'Lister les rôles par réaction configurés', category: 'features',
    execute: ctx => {
      const list = reactionroles.entries(ctx.guild.id);
      if (!list.length) return ctx.note('Rôles par réaction', `Aucun rôle par réaction configuré.\n\n\`${ctx.prefix}reactionroleadd #salon <message_id> <emoji> @role\``);
      const lines = list.map((e, n) => `**${n + 1}.** <#${e.channelId}> · \`${e.messageId}\` · ${e.emoji} → <@&${e.roleId}>`);
      return ctx.note(`Rôles par réaction (${list.length})`, lines.join('\n').slice(0, 3900));
    }
  },
  {
    name: 'reactionroleadd', description: 'Ajouter un rôle par réaction sur un message', category: 'features', usage: '<#salon> <message_id> <emoji> <@role>',
    execute: async ctx => {
      if (!ctx.can([P.ManageRoles])) return deny(ctx);
      const [chArg, msgId, emoji, roleArg] = ctx.args;
      if (!chArg || !msgId || !emoji || !roleArg) return ctx.fail(`Utilisation : \`${ctx.prefix}reactionroleadd #salon <message_id> <emoji> @role\``);
      const ch = resolveChannel(ctx.guild, chArg, [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
      if (!ch) return ctx.fail('Salon textuel introuvable.');
      if (!/^\d{17,20}$/.test(msgId)) return ctx.fail('Identifiant de message invalide.');
      const role = resolveRole(ctx.guild, roleArg);
      if (!role) return ctx.fail('Rôle introuvable.');
      try {
        const entry = await reactionroles.add(ctx.guild, { channel: ch, messageId: msgId, emoji, role, by: ctx.author.id });
        return ctx.ok('Rôle par réaction ajouté', `${entry.emoji} sur le message \`${entry.messageId}\` donne <@&${entry.roleId}>.`);
      } catch (e) { return ctx.fail(e.message); }
    }
  },
  {
    name: 'reactionroleremove', description: 'Retirer un rôle par réaction', category: 'features', usage: '<message_id> <emoji>',
    execute: async ctx => {
      if (!ctx.can([P.ManageRoles])) return deny(ctx);
      const [a, b] = ctx.args;
      if (!a) return ctx.fail(`Utilisation : \`${ctx.prefix}reactionroleremove <message_id> <emoji>\` ou \`${ctx.prefix}reactionroleremove <numéro>\``);
      let entry = null;
      if (/^\d+$/.test(a) && !b) {
        const list = reactionroles.entries(ctx.guild.id);
        const target = list[Number(a) - 1];
        if (target) entry = await reactionroles.remove(ctx.guild, target.messageId, target.emoji);
      } else {
        if (!b) return ctx.fail('Indique aussi l\'emoji.');
        entry = await reactionroles.remove(ctx.guild, a, b);
      }
      if (!entry) return ctx.fail('Rôle par réaction introuvable.');
      return ctx.ok('Rôle par réaction retiré', `${entry.emoji} sur le message \`${entry.messageId}\` ne donne plus <@&${entry.roleId}>.`);
    }
  },
  {
    name: 'reactionroleclear', description: 'Supprimer tous les rôles par réaction du serveur', category: 'features',
    execute: ctx => {
      if (!ctx.can([P.ManageRoles])) return deny(ctx);
      const count = reactionroles.clear(ctx.guild.id);
      return ctx.ok('Rôles par réaction', `${count} configuration(s) supprimée(s).`);
    }
  },
  {
    name: 'reactionrolepanel', description: 'Afficher un panneau récapitulatif des rôles par réaction', category: 'features', usage: '[#salon]',
    execute: async ctx => {
      const ch = textChannel(ctx, ctx.args[0], true);
      if (!ch?.isTextBased()) return ctx.fail('Salon textuel introuvable.');
      const list = reactionroles.entries(ctx.guild.id);
      const body = list.length
        ? list.map(e => `• <#${e.channelId}> · message \`${e.messageId}\` · ${e.emoji} → <@&${e.roleId}>`).join('\n').slice(0, 3800)
        : 'Aucun rôle par réaction configuré.';
      await ch.send(payload({ title: 'Rôles par réaction', body, color: COLORS.blue, footer: 'Réagis aux messages indiqués pour obtenir le rôle.' }));
      return ctx.ok('Panneau envoyé', `Le panneau a été envoyé dans <#${ch.id}>.`);
    }
  },

  // ===== Réponses automatiques =====
  {
    name: 'autoresponder', description: 'Lister les réponses automatiques du serveur', category: 'features',
    execute: ctx => {
      const list = autoresponder.triggers(ctx.guild.id);
      if (!list.length) return ctx.note('Réponses automatiques', `Aucune réponse automatique configurée.\n\n\`${ctx.prefix}autoresponderadd "déclencheur" <réponse>\``);
      const lines = list.map((t, n) => `**${n + 1}.** \`${t.trigger}\` → ${t.response.slice(0, 120).replace(/\n/g, ' ')}`);
      return ctx.note(`Réponses automatiques (${list.length})`, lines.join('\n').slice(0, 3900));
    }
  },
  {
    name: 'autoresponderadd', description: 'Ajouter une réponse automatique', category: 'features', usage: '"<déclencheur>" <réponse>',
    execute: ctx => {
      if (!ctx.can([P.ManageGuild])) return deny(ctx);
      const [trigger, ...rest] = ctx.args;
      const response = rest.join(' ');
      if (!trigger || !response) return ctx.fail(`Utilisation : \`${ctx.prefix}autoresponderadd "déclencheur" <réponse>\` (mets le déclencheur entre guillemets s'il contient des espaces).`);
      try {
        const item = autoresponder.add(ctx.guild.id, trigger, response);
        return ctx.ok('Réponse automatique ajoutée', `Quand un message contient \`${item.trigger}\`, le bot répondra :\n${item.response.slice(0, 500)}`);
      } catch (e) { return ctx.fail(e.message); }
    }
  },
  {
    name: 'autoresponderremove', description: 'Retirer une réponse automatique', category: 'features', usage: '"<déclencheur>"',
    execute: ctx => {
      if (!ctx.can([P.ManageGuild])) return deny(ctx);
      const trigger = ctx.args.join(' ');
      if (!trigger) return ctx.fail(`Utilisation : \`${ctx.prefix}autoresponderremove "déclencheur"\``);
      const item = autoresponder.remove(ctx.guild.id, trigger);
      if (!item) return ctx.fail('Déclencheur introuvable.');
      return ctx.ok('Réponse automatique retirée', `\`${item.trigger}\` a été retiré.`);
    }
  },
  {
    name: 'autoresponderclear', description: 'Supprimer toutes les réponses automatiques', category: 'features',
    execute: ctx => {
      if (!ctx.can([P.ManageGuild])) return deny(ctx);
      const count = autoresponder.clear(ctx.guild.id);
      return ctx.ok('Réponses automatiques', `${count} réponse(s) supprimée(s).`);
    }
  },

  // ===== Sticky =====
  {
    name: 'sticky', description: 'Lister les messages sticky du serveur', category: 'features',
    execute: ctx => {
      const list = sticky.channels(ctx.guild.id);
      const entries = Object.entries(list);
      if (!entries.length) return ctx.note('Messages sticky', `Aucun message sticky configuré.\n\n\`${ctx.prefix}stickyadd [#salon] <message>\``);
      return ctx.note(`Messages sticky (${entries.length})`, entries.map(([chId, v]) => `- <#${chId}> · ${v.content.slice(0, 120).replace(/\n/g, ' ')}`).join('\n').slice(0, 3900));
    }
  },
  {
    name: 'stickyadd', description: 'Définir un message sticky dans un salon', category: 'features', usage: '[#salon] <message>',
    execute: async ctx => {
      if (!ctx.can([P.ManageGuild])) return deny(ctx);
      if (!ctx.args.length) return ctx.fail(`Utilisation : \`${ctx.prefix}stickyadd [#salon] <message>\``);
      let ch = ctx.channel;
      let rest = ctx.args;
      const maybe = textChannel(ctx, ctx.args[0]);
      if (maybe) { ch = maybe; rest = ctx.args.slice(1); }
      if (!ch?.isTextBased()) return ctx.fail('Salon textuel introuvable.');
      const content = rest.join(' ').trim();
      if (!content) return ctx.fail('Le message sticky ne peut pas être vide.');
      await sticky.setSticky(ch, content, ctx.author.id);
      return ctx.ok('Message sticky défini', `Le message sera maintenu en bas de <#${ch.id}>.`);
    }
  },
  {
    name: 'stickyremove', description: 'Retirer le message sticky d\'un salon', category: 'features', usage: '[#salon]',
    execute: async ctx => {
      if (!ctx.can([P.ManageGuild])) return deny(ctx);
      const ch = textChannel(ctx, ctx.args[0], true);
      if (!ch) return ctx.fail('Salon introuvable.');
      if (!await sticky.removeSticky(ctx.guild, ch.id)) return ctx.fail("Ce salon n'a pas de message sticky.");
      return ctx.ok('Message sticky retiré', `<#${ch.id}> n'a plus de message sticky.`);
    }
  },

  // ===== Suggestions =====
  {
    name: 'suggestionconfig', description: 'Définir le salon des suggestions', category: 'features', usage: '<#salon>',
    execute: ctx => {
      if (!ctx.can([P.ManageGuild])) return deny(ctx);
      const ch = resolveChannel(ctx.guild, ctx.args[0], [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
      if (!ch) return ctx.fail(`Utilisation : \`${ctx.prefix}suggestionconfig #salon\``);
      suggestions.setConfig(ctx.guild.id, { channelId: ch.id, enabled: true });
      return ctx.ok('Suggestions configurées', `Les suggestions seront envoyées dans <#${ch.id}>.\nLes membres utilisent \`${ctx.prefix}suggestion <texte>\`.`);
    }
  },
  {
    name: 'suggestion', description: 'Envoyer une suggestion', category: 'features', usage: '<texte>',
    execute: async ctx => {
      const content = ctx.args.join(' ').trim();
      if (!content) return ctx.fail(`Utilisation : \`${ctx.prefix}suggestion <texte>\``);
      try {
        const { item, channel } = await suggestions.create(ctx.guild, ctx.author, content);
        return ctx.ok('Suggestion envoyée', `Ta suggestion **#${item.id}** a été envoyée dans <#${channel.id}>.`);
      } catch (e) {
        if (e instanceof UserError || e.constructor?.name === 'UserError') return ctx.fail(e.message);
        throw e;
      }
    }
  },
  {
    name: 'suggestionaccept', description: 'Accepter une suggestion', category: 'features', usage: '<id> [raison]',
    execute: async ctx => {
      if (!ctx.can([P.ManageGuild])) return deny(ctx);
      const id = Number(ctx.args[0]);
      if (!Number.isInteger(id) || id < 1) return ctx.fail(`Utilisation : \`${ctx.prefix}suggestionaccept <id> [raison]\``);
      try {
        const item = await suggestions.decide(ctx.guild, id, 'accepted', ctx.author, ctx.args.slice(1).join(' '));
        return ctx.ok('Suggestion acceptée', `La suggestion **#${item.id}** a été acceptée.`);
      } catch (e) {
        if (e instanceof UserError || e.constructor?.name === 'UserError') return ctx.fail(e.message);
        throw e;
      }
    }
  },
  {
    name: 'suggestionrefuse', description: 'Refuser une suggestion', category: 'features', usage: '<id> [raison]',
    execute: async ctx => {
      if (!ctx.can([P.ManageGuild])) return deny(ctx);
      const id = Number(ctx.args[0]);
      if (!Number.isInteger(id) || id < 1) return ctx.fail(`Utilisation : \`${ctx.prefix}suggestionrefuse <id> [raison]\``);
      try {
        const item = await suggestions.decide(ctx.guild, id, 'refused', ctx.author, ctx.args.slice(1).join(' '));
        return ctx.ok('Suggestion refusée', `La suggestion **#${item.id}** a été refusée.`);
      } catch (e) {
        if (e instanceof UserError || e.constructor?.name === 'UserError') return ctx.fail(e.message);
        throw e;
      }
    }
  },
  {
    name: 'suggestionlist', description: 'Lister les dernières suggestions', category: 'features',
    execute: ctx => {
      if (!ctx.can([P.ManageGuild])) return deny(ctx);
      const cfg = suggestions.config(ctx.guild.id);
      if (!cfg.items.length) return ctx.note('Suggestions', '*Aucune suggestion enregistrée.*');
      const lines = cfg.items.slice(-15).reverse().map(s => {
        const status = s.status === 'accepted' ? '✅' : s.status === 'refused' ? '❌' : '⏳';
        return `${status} **#${s.id}** par <@${s.userId}> : ${s.content.slice(0, 100).replace(/\n/g, ' ')}`;
      });
      return ctx.note(`Suggestions (${cfg.items.length})`, lines.join('\n').slice(0, 3900));
    }
  },

  // ===== Webhooks =====
  {
    name: 'webhook', description: 'Lister les webhooks d\'un salon', category: 'features', usage: '[#salon]',
    execute: async ctx => {
      if (!ctx.can([P.ManageWebhooks])) return deny(ctx);
      const ch = textChannel(ctx, ctx.args[0], true);
      if (!ch?.isTextBased()) return ctx.fail('Salon textuel introuvable.');
      const hooks = await ch.fetchWebhooks().catch(() => null);
      if (!hooks) return ctx.fail("Je n'ai pas accès aux webhooks de ce salon.");
      if (!hooks.size) return ctx.note('Webhooks', `Aucun webhook dans <#${ch.id}>.`);
      return ctx.note(`Webhooks de #${ch.name} (${hooks.size})`, hooks.map(w => `- **${w.name}** · \`${w.id}\`${w.owner ? ` · créé par ${w.owner.tag || w.owner.username || w.owner.id}` : ''}`).join('\n').slice(0, 3900));
    }
  },
  {
    name: 'webhookcreate', description: 'Créer un webhook dans un salon', category: 'features', usage: '<#salon> <nom>',
    execute: async ctx => {
      if (!ctx.can([P.ManageWebhooks])) return deny(ctx);
      const ch = resolveChannel(ctx.guild, ctx.args[0], [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
      const name = ctx.args.slice(1).join(' ').trim();
      if (!ch || !name) return ctx.fail(`Utilisation : \`${ctx.prefix}webhookcreate #salon <nom>\``);
      const hook = await ch.createWebhook({ name: name.slice(0, 80), reason: `Créé par ${ctx.author.tag}` }).catch(e => { ctx.fail(`Création impossible : ${e.message}`); return null; });
      if (!hook) return;
      return ctx.ok('Webhook créé', `Le webhook **${hook.name}** a été créé dans <#${ch.id}>.\nUtilise \`${ctx.prefix}webhook\` pour voir la liste, et les paramètres du salon pour copier son URL.`);
    }
  },
  {
    name: 'webhookdelete', description: 'Supprimer un webhook d\'un salon', category: 'features', usage: '<#salon> <nom|id>',
    execute: async ctx => {
      if (!ctx.can([P.ManageWebhooks])) return deny(ctx);
      const ch = resolveChannel(ctx.guild, ctx.args[0], [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
      const query = ctx.args.slice(1).join(' ').trim();
      if (!ch || !query) return ctx.fail(`Utilisation : \`${ctx.prefix}webhookdelete #salon <nom|id>\``);
      const hooks = await ch.fetchWebhooks().catch(() => null);
      if (!hooks) return ctx.fail("Je n'ai pas accès aux webhooks de ce salon.");
      const hook = hooks.get(query) || hooks.find(w => w.name.toLowerCase() === query.toLowerCase());
      if (!hook) return ctx.fail('Webhook introuvable.');
      await hook.delete(`Supprimé par ${ctx.author.tag}`).catch(e => { ctx.fail(`Suppression impossible : ${e.message}`); return null; });
      return ctx.ok('Webhook supprimé', `Le webhook **${hook.name}** a été supprimé de <#${ch.id}>.`);
    }
  },

  // ===== Invitations =====
  {
    name: 'invitesconfig', description: 'Configurer le suivi des invitations', category: 'features', usage: '[on|off] [#salon]',
    execute: ctx => {
      if (!ctx.can([P.ManageGuild])) return deny(ctx);
      const cfg = invites.config(ctx.guild.id);
      if (!ctx.args.length) {
        return ctx.note('Invitations', `**Suivi :** ${cfg.enabled ? '✅ activé' : '❌ désactivé'}\n**Salon des logs :** ${cfg.logChannelId ? `<#${cfg.logChannelId}>` : 'aucun'}\n\n\`${ctx.prefix}invitesconfig on [#salon]\` · \`${ctx.prefix}invitesconfig off\``);
      }
      const patch = {};
      for (const arg of ctx.args) {
        const a = arg.toLowerCase();
        if (['on', 'activer', 'oui'].includes(a)) patch.enabled = true;
        else if (['off', 'desactiver', 'non'].includes(a)) patch.enabled = false;
        else {
          const ch = resolveChannel(ctx.guild, arg, [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
          if (!ch) return ctx.fail(`Salon introuvable : \`${arg}\`.`);
          patch.logChannelId = ch.id;
        }
      }
      const next = invites.setConfig(ctx.guild.id, patch);
      return ctx.ok('Invitations', `**Suivi :** ${next.enabled ? '✅ activé' : '❌ désactivé'}\n**Salon des logs :** ${next.logChannelId ? `<#${next.logChannelId}>` : 'aucun'}`);
    }
  },
  {
    name: 'invitesleaderboard', description: 'Afficher le classement des invitations du serveur', category: 'features',
    execute: async ctx => {
      if (!ctx.can([P.ManageGuild])) return deny(ctx);
      const top = await invites.leaderboard(ctx.guild, 15);
      if (!top.length) return ctx.note('Classement des invitations', 'Aucune invitation avec des utilisations trouvée (ou permission « Gérer le serveur » manquante au bot).');
      return ctx.note('Classement des invitations', top.map((u, n) => `**${n + 1}.** <@${u.id}> — **${u.uses}** utilisation(s) · ${u.invites} invitation(s)`).join('\n'));
    }
  },
  {
    name: 'invitesstats', description: 'Afficher les statistiques d\'invitation d\'un membre', category: 'features', usage: '[@membre]',
    execute: async ctx => {
      if (!ctx.can([P.ManageGuild])) return deny(ctx);
      let id = ctx.args[0] ? parseId(ctx.args[0]) : ctx.author.id;
      if (!id && ctx.args[0]) {
        const m = await resolveMember(ctx, ctx.args[0], { hierarchy: false }).catch(() => null);
        id = m?.id;
      }
      if (!id) id = ctx.author.id;
      const stats = await invites.stats(ctx.guild, id);
      if (!stats) return ctx.fail("Impossible de récupérer les invitations (permission « Gérer le serveur » manquante ?).");
      return ctx.note(`Invitations de <@${id}>`.replace(/<@(\d+)>/, (m, x) => `<@${x}>`), [
        `**Invitations créées :** ${stats.invites}`,
        `**Utilisations totales :** ${stats.uses}`,
        `**Codes :** ${stats.codes.length ? stats.codes.join(', ') : '*aucun*'}`
      ].join('\n'));
    }
  }
];
