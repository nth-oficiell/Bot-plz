const crypto = require('crypto');
const { COLORS, respond, fail, P, isBotOwner, isBotBuyer } = require('../slash-core');

const pick = arr => arr[crypto.randomInt(0, arr.length)];
const scoreOf = str => crypto.createHash('md5').update(String(str)).digest().readUInt32BE(0) % 101;

const EIGHT_BALL = [
  'Oui, absolument.', 'Non, pas maintenant.', 'C\'est certain.', 'Très probable.', 'Mes sources disent non.',
  'Sans aucun doute.', 'Ne compte pas dessus.', 'Probablement.', 'Demande plus tard.', 'Oui.', 'Non.',
  'Les signes pointent vers oui.', 'Les signes pointent vers non.', 'Impossible à prédire.', 'Fonce !'
];

const JOKES = [
  'Pourquoi les plongeurs plongent-ils en arrière ? Parce que sinon ils tombent dans le bateau.',
  'Que dit un informaticien quand il a faim ? « Je vais me faire un petit byte. »',
  'Pourquoi le livre de maths est-il triste ? Parce qu\'il a trop de problèmes.',
  'Que fait une fraise sur un cheval ? Tagada tagada.',
  'Pourquoi les moutons ne vont jamais en boîte de nuit ? Parce qu\'ils ont peur du mouton-ball.',
  'Quel est le comble pour un électricien ? De ne pas s\'en courant.',
  'Pourquoi les canards sont-ils toujours à l\'heure ? Parce qu\'ils sont dans l\'étang.',
  'Que dit un ordinateur quand il a froid ? « J\'ai le processeur gelé. »',
  'Pourquoi la mer est-elle bleue ? Parce que les poissons font « bloup ».',
  'Quel est le sport préféré des informaticiens ? Le surf sur le web.',
  'Pourquoi les développeurs préfèrent-ils la nuit ? Parce que les bugs dorment.',
  'Que boit un paresseux au petit-déjeuner ? Un café au lit.',
  'Pourquoi les abeilles ont-elles du miel ? Parce qu\'elles ont un bon buzz.',
  'Quel est le comble pour un mathématicien ? Perdre le fil de ses calculs.',
  'Pourquoi les pirates utilisent-ils toujours un ordinateur ? Pour naviguer sur Internet.'
];

const QUOTES = [
  'Le succès, c\'est tomber sept fois et se relever huit.',
  'La meilleure façon de prédire l\'avenir, c\'est de le créer.',
  'Un voyage de mille lieues commence toujours par un premier pas.',
  'Ce n\'est pas parce que les choses sont difficiles que nous n\'osons pas, c\'est parce que nous n\'osons pas qu\'elles sont difficiles.',
  'Le seul moyen de faire du bon travail, c\'est d\'aimer ce que l\'on fait.',
  'La simplicité est la sophistication suprême.',
  'Ils ne savaient pas que c\'était impossible, alors ils l\'ont fait.',
  'Le meilleur moment pour planter un arbre, c\'était il y a vingt ans. Le deuxième meilleur moment, c\'est maintenant.',
  'La créativité, c\'est l\'intelligence qui s\'amuse.',
  'Tomber n\'est pas échouer, c\'est apprendre à se relever.',
  'Fais de ton mieux jusqu\'à ce que tu saches mieux. Ensuite, quand tu sais mieux, fais mieux.',
  'Le talent gagne des matchs, mais le travail d\'équipe gagne des championnats.',
  'Une journée sans rire est une journée perdue.',
  'Le code est comme une blague : si tu dois l\'expliquer, il n\'est pas drôle.',
  'Ne remets pas à demain ce que tu peux automatiser aujourd\'hui.'
];

const RPS = { pierre: '🪨', papier: '📄', ciseaux: '✂️' };

const defs = {};

defs.coinflip = {
  name: 'coinflip',
  description: 'Lancer une pièce (pile ou face)',
  category: 'fun',
  execute: i => respond(i, {
    title: 'Pile ou face',
    body: `Résultat : **${crypto.randomInt(0, 2) ? 'Pile' : 'Face'}**`,
    color: COLORS.blue,
    ephemeral: false
  })
};

defs.dice = {
  name: 'dice',
  description: 'Lancer un dé',
  category: 'fun',
  options: b => b.addIntegerOption(o => o.setName('faces').setDescription('Nombre de faces (6 par défaut)').setMinValue(2).setMaxValue(1000)),
  execute: i => {
    const faces = Math.min(i.options.getInteger('faces') ?? 6, 1000);
    const result = crypto.randomInt(1, faces + 1);
    return respond(i, {
      title: `Dé à ${faces} faces`,
      body: `Résultat : **${result}**`,
      color: COLORS.blue,
      ephemeral: false
    });
  }
};

defs['8ball'] = {
  name: '8ball',
  description: 'Poser une question à la boule magique',
  category: 'fun',
  options: b => b.addStringOption(o => o.setName('question').setDescription('Ta question').setRequired(true).setMaxLength(300)),
  execute: i => respond(i, {
    title: 'Boule magique',
    body: `**Question :** ${i.options.getString('question').trim()}\n**Réponse :** ${pick(EIGHT_BALL)}`,
    color: COLORS.blue,
    ephemeral: false
  })
};

defs.love = {
  name: 'love',
  description: 'Calculer un pourcentage d\'amour entre deux membres',
  category: 'fun',
  options: b => b
    .addUserOption(o => o.setName('membre2').setDescription('Second membre').setRequired(true))
    .addUserOption(o => o.setName('membre1').setDescription('Premier membre (vous par défaut)')),
  execute: i => {
    const a = i.options.getUser('membre1') || i.user;
    const b = i.options.getUser('membre2');
    const score = a.id === b.id ? 100 : scoreOf([a.id, b.id].sort().join(':'));
    const filled = Math.round(score / 10);
    const bar = '█'.repeat(filled) + '░'.repeat(10 - filled);
    return respond(i, {
      title: 'Calculateur d\'amour',
      body: `**${a.username}** ❤️ **${b.username}**\n\n\`${bar}\` **${score}%**`,
      color: COLORS.red,
      ephemeral: false
    });
  }
};

defs.rate = {
  name: 'rate',
  description: 'Noter un sujet sur 100',
  category: 'fun',
  options: b => b.addStringOption(o => o.setName('sujet').setDescription('Sujet à noter').setRequired(true).setMaxLength(200)),
  execute: i => {
    const subject = i.options.getString('sujet').trim();
    const score = scoreOf(subject.toLowerCase());
    const comment = score >= 90 ? 'Incroyable !' : score >= 70 ? 'Très bien !' : score >= 50 ? 'Pas mal.' : score >= 25 ? 'Peut mieux faire.' : 'Aïe...';
    return respond(i, {
      title: 'Note',
      body: `**${subject}** : **${score}/100**\n${comment}`,
      color: COLORS.blue,
      ephemeral: false
    });
  }
};

defs.joke = {
  name: 'joke',
  description: 'Raconter une blague',
  category: 'fun',
  execute: i => respond(i, { title: 'Blague', body: pick(JOKES), color: COLORS.blue, ephemeral: false })
};

defs.rps = {
  name: 'rps',
  description: 'Jouer à pierre-papier-ciseaux contre le bot',
  category: 'fun',
  options: b => b.addStringOption(o => o.setName('choix').setDescription('Ton choix').setRequired(true).addChoices(
    { name: 'Pierre', value: 'pierre' }, { name: 'Papier', value: 'papier' }, { name: 'Ciseaux', value: 'ciseaux' }
  )),
  execute: i => {
    const user = i.options.getString('choix');
    const bot = pick(Object.keys(RPS));
    let result;
    if (user === bot) result = 'Égalité !';
    else if ((user === 'pierre' && bot === 'ciseaux') || (user === 'papier' && bot === 'pierre') || (user === 'ciseaux' && bot === 'papier')) result = 'Tu gagnes ! 🎉';
    else result = 'Le bot gagne ! 🤖';
    return respond(i, {
      title: 'Pierre-papier-ciseaux',
      body: `**Toi :** ${RPS[user]} ${user}\n**Bot :** ${RPS[bot]} ${bot}\n\n**${result}**`,
      color: COLORS.blue,
      ephemeral: false
    });
  }
};

defs.quote = {
  name: 'quote',
  description: 'Afficher une citation aléatoire',
  category: 'fun',
  execute: i => respond(i, { title: 'Citation', body: `*« ${pick(QUOTES)} »*`, color: COLORS.blue, ephemeral: false })
};

defs.loupgarou = {
  name: 'loupgarou',
  description: 'Lancer une partie de loup-garou dans ce salon (4 à 16 joueurs)',
  category: 'fun',
  options: b => b.addStringOption(o => o.setName('action').setDescription('Lancer par défaut').addChoices(
    { name: 'Lancer une partie', value: 'lancer' }, { name: 'Arrêter la partie', value: 'arreter' },
  ))
    .addIntegerOption(o => o.setName('nuit').setDescription('Durée de la nuit en secondes (60 par défaut)').setMinValue(20).setMaxValue(300))
    .addIntegerOption(o => o.setName('jour').setDescription('Durée du vote en secondes (90 par défaut)').setMinValue(30).setMaxValue(600))
    .addIntegerOption(o => o.setName('loups').setDescription('Nombre de loups (auto par défaut)').setMinValue(1).setMaxValue(5))
    .addIntegerOption(o => o.setName('joueurs').setDescription('Joueurs maximum (16 par défaut)').setMinValue(4).setMaxValue(16))
    .addBooleanOption(o => o.setName('voyante').setDescription('Avec une voyante (oui par défaut)')),
  execute: i => {
    const lg = require('../loupgarou');
    return i.options.getString('action') === 'arreter' ? lg.stop(i) : lg.start(i);
  }
};

defs.pendu = {
  name: 'pendu',
  description: 'Jouer au pendu avec tout le salon',
  category: 'fun',
  execute: i => require('../jeux').pendu(i)
};

defs.morpion = {
  name: 'morpion',
  description: 'Défier un membre au morpion',
  category: 'fun',
  options: b => b.addUserOption(o => o.setName('adversaire').setDescription('Le membre à défier').setRequired(true)),
  execute: i => require('../jeux').morpion(i)
};

defs.puissance4 = {
  name: 'puissance4',
  description: 'Défier un membre au puissance 4',
  category: 'fun',
  options: b => b.addUserOption(o => o.setName('adversaire').setDescription('Le membre à défier').setRequired(true)),
  execute: i => require('../jeux').puissance4(i)
};

defs.daily = { name: 'daily', description: 'Prendre tes pièces du jour', category: 'fun', execute: i => require('../economie').daily(i) };
defs.solde = { name: 'solde', description: 'Voir tes pièces (ou celles d’un membre)', category: 'fun',
  options: b => b.addUserOption(o => o.setName('membre').setDescription('Le membre')), execute: i => require('../economie').solde(i) };
defs.pay = { name: 'pay', description: 'Donner des pièces à un membre', category: 'fun',
  options: b => b.addUserOption(o => o.setName('membre').setDescription('Le membre').setRequired(true)).addIntegerOption(o => o.setName('montant').setDescription('Combien').setRequired(true).setMinValue(1)),
  execute: i => require('../economie').pay(i) };
defs.riches = { name: 'riches', description: 'Classement des plus riches du serveur', category: 'fun', execute: i => require('../economie').riches(i) };
defs.ecodonner = { name: 'ecodonner', description: 'Ajouter ou retirer des pièces à un membre (admins)', category: 'fun',
  options: b => b.addUserOption(o => o.setName('membre').setDescription('Le membre').setRequired(true)).addIntegerOption(o => o.setName('montant').setDescription('Négatif pour retirer').setRequired(true)),
  execute: i => require('../economie').donner(i) };
defs.boutique = { name: 'boutique', description: 'Boutique de rôles à acheter avec des pièces', category: 'fun',
  options: b => b.addStringOption(o => o.setName('action').setDescription('Que faire').addChoices({ name: 'voir', value: 'voir' }, { name: 'acheter', value: 'acheter' }, { name: 'ajouter', value: 'ajouter' }, { name: 'retirer', value: 'retirer' }))
    .addRoleOption(o => o.setName('role').setDescription('Le rôle')).addIntegerOption(o => o.setName('prix').setDescription('Prix (pour ajouter)').setMinValue(1)),
  execute: i => require('../economie').boutique(i) };

const soc = () => require('../social');
const who = (req) => b => b.addUserOption(o => o.setName('membre').setDescription('Le membre').setRequired(req));
defs.marier = { name: 'marier', description: 'Demander un membre en mariage', category: 'fun', options: who(true), execute: i => soc().marier(i) };
defs.divorcer = { name: 'divorcer', description: 'Divorcer', category: 'fun', execute: i => soc().divorcer(i) };
defs.couple = { name: 'couple', description: 'Voir avec qui un membre est marié', category: 'fun', options: who(false), execute: i => soc().couple(i) };
defs.rappel = { name: 'rappel', description: 'Te rappeler quelque chose plus tard', category: 'fun',
  options: b => b.addStringOption(o => o.setName('duree').setDescription('Ex. 10m, 2h, 3j').setRequired(true)).addStringOption(o => o.setName('texte').setDescription('De quoi te rappeler').setRequired(true)),
  execute: i => soc().rappel(i) };
defs.rappels = { name: 'rappels', description: 'Voir ou effacer tes rappels', category: 'fun',
  options: b => b.addStringOption(o => o.setName('action').setDescription('Que faire').addChoices({ name: 'voir', value: 'voir' }, { name: 'effacer', value: 'effacer' })),
  execute: i => soc().rappels(i) };

const prg = () => require('../programmes');
defs.programmer = { name: 'programmer', description: 'Programmer un message pour plus tard', category: 'fun',
  options: b => b.addStringOption(o => o.setName('quand').setDescription('Ex. 2h, 3j, 31/12 23:59').setRequired(true)).addStringOption(o => o.setName('texte').setDescription('Le message').setRequired(true)).addChannelOption(o => o.setName('salon').setDescription('Le salon (sinon ici)')),
  execute: i => prg().programmer(i) };
defs.programmes = { name: 'programmes', description: 'Voir ou annuler les messages programmés', category: 'fun',
  options: b => b.addIntegerOption(o => o.setName('annuler').setDescription('Numéro à annuler').setMinValue(1)), execute: i => prg().programmes(i) };
defs.rebours = { name: 'rebours', description: 'Lancer un compte à rebours', category: 'fun',
  options: b => b.addStringOption(o => o.setName('quand').setDescription('Ex. 31/12 23:59 ou 5j').setRequired(true)).addStringOption(o => o.setName('titre').setDescription('Le titre')).addBooleanOption(o => o.setName('everyone').setDescription('Mentionner tout le monde à la fin')),
  execute: i => prg().rebours(i) };

defs.profil = { name: 'profil', description: 'Ta carte de profil en image', category: 'fun',
  options: b => b.addUserOption(o => o.setName('membre').setDescription('Le membre')), execute: i => require('../profil').profil(i) };

defs.annonces = { name: 'annonces', description: 'Annoncer les lives Twitch et les vidéos YouTube', category: 'fun',
  options: b => b.addStringOption(o => o.setName('action').setDescription('Que faire').setRequired(true).addChoices({ name: 'twitch', value: 'twitch' }, { name: 'youtube', value: 'youtube' }, { name: 'voir', value: 'voir' }, { name: 'retirer', value: 'retirer' }))
    .addStringOption(o => o.setName('cible').setDescription('Pseudo Twitch, chaîne YouTube ou numéro à retirer')).addChannelOption(o => o.setName('salon').setDescription('Salon (sinon ici)')).addRoleOption(o => o.setName('role').setDescription('Rôle à mentionner')),
  execute: i => require('../annonces').command(i) };

defs.stats = {
  name: 'stats',
  description: 'Tes statistiques vocales (ou celles d’un membre)',
  category: 'fun',
  options: b => b.addUserOption(o => o.setName('membre').setDescription('Voir les stats d’un membre')),
  execute: i => {
    const vs = require('../voicestats');
    const target = i.options.getUser?.('membre') || i.user;
    const users = vs.totals(i.guildId);
    const mine = users[target.id] || 0;
    const ranked = Object.entries(users).filter(([, ms]) => ms > 0).sort((a, b) => b[1] - a[1]);
    const rank = ranked.findIndex(([id]) => id === target.id) + 1;
    // Le meilleur binôme vocal de la personne.
    const duos = vs.duoTotals(i.guildId);
    let best = null;
    for (const [pk, ms] of Object.entries(duos)) {
      const ids = pk.split('|');
      if (!ids.includes(target.id)) continue;
      const other = ids[0] === target.id ? ids[1] : ids[0];
      if (!best || ms > best.ms) best = { other, ms };
    }
    const lines = [
      `**Temps en vocal :** ${vs.fmt(mine)}`,
      rank > 0 ? `**Classement :** ${rank}ᵉ sur ${ranked.length}` : '**Classement :** pas encore classé',
      best ? `**Meilleur binôme :** <@${best.other}> (${vs.fmt(best.ms)} ensemble)` : null,
    ].filter(Boolean);
    return respond(i, {
      title: target.id === i.user.id ? 'Tes stats vocales' : `Stats de ${target.username}`,
      body: lines.join('\n'),
      color: COLORS.blue, ephemeral: false,
    });
  },
};

defs.live = {
  name: 'live',
  description: 'Classements en direct : salons top-voc, top-msgs et top-duos',
  category: 'fun',
  options: b => b
    .addStringOption(o => o.setName('action').setDescription('Créer par défaut').addChoices(
      { name: 'Créer les salons', value: 'creer' },
      { name: 'Arrêter', value: 'stop' },
      { name: 'Changer le fond', value: 'fond' },
      { name: 'Opacité du fond', value: 'opacite' },
    ))
    .addStringOption(o => o.setName('image').setDescription('Lien d’une image PNG, JPG ou GIF animé, ou « off » pour l’enlever'))
    .addStringOption(o => o.setName('classement').setDescription('Pour quel classement (tous par défaut)').addChoices(
      { name: 'Tous', value: 'tous' }, { name: 'Vocal', value: 'voc' }, { name: 'Messages', value: 'msgs' }, { name: 'Duos', value: 'duos' },
    ))
    .addAttachmentOption(o => o.setName('fichier').setDescription('Ou envoie directement l’image de fond (GIF accepté)'))
    .addIntegerOption(o => o.setName('opacite').setDescription('Force du fond en %, de 0 (invisible) à 100 (72 au départ)').setMinValue(0).setMaxValue(100)),
  execute: async i => {
    const allowed = isBotOwner(i.user) || isBotBuyer(i.user) || require('../permctx').isBypass() || i.member?.permissions?.has(P.Administrator);
    if (!allowed) return fail(i, "Tu n'as pas la permission d'utiliser cette commande.");
    const live = require('../live');
    const action = i.options.getString('action') || 'creer';
    if (action === 'stop') {
      live.stop(i.guildId);
      return respond(i, { title: 'Classements arrêtés', body: 'Les salons restent en place. Tu peux les supprimer, ou relancer les classements avec `live`.' });
    }
    if (action === 'fond' || action === 'opacite') {
      let link = (i.options.getString('image') || '').trim();
      let pick = i.options.getString('classement') || 'tous';
      // « +live fond voc » avec une image jointe : le mot donné est le classement.
      if (['tous', 'voc', 'msgs', 'duos'].includes(link.toLowerCase())) { pick = link.toLowerCase(); link = ''; }
      // « +live opacite 40 », ou « +live fond 40 » avec une image jointe : le nombre est l'opacité.
      let opacity = i.options.getInteger('opacite');
      const typed = /^(\d{1,3})\s*%?$/.exec(link);
      if (typed) { opacity = Number(typed[1]); link = ''; }
      const kind = pick === 'tous' ? 'all' : pick;
      if (opacity !== null && (opacity < 0 || opacity > 100)) return fail(i, 'L’opacité va de 0 (fond invisible) à 100 (image telle quelle).');
      link = link || i.options.getAttachment('fichier')?.url || '';
      if (action === 'opacite' && opacity === null) return fail(i, 'Donne une opacité de 0 à 100, par exemple `live opacite 50`.');
      if (opacity !== null && !link) {
        live.setOpacity(i.guildId, kind, opacity);
        return respond(i, { title: `Opacité du fond : ${opacity} %`, body: 'Tu le verras sur les images dans les 30 secondes.' });
      }
      const off = link.toLowerCase() === 'off';
      if (!off && !/^https:\/\/\S+$/i.test(link)) return fail(i, 'Joins une image PNG, JPG ou un GIF animé, donne son lien https, ou écris `off` pour enlever le fond.');
      await i.deferReply();
      const r = await live.setBg(i.guildId, kind, off ? '' : link);
      if (!r.ok) return fail(i, r.error);
      if (opacity !== null) live.setOpacity(i.guildId, kind, opacity);
      return respond(i, { title: off ? 'Fond enlevé' : 'Fond changé', body: 'Tu le verras sur les images dans les 30 secondes.' });
    }
    await i.deferReply();
    const r = await live.create(i.guild);
    if (!r.ok) return fail(i, r.error);
    return respond(i, {
      title: 'Classements en direct',
      body: `${r.channels.map(id => `<#${id}>`).join('\n')}\n\nLes images se mettent à jour toutes les 30 secondes.\nPour changer le fond : \`live fond\` avec une image ou un GIF joint\nPour régler sa force : \`live opacite 50\`${live.imageAvailable() ? '' : '\n\nLe module `pureimage` n’est pas installé : les classements s’affichent en texte.'}`,
    });
  },
};

// Renommer un membre en « chien de <pseudo> », et les rôles autorisés.
const dog = () => require('../dog');
defs.dog = {
  name: 'dog',
  description: 'Renommer un membre en « pseudo ( 🐕‍🦺 de <ton pseudo> ) »',
  category: 'fun',
  options: b => b.addUserOption(o => o.setName('membre').setDescription('Le membre à renommer').setRequired(true)),
  execute: i => dog().rename(i)
};
defs.undog = {
  name: 'undog',
  description: 'Remettre le pseudo d’avant un +dog',
  category: 'fun',
  options: b => b.addUserOption(o => o.setName('membre').setDescription('Le membre concerné').setRequired(true)),
  execute: i => dog().undo(i)
};
defs.dogrole = {
  name: 'dogrole',
  description: 'Choisir les rôles qui peuvent utiliser +dog et +undog',
  category: 'fun',
  prefixOnly: true,
  perms: P.ManageRoles,
  options: b => b
    .addStringOption(o => o.setName('action').setDescription('Que faire (lister par défaut)').addChoices(
      { name: 'Ajouter un rôle', value: 'add' },
      { name: 'Retirer un rôle', value: 'remove' },
      { name: 'Tout vider', value: 'clear' },
      { name: 'Lister les rôles', value: 'list' }
    ))
    .addRoleOption(o => o.setName('role').setDescription('Le rôle concerné')),
  execute: i => dog().roles(i)
};

module.exports = defs;
