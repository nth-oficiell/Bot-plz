// Anti-raid des arrivées, réglé serveur par serveur :
//  - âge minimum du compte (les comptes trop récents sont expulsés ou bannis) ;
//  - arrivées en masse (X membres en Y secondes) : pendant quelques minutes, chaque nouvel
//    arrivant est sanctionné, ainsi que ceux arrivés pendant la vague.
const db = require('./db');
const { sendLog } = require('./punish');

const DEFAULTS = { enabled: false, vague: true, minAgeDays: 0, massCount: 10, massSeconds: 10, action: 'kick', raidMinutes: 5 };
const LIMITS = { minAgeDays: [0, 365], massCount: [3, 100], massSeconds: [2, 300], raidMinutes: [1, 60] };
const ACTIONS = ['kick', 'ban'];

const recent = new Map(); // guildId -> [{ id, at }]
const raidUntil = new Map(); // guildId -> timestamp

function config(guildId) {
  const g = db.guild(guildId);
  const c = { ...DEFAULTS, ...(g.joinguard || {}) };
  for (const [k, [lo, hi]] of Object.entries(LIMITS)) c[k] = Math.min(Math.max(Math.round(Number(c[k]) || 0), lo), hi);
  if (!ACTIONS.includes(c.action)) c.action = 'kick';
  c.enabled = Boolean(c.enabled);
  c.vague = Boolean(c.vague);
  return c;
}

function setConfig(guildId, patch) {
  const g = db.guild(guildId);
  g.joinguard = { ...config(guildId), ...patch };
  g.joinguard = config(guildId);
  db.save();
  return g.joinguard;
}

// Donner un âge minimum le fait appliquer tout de suite, sans allumer pour autant la détection des vagues.
function setAge(guildId, days) {
  const on = config(guildId).enabled;
  return setConfig(guildId, { minAgeDays: days, ...(days && !on ? { enabled: true, vague: false } : {}) });
}

const raidActive = guildId => (raidUntil.get(guildId) || 0) > Date.now();

async function act(member, cfg, reason) {
  const why = `Anti-raid arrivées : ${reason}`;
  try {
    if (cfg.action === 'ban') { if (!member.bannable) return false; await member.ban({ reason: why }); }
    else { if (!member.kickable) return false; await member.kick(why); }
    return true;
  } catch { return false; }
}

// Renvoie true si le nouvel arrivant a été sanctionné.
async function onJoin(member) {
  if (!member?.guild || member.user?.bot) return;
  const gid = member.guild.id;
  const cfg = config(gid);
  if (!cfg.enabled) return;
  const g = db.guild(gid);
  if (require('./protections').isTrusted(member.guild, member.id)) return;
  const now = Date.now();

  // Vague d'arrivées
  const list = cfg.vague ? (recent.get(gid) || []).filter(x => now - x.at <= cfg.massSeconds * 1000) : [];
  list.push({ id: member.id, at: now });
  recent.set(gid, list);
  if (cfg.vague && !raidActive(gid) && list.length >= cfg.massCount) {
    raidUntil.set(gid, now + cfg.raidMinutes * 60000);
    let n = 0;
    for (const x of list) {
      const m = member.guild.members.cache.get(x.id);
      if (m && await act(m, cfg, `${list.length} arrivées en ${cfg.massSeconds} s`)) n++;
    }
    recent.set(gid, []);
    await sendLog(member.guild, {
      title: 'Raid d’arrivées détecté',
      lines: [`**${list.length}** membres sont arrivés en **${cfg.massSeconds} s**.`, `Sanction : **${cfg.action === 'ban' ? 'Ban' : 'Kick'}** pour ${n} membre(s).`, `Chaque nouvel arrivant est sanctionné pendant **${cfg.raidMinutes} min**.`],
    }).catch(() => {});
    return true;
  }
  if (cfg.vague && raidActive(gid)) return act(member, cfg, 'raid en cours');

  // Compte trop récent
  if (cfg.minAgeDays > 0) {
    const ageDays = (now - (member.user.createdTimestamp || now)) / 86400000;
    if (ageDays < cfg.minAgeDays) {
      // Le message privé part avant : une fois expulsé, le membre ne peut plus le recevoir.
      await member.send?.(require('./kit').note(`Ton compte Discord est trop récent pour rejoindre **${member.guild.name}** : il faut ${cfg.minAgeDays} jours. Reviens plus tard.`)).catch(() => {});
      if (!await act(member, cfg, `compte créé il y a moins de ${cfg.minAgeDays} jour(s)`)) return;
      await sendLog(member.guild, {
        title: 'Compte trop récent',
        lines: [`<@${member.id}> (\`${member.user.tag}\`)`, `Compte créé <t:${Math.floor(member.user.createdTimestamp / 1000)}:R>.`, `Sanction : **${cfg.action === 'ban' ? 'Ban' : 'Kick'}**`],
        color: 0xfee75c,
      }).catch(() => {});
      return true;
    }
  }
}

module.exports = { DEFAULTS, LIMITS, ACTIONS, config, setConfig, setAge, onJoin, raidActive };
