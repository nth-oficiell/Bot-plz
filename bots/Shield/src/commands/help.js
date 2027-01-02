const { box, text, sep, header, payload, e } = require('../utils/ui');
const { rank, RANKS } = require('../utils/perms');
const { menu, quiet, note } = require('../utils/kit');
const botconfig = require('../utils/botconfig');

const sections = (PREFIX) => [
  { icon: 'protection', title: 'Protection', desc: 'Surveiller et configurer la sécurité du serveur', cmds: [
    ['/panel', 'Toutes les protections au même endroit'],
    ['/config', 'Anti-spam : seuil et sanction de chaque module'],
    ['/whitelist', 'Épargner un membre, module par module'],
    ['/joinguard · /agecompte', 'Vagues d’arrivées et comptes trop récents'],
    ['/raidmode · /lockdown', 'Ralentir le serveur, ou bloquer tous les salons'],
    ['/filtre · /captcha', 'Mots interdits et vérification par image'],
    ['/scan', 'Audit de sécurité et corrections guidées'],
    ['/historique', 'Dernières sanctions de Shield, et de quoi les annuler'],
    ['/raidlog', 'Choisir le salon de logs'],
  ] },
  { icon: 'protection', title: 'Protections du serveur', desc: 'Contre les nukes, les liens et les bots ajoutés', cmds: [
    ['/secur', 'Panneau des protections, ou tout activer et désactiver'],
    ['/antibot · /antiadmin · /antiban · /antidown', 'Bots ajoutés, droits admin, bans et rôles retirés'],
    ['/antichannel · /antirole', 'Salons et rôles créés, supprimés ou modifiés'],
    ['/antiupdate · /antiwebhook · /antieveryone', 'Réglages du serveur, webhooks et mentions'],
    ['/antilink · /antiscam', 'Liens, invitations et arnaques'],
    ['/punition · /server', 'Sanction appliquée, verrouillage du serveur'],
    ['/bypass', 'Personnes de confiance, jamais sanctionnées'],
  ] },
  { icon: 'blacklist', title: 'Blacklist', desc: 'Écarter durablement un compte du serveur', cmds: [
    ['/blacklist', 'Blacklister un membre, il est banni'],
    [`${PREFIX}unbl`, 'Retirer une blacklist que tu as posée'],
    [`${PREFIX}blinfo`, "Détail d'une blacklist"],
    [`${PREFIX}bllist`, 'Toutes les blacklists du serveur'],
  ] },
  { icon: 'permissions', title: 'Permissions & Accès', desc: 'Décider qui peut utiliser le bot', cmds: [
    ['/permission', 'Groupes de permissions des commandes'],
    ['/owners', 'Ajouter ou retirer un Owner'],
    [`${PREFIX}systeme`, 'Ajouter ou retirer un système'],
    ['/onepage', 'Toutes les commandes sur une seule page'],
    ['/help', "Ce centre d'aide"],
  ] },
];

// Un thème par écran ; le menu change de thème sur place.
function page(member, client, uid, n = 0) {
  const PREFIX = botconfig.prefix();
  const SECTIONS = sections(PREFIX);
  const k = SECTIONS[n] ? n : 0;
  const theme = SECTIONS[k];
  const total = require('./index').length;
  const c = box();
  header(c, `## ${e('help')}Centre d’aide\n${botconfig.botName()} protège ton serveur contre les raids, les nukes et les comptes indésirables.\n-# Préfixe ${PREFIX}, ${total} commandes, ton rang : ${RANKS[rank(member)]}`, client?.user?.displayAvatarURL?.({ size: 256 }));
  sep(c);
  text(c, `**${theme.title}**\n-# ${theme.desc}\n${theme.cmds.map(([name, d]) => `\`${name}\` ${d}`).join('\n')}`);
  sep(c);
  c.addActionRowComponents(menu(`help:page:${uid}`, 'Choisis un thème', SECTIONS.map((x, i) => [i, x.title, x.desc]), k));
  text(c, `-# Chaque commande en / existe aussi avec le préfixe ${PREFIX}. Tes accès dépendent de ton rang et des groupes de /permission.`);
  sep(c);
  text(c, '-# © Glow Bots');
  return payload(c);
}

module.exports = {
  name: 'help',
  description: "Affiche le centre d'aide",
  access: 'public',
  args: [],
  page,
  async run(ctx) { return ctx.reply(page(ctx.member, ctx.client, ctx.user.id)); },
  handler: {
    ns: 'help',
    public: true,
    async handle(i, [, uid]) {
      if (i.user.id !== uid) return i.reply(quiet(note('Cette aide n’est pas à toi : lance la commande toi-même.')));
      return i.update(page(i.member, i.client, uid, Number(i.values[0])));
    },
  },
};
