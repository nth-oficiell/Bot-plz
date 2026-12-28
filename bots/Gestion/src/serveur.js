// Analyse d'un serveur pour +setupall : à quoi servent ses salons, ses catégories et ses rôles, d'après leurs noms.
// Rien n'est modifié ici.
const { ChannelType: T, PermissionFlagsBits: F } = require('discord.js');

// « 🎫・ᴛɪᴄᴋᴇᴛs », « 𝐓𝐢𝐜𝐤𝐞𝐭𝐬 » et « tickets » se lisent pareil : ni emoji, ni accents, ni police fantaisie.
const SMALL = Object.fromEntries([...'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢ'].map((c, n) => [c, 'abcdefghijklmnopqrstuvwyz'[n]]));
const plain = s => [...String(s).normalize('NFKD').toLowerCase()].map(c => SMALL[c] || c).join('').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, ' ').trim();

const TEXT = [T.GuildText, T.GuildAnnouncement];
const everyone = (ch, bit) => !!ch.permissionsFor(ch.guild.roles.cache.get(ch.guild.id))?.has(bit);

// Salons que tout le monde utilise. Les expressions sont essayées dans l'ordre : la plus sûre d'abord.
const NOT_PUBLIC = /\blogs?\b|^logs?|logs?$|transcript|archive|\bstaff\b|\bmodo|moderat|\badmin/;
const NOT_LOG = /\blogs?\b|^logs?|logs?$|archive/;
const SLOTS = {
  rules: [/reglement/, /\bregles?\b|\brules?\b/],
  verif: [/\bverif|captcha|\bcheck\b/],
  welcome: [/bienvenue|welcome/, /\b(arrivees?|accueil|bvn|joins?)\b/],
  leave: [/\bdeparts?\b|au ?revoir/, /\b(leaves?|bye|sorties?)\b/],
  tickets: [/^(les )?tickets?$/, /(ouvrir|creer|panel|support|aide) .*ticket|ticket.*(support|panel)/, /ticket/, /\b(support|assistance|contact)\b/],
  deban: [/\b(deban\w*|unbans?)\b/],
  recrutement: [/recrut/, /candidature|postuler/],
  absences: [/\babsen(ces?|ts?)\b/],
  roleperso: [/roles? perso|perso roles?|roles? (des )?boost/, /\bboosters?\b/],
  news: [/annonce/, /\b(news|infos?|nouveautes)\b/],
  levels: [/\b(niveaux?|levels?|lvl|rank ?up)\b/],
  pub: [/\b(pubs?|partenariats?|partenaires?|partners?)\b/],
  commands: [/\b(commandes?|cmds?)\b/, /\bbots?\b/],
  media: [/\bmedias?\b/, /\b(photos?|selfies?|images?)\b/],
  general: [/\bgeneral\b/, /\b(discussions?|tchat|chat|blabla)\b/],
};
const STAFF_SLOTS = new Set(['recrutement', 'absences', 'deban']); // leur nom contient souvent « staff », et ils sont parfois cachés

const LOGS = [
  ['ticketlog', /ticket|transcript/], ['messagelog', /message|\bmsgs?\b/], ['voicelog', /\bvoc|voice/], ['joinlog', /\bjoin|arrivee|depart|\bleave|entree/],
  ['boostlog', /boost/], ['raidlog', /raid|secu|protec/], ['rolelog', /\broles?\b/], ['channellog', /salon|channel/], ['embedlog', /embed/],
  ['invitelog', /invit/], ['memberlog', /membre|member|pseudo|profil/], ['serverlog', /serveur|server/], ['alerteperm', /alerte|\bperm/], ['modlog', /\bmod|sanction|\bbans?\b|\bmutes?\b|\bwarns?\b/],
];
const COUNTERS = [
  ['(guild.online)', /en ligne|online|connecte/], ['(guild.voice)', /\bvoc|\bvoice/], ['(guild.boost)', /boost/],
  ['(guild.bots)', /\bbots?\b/], ['(guild.human)', /humain|human/], ['(guild.members)', /membre|member|total/],
];
// Bots connus qui font déjà la même chose : le module est alors décoché au départ.
const RIVALS = {
  tickets: /ticket/, compteurs: /server ?stats|statbot|member ?count|counter/, arrivee: /mee6|draftbot|koya|welcomer|dyno/,
  vocaux: /temp ?voice|voice ?master|astro/, niveaux: /mee6|draftbot|arcane|lurkr|tatsu|amari/,
};
const EMOJI = { rules: '📜', news: '📢', welcome: '👋', leave: '🚪', tickets: '🎫', general: '💬', media: '📸', commands: '🤖', levels: '🏆', deban: '🔨', recrutement: '📝', absences: '⏰', roleperso: '👑', logs: '🗂️', staff: '🔒' };

// La façon d'écrire les salons (« 🎫・tickets », « ┃tickets »…), pour que les nouveaux ressemblent aux anciens.
function style(channels) {
  const seen = {};
  let emoji = 0, parts = 0;
  for (const ch of channels) {
    const m = ch.name.match(/^((?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|[\uFE0F\u200D])*)([^\p{L}\p{N}\p{Extended_Pictographic}]{0,2})/u);
    if (!m?.[0]) continue;
    parts++;
    if (m[1]) emoji++;
    seen[m[2]] = (seen[m[2]] || 0) + 1;
  }
  if (!channels.length || parts < channels.length / 2) return base => base;
  const sep = Object.entries(seen).sort((a, b) => b[1] - a[1])[0][0], icon = emoji >= parts / 2;
  return (base, key) => `${icon ? EMOJI[key] || EMOJI.logs : ''}${sep}${base}`;
}

function scan(guild) {
  const all = [...guild.channels.cache.values()].filter(c => !c.isThread?.()).sort((a, b) => (a.rawPosition || 0) - (b.rawPosition || 0));
  const text = all.filter(c => TEXT.includes(c.type)), voice = all.filter(c => c.type === T.GuildVoice), cats = all.filter(c => c.type === T.GuildCategory);
  const nameOf = new Map(all.map(c => [c.id, plain(c.name)])), under = c => nameOf.get(c.parentId) || '';
  const open = c => everyone(c, F.ViewChannel);
  const roles = [...guild.roles.cache.values()].filter(r => r.id !== guild.id && !r.managed);
  const member = roles.find(r => /^(les? )?(membres?|members?|communaute|citoyens?|habitants?)$/.test(plain(r.name)));
  // Serveur fermé : le salon de discussion ne se voit qu'avec un rôle (donné après une vérification). Les nouveaux salons suivront.
  const usual = text.filter(c => !NOT_PUBLIC.test(nameOf.get(c.id)));
  const chat = usual.filter(c => SLOTS.general.some(re => re.test(nameOf.get(c.id))));
  const gated = usual.length > 0 && (!usual.some(open) || (chat.length > 0 && !chat.some(open)));
  const sees = (r, c) => c.permissionOverwrites?.cache?.get(r.id)?.allow.has(F.ViewChannel) ? 1 : 0;
  const best = gated && !member ? roles.filter(r => !r.permissions.any([F.Administrator, F.ManageGuild, F.ManageMessages, F.BanMembers, F.KickMembers, F.ModerateMembers]))
    .map(r => [r, usual.reduce((n, c) => n + sees(r, c), 0)]).sort((a, b) => b[1] - a[1])[0] : null;
  const audience = !gated ? null : member || (best?.[1] >= usual.length / 2 ? best[0] : null);
  const seen = c => open(c) || !!(audience && c.permissionsFor(audience)?.has(F.ViewChannel));

  // Logs d'abord : « logs-tickets » n'est pas le salon des tickets.
  const isLog = c => /\blogs?\b|^logs?|logs?$|transcript/.test(nameOf.get(c.id)) || /\blogs?\b/.test(under(c));
  const logs = {}, used = new Set();
  let logAll = null;
  for (const c of text.filter(isLog)) {
    used.add(c.id);
    const n = nameOf.get(c.id), kind = LOGS.find(([k, re]) => !logs[k] && re.test(n));
    if (kind) logs[kind[0]] = c; else if (/^(les )?logs?( bots?| generale?s?)?$/.test(n)) logAll ??= c;
  }

  const slots = {};
  for (const [key, list] of Object.entries(SLOTS)) {
    const staff = STAFF_SLOTS.has(key), no = staff ? NOT_LOG : NOT_PUBLIC;
    list.some((re, n) => {
      const found = text.filter(c => !used.has(c.id) && re.test(nameOf.get(c.id)) && !no.test(nameOf.get(c.id)));
      // Un salon caché peut être le ticket de quelqu'un : on ne le prend que si son nom est exact.
      const c = found.find(seen) || (staff || (key === 'tickets' && n === 0) ? found[0] : null);
      if (c) { slots[key] = c; used.add(c.id); }
      return !!c;
    });
  }

  // « Membres : 128 » dans un vocal où personne ne peut entrer : un compteur. Le reste du nom est gardé.
  const counters = [];
  for (const c of [...voice, ...cats]) {
    const num = c.name.match(/\d+(?:[\s.,]\d{3})*/), kind = num && COUNTERS.find(([, re]) => re.test(nameOf.get(c.id)));
    if (!kind || !seen(c) || (c.type === T.GuildVoice && everyone(c, F.Connect)) || counters.some(x => x.text.includes(kind[0]))) continue;
    counters.push({ channel: c, text: c.name.slice(0, num.index) + kind[0] + c.name.slice(num.index + num[0].length) });
  }

  const byPerm = require('./panneauxauto').staffRoles(guild);
  const byName = roles.filter(r => /^(le |la |l )?(staff|support|helpers?|modos?|moderat|gerant|equipe)/.test(plain(r.name)) && !r.permissions.has(F.Administrator)).map(r => r.id);
  const bots = guild.members.cache.filter(m => m.user.bot && m.id !== guild.client.user.id);
  const rivals = Object.fromEntries(Object.entries(RIVALS).map(([k, re]) => [k, bots.find(m => re.test(plain(m.user.username)))]).filter(x => x[1]));
  return {
    text, voice, cats, slots, logs, logAll, counters, gated, audience, member, seen, rivals,
    staffChat: text.find(c => !used.has(c.id) && /\bstaff\b|\bmodo|moderat|\bequipe\b/.test(nameOf.get(c.id)) && !open(c)),
    logCat: cats.find(c => /\blogs?\b/.test(nameOf.get(c.id))),
    ticketCat: cats.find(c => /ticket/.test(nameOf.get(c.id))) || cats.find(c => /\bsupport\b/.test(nameOf.get(c.id))),
    temp: voice.find(c => /(cre[ea]|nouveau).*(voc|salon|chan|room)|join to create|rejoin\w* pour cre|^(creer|create)$/.test(nameOf.get(c.id))),
    staff: [...new Set([...byPerm, ...byName])].slice(0, 20),
    absent: roles.find(r => /^(en )?absen(t|ts|te|ce)$/.test(plain(r.name))),
    named: style(text),
  };
}

module.exports = { scan, plain, everyone };
