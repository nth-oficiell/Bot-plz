const { PermissionFlagsBits: P, ChannelType } = require('discord.js');
const {
  COLORS, payload, ok, fail, hasPerm, parseHex, validUrl
} = require('../slash-core');

const can = (i, perm) => hasPerm(i.member, i.user, [perm]);
const deny = i => fail(i, "Tu n'as pas la permission d'utiliser cette commande.");
const REACTIONS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣'];

const defs = {};

defs.say = {
  name: 'say',
  description: 'Envoyer un message du bot dans un salon',
  category: 'messages',
  perms: P.ManageMessages,
  options: b => b
    .addStringOption(o => o.setName('message').setDescription('Message à envoyer').setRequired(true).setMaxLength(1500))
    .addChannelOption(o => o.setName('salon').setDescription('Salon (celui-ci par défaut)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
  execute: async i => {
    if (!can(i, P.ManageMessages)) return deny(i);
    const message = i.options.getString('message').trim();
    if (!message) return fail(i, 'Message vide.');
    const ch = i.options.getChannel('salon') || i.channel;
    try {
      await ch.send(payload({ body: message, color: COLORS.blue, footer: `Envoyé par ${i.user.tag}` }));
    } catch (e) {
      return fail(i, `Impossible d'envoyer le message : ${e.message}`);
    }
    return ok(i, 'Message envoyé', `Le message a été envoyé dans <#${ch.id}>.`);
  }
};

defs.embed = {
  name: 'embed',
  description: 'Envoyer un container embed personnalisé dans un salon',
  category: 'messages',
  perms: P.ManageMessages,
  options: b => b
    .addStringOption(o => o.setName('titre').setDescription('Titre du message').setRequired(true).setMaxLength(100))
    .addStringOption(o => o.setName('description').setDescription('Contenu du message').setRequired(true).setMaxLength(2000))
    .addChannelOption(o => o.setName('salon').setDescription('Salon (celui-ci par défaut)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addStringOption(o => o.setName('couleur').setDescription('Couleur hexadécimale (ex: #5865F2)').setMaxLength(7))
    .addStringOption(o => o.setName('image').setDescription('URL de l\'image').setMaxLength(500)),
  execute: async i => {
    if (!can(i, P.ManageMessages)) return deny(i);
    const rawColor = i.options.getString('couleur');
    const color = rawColor ? parseHex(rawColor) : COLORS.blue;
    if (rawColor && color === null) return fail(i, 'Couleur invalide. Exemple : `#5865F2`.');
    const rawImage = i.options.getString('image');
    const image = rawImage ? validUrl(rawImage) : null;
    if (rawImage && !image) return fail(i, 'Lien d\'image invalide.');
    const ch = i.options.getChannel('salon') || i.channel;
    try {
      await ch.send(payload({
        title: i.options.getString('titre').trim(),
        body: i.options.getString('description').trim(),
        color,
        image,
        footer: `Par ${i.user.tag}`
      }));
    } catch (e) {
      return fail(i, `Impossible d'envoyer le message : ${e.message}`);
    }
    return ok(i, 'Container envoyé', `Le message a été envoyé dans <#${ch.id}>.`);
  }
};

defs.annonce = {
  name: 'annonce',
  description: 'Envoyer une annonce dans un salon',
  category: 'messages',
  perms: P.ManageGuild,
  options: b => b
    .addStringOption(o => o.setName('message').setDescription('Contenu de l\'annonce').setRequired(true).setMaxLength(1500))
    .addStringOption(o => o.setName('titre').setDescription('Titre de l\'annonce').setMaxLength(100))
    .addChannelOption(o => o.setName('salon').setDescription('Salon (celui-ci par défaut)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addBooleanOption(o => o.setName('mentionner').setDescription('Mentionner @everyone')),
  execute: async i => {
    if (!can(i, P.ManageGuild)) return deny(i);
    const ch = i.options.getChannel('salon') || i.channel;
    const mentionner = !!i.options.getBoolean('mentionner');
    const message = i.options.getString('message').trim();
    const title = (i.options.getString('titre') || '').trim() || 'Annonce';
    try {
      await ch.send({
        ...payload({
          title,
          body: message,
          color: COLORS.blue,
          footer: `Annonce de ${i.guild.name}`
        }),
        allowedMentions: mentionner ? { parse: ['everyone'] } : { parse: [] }
      });
    } catch (e) {
      return fail(i, `Impossible d'envoyer l'annonce : ${e.message}`);
    }
    return ok(i, 'Annonce envoyée', `L'annonce a été envoyée dans <#${ch.id}>.`);
  }
};

defs.poll = {
  name: 'poll',
  description: 'Créer un sondage avec réactions',
  category: 'messages',
  options: b => b
    .addStringOption(o => o.setName('question').setDescription('Question du sondage').setRequired(true).setMaxLength(200))
    .addStringOption(o => o.setName('choix').setDescription('Choix séparés par | (2 à 5)').setRequired(true).setMaxLength(500)),
  execute: async i => {
    const question = i.options.getString('question').trim();
    const choices = i.options.getString('choix').split('|').map(s => s.trim()).filter(Boolean);
    if (choices.length < 2 || choices.length > 5) return fail(i, 'Il faut entre 2 et 5 choix, séparés par `|`.');
    await i.reply(payload({
      title: 'Sondage',
      body: `**${question}**\n\n${choices.map((c, n) => `${REACTIONS[n]} ${c}`).join('\n')}`,
      color: COLORS.blue,
      footer: `Sondage de ${i.user.tag}`
    }));
    const msg = await i.fetchReply().catch(() => null);
    if (msg) {
      for (let n = 0; n < choices.length; n++) await msg.react(REACTIONS[n]).catch(() => {});
    }
  }
};

defs.pin = {
  name: 'pin',
  description: 'Épingler un message dans le salon',
  category: 'messages',
  perms: P.ManageMessages,
  options: b => b.addStringOption(o => o.setName('message_id').setDescription('Identifiant du message').setRequired(true).setMaxLength(25)),
  execute: async i => {
    if (!can(i, P.ManageMessages)) return deny(i);
    const id = i.options.getString('message_id').trim();
    const msg = await i.channel.messages.fetch(id).catch(() => null);
    if (!msg) return fail(i, 'Message introuvable dans ce salon.');
    if (msg.pinned) return fail(i, 'Ce message est déjà épinglé.');
    await msg.pin(`Épinglé par ${i.user.tag}`);
    return ok(i, 'Message épinglé', `Le message \`${id}\` a été épinglé.`);
  }
};

defs.unpin = {
  name: 'unpin',
  description: 'Désépingler un message dans le salon',
  category: 'messages',
  perms: P.ManageMessages,
  options: b => b.addStringOption(o => o.setName('message_id').setDescription('Identifiant du message').setRequired(true).setMaxLength(25)),
  execute: async i => {
    if (!can(i, P.ManageMessages)) return deny(i);
    const id = i.options.getString('message_id').trim();
    const msg = await i.channel.messages.fetch(id).catch(() => null);
    if (!msg) return fail(i, 'Message introuvable dans ce salon.');
    if (!msg.pinned) return fail(i, 'Ce message n\'est pas épinglé.');
    await msg.unpin(`Désépinglé par ${i.user.tag}`);
    return ok(i, 'Message désépinglé', `Le message \`${id}\` a été désépinglé.`);
  }
};

defs.topic = {
  name: 'topic',
  description: 'Modifier le sujet du salon actuel',
  category: 'messages',
  perms: P.ManageChannels,
  options: b => b.addStringOption(o => o.setName('texte').setDescription('Nouveau sujet (vide pour effacer)').setMaxLength(1024)),
  execute: async i => {
    if (!can(i, P.ManageChannels)) return deny(i);
    if (typeof i.channel.setTopic !== 'function') return fail(i, 'Ce salon ne supporte pas les sujets.');
    const text = (i.options.getString('texte') || '').trim();
    await i.channel.setTopic(text || null, `Sujet modifié par ${i.user.tag}`);
    return ok(i, 'Sujet modifié', text ? `**Nouveau sujet :** ${text}` : 'Le sujet du salon a été effacé.');
  }
};

defs.rename = {
  name: 'rename',
  description: 'Renommer le salon actuel',
  category: 'messages',
  perms: P.ManageChannels,
  options: b => b.addStringOption(o => o.setName('nom').setDescription('Nouveau nom du salon').setRequired(true).setMaxLength(100)),
  execute: async i => {
    if (!can(i, P.ManageChannels)) return deny(i);
    if (typeof i.channel.setName !== 'function') return fail(i, 'Ce salon ne peut pas être renommé.');
    const name = i.options.getString('nom').trim();
    if (!name) return fail(i, 'Nom invalide.');
    await i.channel.setName(name, `Renommé par ${i.user.tag}`);
    return ok(i, 'Salon renommé', `Le salon s'appelle maintenant **${name}**.`);
  }
};

module.exports = defs;
