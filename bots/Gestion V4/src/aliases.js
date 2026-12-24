// Alias de commandes : alias -> commande d'origine.
// Un alias est resolu au debut du traitement d'un message : permissions, blocages et execution
// utilisent donc toujours le nom d'origine de la commande.
const ALIASES = {
  // Informations
  help: ['aide', 'h', 'cmds', 'commands'],
  helpall: ['aideall', 'ha'],
  onepage: ['allcmds', 'cmdlist', 'commandes'],
  search: ['recherche', 'cherche', 'commandinfo'],
  ping: ['latence', 'pong', 'uptime', 'up'],
  botinfo: ['bi', 'infobot'],
  serverinfo: ['si', 'guildinfo'],
  membercount: ['mc', 'members', 'membres'],
  userinfo: ['ui', 'whois', 'profil'],
  avatar: ['av', 'pp', 'pdp'],
  banner: ['bn', 'banniere'],
  roleinfo: ['ri'],
  channelinfo: ['ci', 'salon'],
  roles: ['rolelist', 'listroles'],
  emojis: ['emotes', 'emojilist'],
  boosters: ['boosts', 'boosteurs'],
  inviteinfo: ['invinfo', 'ii'],
  support: ['sup'],
  botinvite: ['invite', 'invitebot'],
  servericon: ['serverlogo', 'guildicon'],
  membersrole: ['inrole', 'hasrole'],
  enlarge: ['jumbo', 'bigemoji'],

  // Moderation
  ban: ['b', 'bannir'],
  unban: ['ub', 'deban'],
  kick: ['k', 'expulser'],
  mute: ['tempmute', 'tm', 'timeout'],
  unmute: ['um', 'untimeout'],
  clear: ['clean', 'prune', 'cl'],
  slowmode: ['sm', 'slow'],
  lock: ['verrouiller'],
  unlock: ['deverrouiller'],
  hide: ['cacher'],
  unhide: ['montrer'],
  nuke: ['renew', 'recreate'],
  massiverole: ['massrole'],
  removerole: ['delrole'],
  voiceunmute: ['unvoicemute'],
  deafen: ['voicedeaf'],
  undeafen: ['unvoicedeaf'],
  create: ['emoji', 'addemoji', 'steal'],
  warn: ['avertir', 'avert'],
  warnings: ['warns', 'infractions'],
  unwarn: ['delwarn', 'unavert'],
  clearwarnings: ['clearwarns', 'resetwarns'],
  jail: ['emprisonner', 'prisonnier'],
  unjail: ['liberer'],
  editsnipe: ['esnipe', 'snipeedit'],
  massban: ['bulkban'],
  modnote: ['addnote'],
  modnotes: ['notes'],
  dehoist: ['dh'],

  // Outils serveur
  permissions: ['permsof', 'droits'],
  admins: ['adminlist'],
  botlist: ['bots', 'listbots'],
  newmembers: ['newmember', 'arrivees'],
  newaccounts: ['alts', 'newaccs'],
  joinpos: ['joinposition'],
  color: ['couleur', 'hex'],
  serverbanner: ['guildbanner'],
  voicecount: ['vcount', 'vc'],
  serverinvites: ['invites', 'invitelist'],
  auditlog: ['audit'],
  topic: ['sujet'],
  renamechannel: ['chname'],
  createchannel: ['newchannel'],
  deletechannel: ['delchannel'],
  clonechannel: ['clone'],
  editmsg: ['editmessage'],

  // Niveaux
  rank: ['level', 'niveau', 'xp'],
  leaderboard: ['lb', 'top', 'classement'],
  levels: ['niveaux', 'levelconfig'],

  // Protection
  secur: ['secu', 'security'],
  punition: ['punish', 'sanction'],
  antilink: ['al'],

  // Permissions
  perm: ['perms'],
  public: ['pub'],
  setperm: ['sp'],
  delperm: ['dp'],

  // Vocal
  voicekick: ['vk', 'vkick'],
  voicemove: ['vm'],
  bring: ['summon'],
  joinvoc: ['jv'],
  cleanup: ['cu'],
  find: ['locate', 'whereis'],
  wakeup: ['wake'],
  tempvoice: ['tv'],

  // Giveaway
  giveaway: ['gw', 'gaw'],
  reroll: ['greroll'],

  // Fun
  coinflip: ['cf', 'flip', 'pileouface'],
  dice: ['roll', 'de'],
  love: ['lovemeter', 'ship'],
  rate: ['note'],
  joke: ['blague'],
  rps: ['pfc', 'chifoumi'],
  quote: ['citation'],

  // Tickets
  close: ['fermer'],
  claim: ['reclamer'],

  // Configuration
  prefix: ['pref'],
};

let table = null; // alias -> commande d'origine

function knownCommands() {
  const names = require('./prefix').names();
  const known = new Set(names);
  for (const c of ['ticket', 'tickets', 'claim', 'unclaim', 'close', 'reopen', 'rename', 'transcript', 'stars', 'ticketadd', 'ticketremove']) known.add(c);
  return known;
}

function build() {
  const known = knownCommands();
  const map = new Map();
  for (const [command, list] of Object.entries(ALIASES)) {
    if (!known.has(command)) continue; // alias d'une commande inexistante : ignore
    for (const raw of list) {
      const alias = raw.toLowerCase();
      if (known.has(alias)) continue; // jamais d'alias qui masque une vraie commande
      if (map.has(alias)) continue;
      map.set(alias, command);
    }
  }
  return map;
}

const get = () => (table ||= build());
const resolve = (name) => get().get(String(name || '').toLowerCase()) || String(name || '').toLowerCase();
const isAlias = (name) => get().has(String(name || '').toLowerCase());
const of = (command) => [...get()].filter(([, c]) => c === command).map(([a]) => a);
let known = null;
const knownNames = () => (known ||= knownCommands());
const clearCache = () => { table = null; };

module.exports = { ALIASES, resolve, isAlias, of, clearCache, known: knownNames };
