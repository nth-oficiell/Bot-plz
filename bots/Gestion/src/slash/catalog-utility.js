const crypto = require('crypto');
const { PermissionFlagsBits: P, ChannelType } = require('discord.js');
const {
  COLORS, respond, ok, fail, note, hasPerm,
  parseDuration, fmtDuration, parseHex, validUrl, parseDateInput
} = require('../slash-core');
const { payload } = require('../slash-core');

const can = (i, perm) => hasPerm(i.member, i.user, [perm]);
const deny = i => fail(i, "Tu n'as pas la permission d'utiliser cette commande.");

function evaluateExpression(raw) {
  const s = String(raw || '').replace(/\s+/g, '').replace(/,/g, '.');
  if (!s || s.length > 100 || !/^[0-9+\-*/%^().]+$/.test(s)) throw new Error('Expression invalide (nombres, + - * / % ^ et parenthèses uniquement).');
  let pos = 0;
  const peek = () => s[pos];
  const parseExpr = () => {
    let v = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = s[pos++];
      const r = parseTerm();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  };
  const parseTerm = () => {
    let v = parsePower();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = s[pos++];
      const r = parsePower();
      if ((op === '/' || op === '%') && r === 0) throw new Error('Division par zéro impossible.');
      v = op === '*' ? v * r : op === '/' ? v / r : v % r;
    }
    return v;
  };
  const parsePower = () => {
    let v = parseUnary();
    if (peek() === '^') {
      pos++;
      v = Math.pow(v, parsePower());
    }
    return v;
  };
  const parseUnary = () => {
    if (peek() === '+') { pos++; return parseUnary(); }
    if (peek() === '-') { pos++; return -parseUnary(); }
    return parsePrimary();
  };
  const parsePrimary = () => {
    if (peek() === '(') {
      pos++;
      const v = parseExpr();
      if (peek() !== ')') throw new Error('Parenthèses invalides.');
      pos++;
      return v;
    }
    const m = /^\d+(\.\d+)?/.exec(s.slice(pos));
    if (!m) throw new Error('Expression invalide.');
    pos += m[0].length;
    return Number(m[0]);
  };
  const result = parseExpr();
  if (pos !== s.length) throw new Error('Expression invalide.');
  if (!Number.isFinite(result)) throw new Error('Résultat invalide.');
  return result;
}

const defs = {};

defs.calc = {
  name: 'calc',
  description: 'Calculer une expression mathématique',
  category: 'utility',
  options: b => b.addStringOption(o => o.setName('expression').setDescription('Exemple : (2+3)*4').setRequired(true).setMaxLength(100)),
  execute: i => {
    try {
      const raw = i.options.getString('expression');
      const result = evaluateExpression(raw);
      const display = Number.isInteger(result) ? String(result) : String(Number(result.toFixed(10)));
      return note(i, 'Calculatrice', `**Expression :** \`${raw}\`\n**Résultat :** \`${display}\``);
    } catch (e) {
      return fail(i, e.message);
    }
  }
};

defs.timestamp = {
  name: 'timestamp',
  description: 'Convertir une date en timestamp Discord',
  category: 'utility',
  options: b => b
    .addStringOption(o => o.setName('date').setDescription('Date (ex: 31/12/2026 18:00 ou 2026-12-31T18:00)').setRequired(true).setMaxLength(60))
    .addStringOption(o => o.setName('format').setDescription('Format d\'affichage').addChoices(
      { name: 'Date et heure (F)', value: 'F' }, { name: 'Date (D)', value: 'D' }, { name: 'Heure (t)', value: 't' },
      { name: 'Date courte (d)', value: 'd' }, { name: 'Date longue (f)', value: 'f' }, { name: 'Relatif (R)', value: 'R' }
    )),
  execute: i => {
    const d = parseDateInput(i.options.getString('date'));
    if (!d || Number.isNaN(d.getTime())) return fail(i, 'Date invalide. Exemples : `31/12/2026 18:00` ou `2026-12-31T18:00`.');
    const sec = Math.floor(d.getTime() / 1000);
    const fmt = i.options.getString('format') || 'F';
    return note(i, 'Timestamp Discord', `**Code :** \`<t:${sec}:${fmt}>\`\n**Aperçu :** <t:${sec}:${fmt}>\n**Date :** ${d.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}`);
  }
};

defs.remind = {
  name: 'remind',
  description: 'Recevoir un rappel dans un délai donné',
  category: 'utility',
  options: b => b
    .addStringOption(o => o.setName('duree').setDescription('Durée (ex: 10m, 2h, 1j, max 7j)').setRequired(true).setMaxLength(20))
    .addStringOption(o => o.setName('texte').setDescription('Texte du rappel').setRequired(true).setMaxLength(500)),
  execute: i => {
    const ms = parseDuration(i.options.getString('duree'));
    if (!ms || ms < 1000) return fail(i, 'Durée invalide. Exemples : `10m`, `2h`, `1j`.');
    if (ms > 7 * 24 * 60 * 60 * 1000) return fail(i, 'La durée maximale d\'un rappel est de 7 jours.');
    const texte = i.options.getString('texte').trim();
    setTimeout(async () => {
      const reminder = payload({ title: 'Rappel', body: texte, color: COLORS.blue, footer: 'Rappel programmé' });
      try {
        await i.user.send(reminder);
      } catch {
        const fallback = payload({ title: 'Rappel', body: `<@${i.user.id}> ${texte}`, color: COLORS.blue });
        await i.channel.send({ ...fallback, allowedMentions: { users: [i.user.id] } }).catch(() => {});
      }
    }, ms);
    return ok(i, 'Rappel programmé', `Je te rappellerai dans \`${fmtDuration(ms)}\`.\n**Texte :** ${texte}`);
  }
};

defs.hash = {
  name: 'hash',
  description: 'Calculer l\'empreinte d\'un texte',
  category: 'utility',
  options: b => b
    .addStringOption(o => o.setName('texte').setDescription('Texte à hasher').setRequired(true).setMaxLength(2000))
    .addStringOption(o => o.setName('algorithme').setDescription('Algorithme').addChoices(
      { name: 'SHA-256', value: 'sha256' }, { name: 'SHA-1', value: 'sha1' }, { name: 'MD5', value: 'md5' }
    )),
  execute: i => {
    const algo = i.options.getString('algorithme') || 'sha256';
    const text = i.options.getString('texte');
    const digest = crypto.createHash(algo).update(text, 'utf8').digest('hex');
    return note(i, 'Empreinte', `**Algorithme :** \`${algo}\`\n**Résultat :**\n\`\`\`${digest}\`\`\``);
  }
};

defs.base64 = {
  name: 'base64',
  description: 'Encoder ou décoder du texte en Base64',
  category: 'utility',
  options: b => b
    .addStringOption(o => o.setName('action').setDescription('Action').setRequired(true).addChoices(
      { name: 'Encoder', value: 'encode' }, { name: 'Décoder', value: 'decode' }
    ))
    .addStringOption(o => o.setName('texte').setDescription('Texte à traiter').setRequired(true).setMaxLength(1500)),
  execute: i => {
    const action = i.options.getString('action');
    const text = i.options.getString('texte');
    try {
      if (action === 'encode') {
        const out = Buffer.from(text, 'utf8').toString('base64');
        return note(i, 'Base64', `**Résultat :**\n\`\`\`${out}\`\`\``);
      }
      const cleaned = text.replace(/\s+/g, '');
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned) || cleaned.length % 4 !== 0) throw new Error('Base64 invalide.');
      const out = Buffer.from(cleaned, 'base64').toString('utf8');
      return note(i, 'Base64', `**Résultat :**\n\`\`\`${out}\`\`\``);
    } catch (e) {
      return fail(i, `Décodage impossible : ${e.message}`);
    }
  }
};

defs.random = {
  name: 'random',
  description: 'Tirer un nombre aléatoire entre un minimum et un maximum',
  category: 'utility',
  options: b => b
    .addIntegerOption(o => o.setName('maximum').setDescription('Valeur maximale').setRequired(true).setMinValue(-1000000000).setMaxValue(1000000000))
    .addIntegerOption(o => o.setName('minimum').setDescription('Valeur minimale (0 par défaut)').setMinValue(-1000000000).setMaxValue(1000000000)),
  execute: i => {
    const max = i.options.getInteger('maximum');
    const min = i.options.getInteger('minimum') ?? 0;
    if (min > max) return fail(i, 'Le minimum doit être inférieur ou égal au maximum.');
    const n = crypto.randomInt(min, max + 1);
    return note(i, 'Nombre aléatoire', `Entre \`${min}\` et \`${max}\` : **${n}**`);
  }
};

defs.choose = {
  name: 'choose',
  description: 'Choisir une option au hasard parmi plusieurs',
  category: 'utility',
  options: b => b.addStringOption(o => o.setName('options').setDescription('Options séparées par |').setRequired(true).setMaxLength(500)),
  execute: i => {
    const options = i.options.getString('options').split('|').map(s => s.trim()).filter(Boolean);
    if (options.length < 2) return fail(i, 'Il faut au moins deux options séparées par `|`.');
    const pick = options[crypto.randomInt(0, options.length)];
    return note(i, 'Choix aléatoire', `**Options :** ${options.join(' · ')}\n**Résultat :** **${pick}**`);
  }
};

defs.password = {
  name: 'password',
  description: 'Générer un mot de passe aléatoire',
  category: 'utility',
  options: b => b.addIntegerOption(o => o.setName('longueur').setDescription('Longueur (8 à 64, 16 par défaut)').setMinValue(8).setMaxValue(64)),
  execute: i => {
    const len = i.options.getInteger('longueur') ?? 16;
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%?*-_';
    let out = '';
    for (let n = 0; n < len; n++) out += chars[crypto.randomInt(0, chars.length)];
    return note(i, 'Mot de passe généré', `\`\`\`${out}\`\`\`\n-# Ce message est privé.`);
  }
};

defs.servericon = {
  name: 'servericon',
  description: 'Afficher l\'icône du serveur',
  category: 'utility',
  execute: i => {
    const url = i.guild.iconURL({ size: 1024 });
    if (!url) return fail(i, 'Ce serveur n\'a pas d\'icône.');
    return respond(i, { title: 'Icône du serveur', body: `[Lien direct](${url})`, image: url, color: COLORS.blue, ephemeral: false });
  }
};

defs.serverbanner = {
  name: 'serverbanner',
  description: 'Afficher la bannière du serveur',
  category: 'utility',
  execute: i => {
    const url = i.guild.bannerURL({ size: 1024 });
    if (!url) return fail(i, 'Ce serveur n\'a pas de bannière.');
    return respond(i, { title: 'Bannière du serveur', body: `[Lien direct](${url})`, image: url, color: COLORS.blue, ephemeral: false });
  }
};

defs.createchannel = {
  name: 'createchannel',
  description: 'Créer un salon dans le serveur',
  category: 'utility',
  perms: P.ManageChannels,
  options: b => b
    .addStringOption(o => o.setName('nom').setDescription('Nom du salon').setRequired(true).setMaxLength(100))
    .addStringOption(o => o.setName('type').setDescription('Type de salon').addChoices(
      { name: 'Textuel', value: 'text' }, { name: 'Vocal', value: 'voice' }, { name: 'Catégorie', value: 'category' }
    )),
  execute: async i => {
    if (!can(i, P.ManageChannels)) return deny(i);
    const name = i.options.getString('nom').trim();
    const type = i.options.getString('type') || 'text';
    const chType = type === 'voice' ? ChannelType.GuildVoice : type === 'category' ? ChannelType.GuildCategory : ChannelType.GuildText;
    const ch = await i.guild.channels.create({ name, type: chType, reason: `Créé par ${i.user.tag}` });
    return ok(i, 'Salon créé', `Le salon <#${ch.id}> a été créé.`);
  }
};

defs.deletechannel = {
  name: 'deletechannel',
  description: 'Supprimer un salon du serveur',
  category: 'utility',
  perms: P.ManageChannels,
  options: b => b.addChannelOption(o => o.setName('salon').setDescription('Salon à supprimer (celui-ci par défaut)')),
  execute: async i => {
    if (!can(i, P.ManageChannels)) return deny(i);
    const ch = i.options.getChannel('salon') || i.channel;
    const current = ch.id === i.channelId;
    if (!current) await ch.delete(`Supprimé par ${i.user.tag}`);
    await ok(i, 'Salon supprimé', `Le salon **${ch.name}** a été supprimé.`);
    if (current) setTimeout(() => ch.delete(`Supprimé par ${i.user.tag}`).catch(() => {}), 1200);
  }
};

defs.createrole = {
  name: 'createrole',
  description: 'Créer un rôle dans le serveur',
  category: 'utility',
  perms: P.ManageRoles,
  options: b => b
    .addStringOption(o => o.setName('nom').setDescription('Nom du rôle').setRequired(true).setMaxLength(100))
    .addStringOption(o => o.setName('couleur').setDescription('Couleur hexadécimale (ex: #5865F2)').setMaxLength(7)),
  execute: async i => {
    if (!can(i, P.ManageRoles)) return deny(i);
    const name = i.options.getString('nom').trim();
    const rawColor = i.options.getString('couleur');
    const color = rawColor ? parseHex(rawColor) : 0;
    if (rawColor && color === null) return fail(i, 'Couleur invalide. Exemple : `#5865F2`.');
    const role = await i.guild.roles.create({ name, color, reason: `Créé par ${i.user.tag}` });
    return ok(i, 'Rôle créé', `Le rôle <@&${role.id}> a été créé.`);
  }
};

defs.deleterole = {
  name: 'deleterole',
  description: 'Supprimer un rôle du serveur',
  category: 'utility',
  perms: P.ManageRoles,
  options: b => b.addRoleOption(o => o.setName('role').setDescription('Rôle à supprimer').setRequired(true)),
  execute: async i => {
    if (!can(i, P.ManageRoles)) return deny(i);
    const role = i.options.getRole('role');
    if (!role || role.id === i.guild.id) return fail(i, 'Ce rôle ne peut pas être supprimé.');
    if (role.managed) return fail(i, 'Ce rôle est géré par une intégration.');
    if (!role.editable) return fail(i, 'Ce rôle est au-dessus de mon rôle le plus haut.');
    const name = role.name;
    await role.delete(`Supprimé par ${i.user.tag}`);
    return ok(i, 'Rôle supprimé', `Le rôle **${name}** a été supprimé.`);
  }
};

defs.rolecolor = {
  name: 'rolecolor',
  description: 'Changer la couleur d\'un rôle',
  category: 'utility',
  perms: P.ManageRoles,
  options: b => b
    .addRoleOption(o => o.setName('role').setDescription('Rôle à modifier').setRequired(true))
    .addStringOption(o => o.setName('couleur').setDescription('Couleur hexadécimale ou "aucune"').setRequired(true).setMaxLength(10)),
  execute: async i => {
    if (!can(i, P.ManageRoles)) return deny(i);
    const role = i.options.getRole('role');
    if (!role || role.id === i.guild.id) return fail(i, 'Ce rôle ne peut pas être modifié.');
    if (!role.editable) return fail(i, 'Ce rôle est au-dessus de mon rôle le plus haut.');
    const raw = i.options.getString('couleur').trim();
    let color;
    if (/^(aucune|none|default|0)$/i.test(raw)) color = 0;
    else {
      color = parseHex(raw);
      if (color === null) return fail(i, 'Couleur invalide. Exemple : `#5865F2` ou `aucune`.');
    }
    await role.setColor(color, `Couleur modifiée par ${i.user.tag}`);
    return ok(i, 'Couleur du rôle modifiée', `<@&${role.id}> a maintenant la couleur \`${raw}\`.`);
  }
};

defs.rolename = {
  name: 'rolename',
  description: 'Renommer un rôle',
  category: 'utility',
  perms: P.ManageRoles,
  options: b => b
    .addRoleOption(o => o.setName('role').setDescription('Rôle à renommer').setRequired(true))
    .addStringOption(o => o.setName('nom').setDescription('Nouveau nom').setRequired(true).setMaxLength(100)),
  execute: async i => {
    if (!can(i, P.ManageRoles)) return deny(i);
    const role = i.options.getRole('role');
    if (!role || role.id === i.guild.id) return fail(i, 'Ce rôle ne peut pas être modifié.');
    if (role.managed) return fail(i, 'Ce rôle est géré par une intégration.');
    if (!role.editable) return fail(i, 'Ce rôle est au-dessus de mon rôle le plus haut.');
    const name = i.options.getString('nom').trim();
    if (!name) return fail(i, 'Nom invalide.');
    await role.setName(name, `Renommé par ${i.user.tag}`);
    return ok(i, 'Rôle renommé', `Le rôle s'appelle maintenant **${name}**.`);
  }
};

defs.finduser = {
  name: 'finduser',
  description: 'Rechercher un membre du serveur par son nom',
  category: 'utility',
  options: b => b.addStringOption(o => o.setName('recherche').setDescription('Nom ou pseudo à rechercher').setRequired(true).setMaxLength(50)),
  execute: async i => {
    const q = i.options.getString('recherche').trim().toLowerCase();
    if (!q) return fail(i, 'Recherche vide.');
    let members = [];
    try {
      const res = await i.guild.members.fetch({ query: q, limit: 20 });
      members = [...res.values()];
    } catch {
      members = [...i.guild.members.cache.filter(m => `${m.user.username} ${m.displayName} ${m.id}`.toLowerCase().includes(q)).values()].slice(0, 20);
    }
    if (!members.length) return note(i, 'Recherche de membres', `Aucun membre trouvé pour \`${q}\`.`);
    return note(i, `Membres trouvés (${members.length})`, members.slice(0, 20).map(m => `- <@${m.id}> · \`${m.user.tag}\` · ${m.displayName}`).join('\n'));
  }
};

defs.ids = {
  name: 'ids',
  description: 'Afficher les identifiants du serveur et des éléments choisis',
  category: 'utility',
  options: b => b
    .addUserOption(o => o.setName('membre').setDescription('Membre'))
    .addRoleOption(o => o.setName('role').setDescription('Rôle'))
    .addChannelOption(o => o.setName('salon').setDescription('Salon')),
  execute: i => {
    const user = i.options.getUser('membre');
    const role = i.options.getRole('role');
    const channel = i.options.getChannel('salon');
    return note(i, 'Identifiants', [
      `**Serveur :** \`${i.guildId}\``,
      `**Salon actuel :** \`${i.channelId}\``,
      `**Auteur :** <@${i.user.id}> · \`${i.user.id}\``,
      user ? `**Membre :** <@${user.id}> · \`${user.id}\`` : null,
      role ? `**Rôle :** <@&${role.id}> · \`${role.id}\`` : null,
      channel ? `**Salon :** <#${channel.id}> · \`${channel.id}\`` : null
    ].filter(Boolean).join('\n'));
  }
};

defs.perms = {
  name: 'perms',
  description: 'Afficher les permissions principales d\'un membre',
  category: 'utility',
  options: b => b.addUserOption(o => o.setName('membre').setDescription('Membre (vous par défaut)')),
  execute: async i => {
    const user = i.options.getUser('membre') || i.user;
    const member = await i.guild.members.fetch(user.id).catch(() => null);
    if (!member) return fail(i, 'Ce membre n\'est pas sur le serveur.');
    const list = [
      ['Administrateur', P.Administrator],
      ['Gérer le serveur', P.ManageGuild],
      ['Gérer les rôles', P.ManageRoles],
      ['Gérer les salons', P.ManageChannels],
      ['Gérer les messages', P.ManageMessages],
      ['Gérer les pseudos', P.ManageNicknames],
      ['Expulser des membres', P.KickMembers],
      ['Bannir des membres', P.BanMembers],
      ['Exclure temporairement', P.ModerateMembers],
      ['Déplacer des membres', P.MoveMembers],
      ['Rendre sourd', P.DeafenMembers],
      ['Mentionner @everyone', P.MentionEveryone],
      ['Gérer les webhooks', P.ManageWebhooks]
    ];
    const lines = list.map(([label, perm]) => `${member.permissions.has(perm) ? '✅' : '❌'} ${label}`);
    return note(i, `Permissions de ${user.username}`, lines.join('\n'));
  }
};

module.exports = defs;
