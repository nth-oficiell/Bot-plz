// Alias de commandes : alias -> commande d'origine.
// Un alias est résolu au tout début du traitement d'un message : permissions, cooldown,
// blocages, logs et exécution utilisent donc toujours le nom d'origine de la commande.
const ALIASES = {
  // Informations
  help: ['aide', 'h', 'cmds', 'commands'],
  helpall: ['aideall', 'ha'],
  onepage: ['allcmds', 'cmdlist', 'commandes'],
  search: ['recherche', 'cherche', 'commandinfo'],
  ping: ['latence', 'pong'],
  botinfo: ['bi', 'infobot'],
  uptime: ['up'],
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

  // Modération
  ban: ['b', 'bannir'],
  unban: ['ub', 'deban'],
  appel: ['demandedeban'],
  absences: ['absence'],
  recrutement: ['recrute', 'candidatures'],
  roleperso: ['rolesperso', 'roleboost'],
  panneaux: ['panneau'],
  setupall: ['toutregler', 'setall'],
  kick: ['k', 'expulser'],
  mute: ['tempmute', 'tm', 'timeout'],
  unmute: ['um', 'untimeout'],
  muterole: ['mr'],
  clear: ['purge', 'clean', 'prune', 'cl'],
  slowmode: ['sm', 'slow'],
  lock: ['verrouiller'],
  unlock: ['deverrouiller'],
  hide: ['cacher'],
  unhide: ['montrer'],
  renew: ['nuke', 'recreate'],
  massiverole: ['mrole', 'massrole'],
  emoji: ['addemoji', 'steal'],
  warn: ['avertir', 'avert'],
  warnings: ['warns', 'infractions'],
  unwarn: ['delwarn', 'unavert'],
  clearwarnings: ['clearwarns', 'resetwarns'],
  jail: ['emprisonner', 'prisonnier'],
  unjail: ['liberer'],

  // Protection
  secur: ['secu', 'security'],
  punition: ['punish', 'sanction'],
  antilink: ['al'],

  // Permissions
  perm: ['perms'],
  public: ['pub'],
  setperm: ['sp'],
  permbots: ['permsbots', 'permbot', 'autresbots'],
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

  // Owner / Configuration
  blacklist: ['bl'],
  unblacklist: ['unbl'],
  blacklistinfo: ['blinfo'],
  serverlist: ['servers', 'sl'],
  settings: ['params'],
  cooldown: ['cd'],
  leave: ['quitter'],
  prefix: ['pref'],
  activity: ['act'],
  playto: ['playing'],
  watch: ['watching'],
  listen: ['listening'],
  stream: ['streaming'],

  // Niveaux
  rank: ['level', 'niveau', 'xp'],
  leaderboard: ['lb', 'top', 'classement'],
  levels: ['niveaux', 'levelconfig'],
  warnsanction: ['warnsanctions', 'autosanction'],
};

let table = null; // alias -> commande d'origine

function build() {
  const known = new Set(require('./permissions').commandNames());
  known.add('owner'); known.add('owners');
  for (const c of ['buyer', 'buyers', 'buyeradd', 'buyerremove', 'buyerinfo', 'buyerclear']) known.add(c);
  const map = new Map();
  for (const [command, list] of Object.entries(ALIASES)) {
    if (!known.has(command)) continue; // alias d'une commande inexistante : ignoré
    for (const raw of list) {
      const alias = raw.toLowerCase();
      if (known.has(alias)) continue; // jamais d'alias qui masque une vraie commande
      if (map.has(alias)) { console.warn(`[alias] "${alias}" déjà utilisé pour "${map.get(alias)}" (ignoré pour "${command}")`); continue; }
      map.set(alias, command);
    }
  }
  return map;
}

const get = () => (table ||= build());

// Renvoie le nom d'origine de la commande (ou le nom reçu si ce n'est pas un alias)
const resolve = (name) => get().get(String(name || '').toLowerCase()) || name;
const isAlias = (name) => get().has(String(name || '').toLowerCase());
const of = (command) => [...get()].filter(([, c]) => c === command).map(([a]) => a);

module.exports = { ALIASES, resolve, isAlias, of };
