const { ChannelType, PermissionFlagsBits: P } = require('discord.js');
const { COLORS, payload, resolveChannel, parseHex, validUrl } = require('../core');

const REACTIONS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣'];
const can = (ctx, perm) => ctx.can([perm], { mod: true });
const deny = ctx => ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");

module.exports = [
  {
    name: 'say', description: 'Envoyer un message du bot dans un salon', category: 'messages', perms: [P.ManageMessages], mod: true, usage: '[#salon] <message>',
    execute: async ctx => {
      if (!can(ctx, P.ManageMessages)) return deny(ctx);
      let ch = ctx.channel;
      let rest = ctx.args;
      if (ctx.args[0]) {
        const maybe = resolveChannel(ctx.guild, ctx.args[0], [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
        if (maybe) { ch = maybe; rest = ctx.args.slice(1); }
      }
      const message = rest.join(' ').trim();
      if (!message) return ctx.fail(`Utilisation : \`${ctx.prefix}say [#salon] <message>\``);
      try {
        await ch.send(payload({ body: message.slice(0, 2000), color: COLORS.blue, footer: `Envoyé par ${ctx.author.tag}` }));
      } catch (e) { return ctx.fail(`Impossible d'envoyer le message : ${e.message}`); }
      if (ch.id !== ctx.channel.id) return ctx.ok('Message envoyé', `Le message a été envoyé dans <#${ch.id}>.`);
    }
  },
  {
    name: 'embed', description: 'Envoyer un container embed personnalisé', category: 'messages', perms: [P.ManageMessages], mod: true, usage: '<titre> | <description> [#salon] [| couleur] [| image]',
    execute: async ctx => {
      if (!can(ctx, P.ManageMessages)) return deny(ctx);
      const parts = ctx.args.join(' ').split('|').map(s => s.trim());
      const title = parts[0] || '';
      let description = parts[1] || '';
      if (!title || !description) return ctx.fail(`Utilisation : \`${ctx.prefix}embed Titre | Description [#salon] [| #couleur] [| https://image]\``);
      let ch = ctx.channel;
      let color = COLORS.blue;
      let image = null;
      for (const extra of parts.slice(2)) {
        if (/^#[0-9a-f]{6}$/i.test(extra) || /^0x[0-9a-f]{6}$/i.test(extra)) color = parseHex(extra) ?? color;
        else if (/^https?:\/\//i.test(extra)) image = validUrl(extra);
        else {
          const maybe = resolveChannel(ctx.guild, extra, [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
          if (maybe) ch = maybe;
        }
      }
      const descArg = description;
      const maybeCh = resolveChannel(ctx.guild, descArg.split(/\s+/).pop(), [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
      if (maybeCh && !parts[2]) {
        ch = maybeCh;
        description = descArg.split(/\s+/).slice(0, -1).join(' ');
      }
      try {
        await ch.send(payload({ title: title.slice(0, 100), body: description.slice(0, 2000), color, image, footer: `Par ${ctx.author.tag}` }));
      } catch (e) { return ctx.fail(`Impossible d'envoyer le message : ${e.message}`); }
      if (ch.id !== ctx.channel.id) return ctx.ok('Container envoyé', `Le message a été envoyé dans <#${ch.id}>.`);
    }
  },
  {
    name: 'annonce', description: 'Envoyer une annonce dans un salon', category: 'messages', perms: [P.ManageGuild], mod: true, usage: '[#salon] <message>',
    execute: async ctx => {
      if (!can(ctx, P.ManageGuild)) return deny(ctx);
      let ch = ctx.channel;
      let rest = ctx.args;
      if (ctx.args[0]) {
        const maybe = resolveChannel(ctx.guild, ctx.args[0], [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
        if (maybe) { ch = maybe; rest = ctx.args.slice(1); }
      }
      const message = rest.join(' ').trim();
      if (!message) return ctx.fail(`Utilisation : \`${ctx.prefix}annonce [#salon] <message>\``);
      const canPing = ctx.member?.permissions?.has(P.MentionEveryone);
      try {
        await ch.send({
          ...payload({ title: 'Annonce', body: message.slice(0, 2000), color: COLORS.blue, footer: `Annonce de ${ctx.guild.name}` }),
          allowedMentions: canPing ? { parse: ['everyone'] } : { parse: [] }
        });
      } catch (e) { return ctx.fail(`Impossible d'envoyer l'annonce : ${e.message}`); }
      if (ch.id !== ctx.channel.id) return ctx.ok('Annonce envoyée', `L'annonce a été envoyée dans <#${ch.id}>.`);
    }
  },
  {
    name: 'poll', description: 'Créer un sondage avec réactions', category: 'messages', usage: '<question> | <choix1> | <choix2> ...',
    execute: async ctx => {
      const parts = ctx.args.join(' ').split('|').map(s => s.trim()).filter(Boolean);
      if (parts.length < 3) return ctx.fail(`Utilisation : \`${ctx.prefix}poll Question ? | Choix 1 | Choix 2\` (2 à 5 choix)`);
      const question = parts[0].slice(0, 200);
      const choices = parts.slice(1, 6);
      if (choices.length < 2) return ctx.fail('Il faut entre 2 et 5 choix.');
      const msg = await ctx.channel.send(payload({
        title: 'Sondage',
        body: `**${question}**\n\n${choices.map((c, n) => `${REACTIONS[n]} ${c}`).join('\n')}`,
        color: COLORS.blue,
        footer: `Sondage de ${ctx.author.tag}`
      })).catch(e => { console.error('[poll]', e); return null; });
      if (!msg) return ctx.fail("Impossible d'envoyer le sondage.");
      for (let n = 0; n < choices.length; n++) await msg.react(REACTIONS[n]).catch(() => {});
    }
  },
  {
    name: 'pin', description: 'Épingler un message dans le salon', category: 'messages', perms: [P.ManageMessages], mod: true, usage: '<id_message>',
    execute: async ctx => {
      if (!can(ctx, P.ManageMessages)) return deny(ctx);
      const id = ctx.args[0];
      if (!/^\d{17,20}$/.test(id || '')) return ctx.fail(`Utilisation : \`${ctx.prefix}pin <id_message>\``);
      const msg = await ctx.channel.messages.fetch(id).catch(() => null);
      if (!msg) return ctx.fail('Message introuvable dans ce salon.');
      if (msg.pinned) return ctx.fail('Ce message est déjà épinglé.');
      await msg.pin(`Épinglé par ${ctx.author.tag}`);
      return ctx.ok('Message épinglé', `Le message \`${id}\` a été épinglé.`);
    }
  },
  {
    name: 'unpin', description: 'Désépingler un message dans le salon', category: 'messages', perms: [P.ManageMessages], mod: true, usage: '<id_message>',
    execute: async ctx => {
      if (!can(ctx, P.ManageMessages)) return deny(ctx);
      const id = ctx.args[0];
      if (!/^\d{17,20}$/.test(id || '')) return ctx.fail(`Utilisation : \`${ctx.prefix}unpin <id_message>\``);
      const msg = await ctx.channel.messages.fetch(id).catch(() => null);
      if (!msg) return ctx.fail('Message introuvable dans ce salon.');
      if (!msg.pinned) return ctx.fail("Ce message n'est pas épinglé.");
      await msg.unpin(`Désépinglé par ${ctx.author.tag}`);
      return ctx.ok('Message désépinglé', `Le message \`${id}\` a été désépinglé.`);
    }
  },
  {
    name: 'topic', description: 'Modifier le sujet du salon actuel', category: 'messages', perms: [P.ManageChannels], mod: true, usage: '<texte|clear>',
    execute: async ctx => {
      if (!can(ctx, P.ManageChannels)) return deny(ctx);
      if (typeof ctx.channel.setTopic !== 'function') return ctx.fail('Ce salon ne supporte pas les sujets.');
      const raw = ctx.args.join(' ').trim();
      if (!raw) return ctx.fail(`Utilisation : \`${ctx.prefix}topic <texte>\` ou \`${ctx.prefix}topic clear\``);
      const text = ['clear', 'vider', 'aucun'].includes(raw.toLowerCase()) ? '' : raw.slice(0, 1024);
      await ctx.channel.setTopic(text || null, `Sujet modifié par ${ctx.author.tag}`);
      return ctx.ok('Sujet modifié', text ? `**Nouveau sujet :** ${text}` : 'Le sujet du salon a été effacé.');
    }
  },
  {
    name: 'rename', description: 'Renommer le salon actuel', category: 'messages', perms: [P.ManageChannels], mod: true, usage: '<nom>',
    execute: async ctx => {
      if (!can(ctx, P.ManageChannels)) return deny(ctx);
      if (typeof ctx.channel.setName !== 'function') return ctx.fail('Ce salon ne peut pas être renommé.');
      const name = ctx.args.join('-').toLowerCase().replace(/[^a-z0-9-_]/g, '').slice(0, 100);
      if (!name) return ctx.fail(`Utilisation : \`${ctx.prefix}rename <nom>\``);
      await ctx.channel.setName(name, `Renommé par ${ctx.author.tag}`);
      return ctx.ok('Salon renommé', `Le salon s'appelle maintenant **${name}**.`);
    }
  }
];
