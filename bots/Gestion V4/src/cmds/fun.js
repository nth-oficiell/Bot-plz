const crypto = require('crypto');
const { parseId, resolveUser } = require('../core');

const pick = arr => arr[crypto.randomInt(0, arr.length)];
const scoreOf = str => crypto.createHash('md5').update(String(str)).digest().readUInt32BE(0) % 101;

const EIGHT_BALL = [
  'Oui, absolument.', 'Non, pas maintenant.', "C'est certain.", 'Très probable.', 'Mes sources disent non.',
  'Sans aucun doute.', 'Ne compte pas dessus.', 'Probablement.', 'Demande plus tard.', 'Oui.', 'Non.',
  'Les signes pointent vers oui.', 'Les signes pointent vers non.', 'Impossible à prédire.', 'Fonce !'
];

const JOKES = [
  'Pourquoi les plongeurs plongent-ils en arrière ? Parce que sinon ils tombent dans le bateau.',
  'Que dit un informaticien quand il a faim ? « Je vais me faire un petit byte. »',
  "Pourquoi le livre de maths est-il triste ? Parce qu'il a trop de problèmes.",
  'Que fait une fraise sur un cheval ? Tagada tagada.',
  "Pourquoi les moutons ne vont jamais en boîte de nuit ? Parce qu'ils ont peur du mouton-ball.",
  "Quel est le comble pour un électricien ? De ne pas s'en courant.",
  "Pourquoi les canards sont-ils toujours à l'heure ? Parce qu'ils sont dans l'étang.",
  "Que dit un ordinateur quand il a froid ? « J'ai le processeur gelé. »",
  'Pourquoi la mer est-elle bleue ? Parce que les poissons font « bloup ».',
  "Quel est le sport préféré des informaticiens ? Le surf sur le web.",
  'Pourquoi les développeurs préfèrent-ils la nuit ? Parce que les bugs dorment.',
  'Que boit un paresseux au petit-déjeuner ? Un café au lit.',
  "Pourquoi les abeilles ont-elles du miel ? Parce qu'elles ont un bon buzz.",
  "Quel est le comble pour un mathématicien ? Perdre le fil de ses calculs.",
  'Pourquoi les pirates utilisent-ils toujours un ordinateur ? Pour naviguer sur Internet.'
];

const QUOTES = [
  "Le succès, c'est tomber sept fois et se relever huit.",
  "La meilleure façon de prédire l'avenir, c'est de le créer.",
  'Un voyage de mille lieues commence toujours par un premier pas.',
  "Ce n'est pas parce que les choses sont difficiles que nous n'osons pas, c'est parce que nous n'osons pas qu'elles sont difficiles.",
  "Le seul moyen de faire du bon travail, c'est d'aimer ce que l'on fait.",
  'La simplicité est la sophistication suprême.',
  "Ils ne savaient pas que c'était impossible, alors ils l'ont fait.",
  "Le meilleur moment pour planter un arbre, c'était il y a vingt ans. Le deuxième meilleur moment, c'est maintenant.",
  "La créativité, c'est l'intelligence qui s'amuse.",
  "Tomber n'est pas échouer, c'est apprendre à se relever.",
  "Fais de ton mieux jusqu'à ce que tu saches mieux. Ensuite, quand tu sais mieux, fais mieux.",
  "Le talent gagne des matchs, mais le travail d'équipe gagne des championnats.",
  'Une journée sans rire est une journée perdue.',
  "Le code est comme une blague : si tu dois l'expliquer, il n'est pas drôle.",
  "Ne remets pas à demain ce que tu peux automatiser aujourd'hui."
];

const RPS = ['pierre', 'papier', 'ciseaux'];
const RPS_ALIASES = { pierre: 'pierre', caillou: 'pierre', papier: 'papier', feuille: 'papier', ciseaux: 'ciseaux', ciseau: 'ciseaux' };

async function userFromArg(ctx, arg) {
  if (!arg) return null;
  const id = parseId(arg);
  if (!id) return null;
  return await resolveUser(ctx.client, id).catch(() => null);
}

module.exports = [
  {
    name: 'coinflip', description: 'Lancer une pièce (pile ou face)', category: 'fun',
    execute: ctx => ctx.note('Pile ou face', `Résultat : **${crypto.randomInt(0, 2) ? 'Pile' : 'Face'}**`)
  },
  {
    name: 'dice', description: 'Lancer un dé', category: 'fun', usage: '[faces]',
    execute: ctx => {
      const faces = ctx.args[0] === undefined ? 6 : Number(ctx.args[0]);
      if (!Number.isInteger(faces) || faces < 2 || faces > 1000) return ctx.fail('Utilisation : `+dice [faces entre 2 et 1000]` (6 par défaut).');
      return ctx.note(`Dé à ${faces} faces`, `Résultat : **${crypto.randomInt(1, faces + 1)}**`);
    }
  },
  {
    name: '8ball', description: 'Poser une question à la boule magique', category: 'fun', usage: '<question>',
    execute: ctx => {
      const question = ctx.args.join(' ').trim().slice(0, 300);
      if (!question) return ctx.fail('Utilisation : `+8ball <question>`');
      return ctx.note('Boule magique', `**Question :** ${question}\n**Réponse :** ${pick(EIGHT_BALL)}`);
    }
  },
  {
    name: 'love', description: "Calculer un pourcentage d'amour entre deux membres", category: 'fun', usage: '<@membre> [@membre2]',
    execute: async ctx => {
      let a = ctx.author;
      let b = null;
      if (ctx.args.length >= 2) {
        a = await userFromArg(ctx, ctx.args[0]);
        b = await userFromArg(ctx, ctx.args[1]);
      } else {
        b = await userFromArg(ctx, ctx.args[0]);
      }
      if (!a || !b) return ctx.fail('Utilisation : `+love <@membre>` ou `+love <@membre1> <@membre2>`.');
      const score = a.id === b.id ? 100 : scoreOf([a.id, b.id].sort().join(':'));
      const filled = Math.round(score / 10);
      const bar = '█'.repeat(filled) + '░'.repeat(10 - filled);
      return ctx.note("Calculateur d'amour", `**${a.username}** et **${b.username}**\n\n\`${bar}\` **${score}%**`);
    }
  },
  {
    name: 'rate', description: 'Noter un sujet sur 100', category: 'fun', usage: '<sujet>',
    execute: ctx => {
      const subject = ctx.args.join(' ').trim().slice(0, 200);
      if (!subject) return ctx.fail('Utilisation : `+rate <sujet>`');
      const score = scoreOf(subject.toLowerCase());
      const comment = score >= 90 ? 'Incroyable !' : score >= 70 ? 'Très bien !' : score >= 50 ? 'Pas mal.' : score >= 25 ? 'Peut mieux faire.' : 'Aïe...';
      return ctx.note('Note', `**${subject}** : **${score}/100**\n${comment}`);
    }
  },
  {
    name: 'joke', description: 'Raconter une blague', category: 'fun',
    execute: ctx => ctx.note('Blague', pick(JOKES))
  },
  {
    name: 'rps', description: 'Jouer à pierre-papier-ciseaux contre le bot', category: 'fun', usage: '<pierre|papier|ciseaux>',
    execute: ctx => {
      const user = RPS_ALIASES[String(ctx.args[0] || '').toLowerCase()];
      if (!user) return ctx.fail('Utilisation : `+rps <pierre|papier|ciseaux>`');
      const bot = pick(RPS);
      let result;
      if (user === bot) result = 'Égalité !';
      else if ((user === 'pierre' && bot === 'ciseaux') || (user === 'papier' && bot === 'pierre') || (user === 'ciseaux' && bot === 'papier')) result = 'Tu gagnes !';
      else result = 'Le bot gagne !';
      return ctx.note('Pierre-papier-ciseaux', `**Toi :** ${user}\n**Bot :** ${bot}\n\n**${result}**`);
    }
  },
  {
    name: 'quote', description: 'Afficher une citation aléatoire', category: 'fun',
    execute: ctx => ctx.note('Citation', `*« ${pick(QUOTES)} »*`)
  }
];
