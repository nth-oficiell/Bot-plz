// Anti-raid des arrivées, réglé serveur par serveur :
//  - âge minimum du compte (les comptes trop récents sont expulsés ou bannis) ;
//  - arrivées en masse (X membres en Y secondes) : pendant quelques minutes, chaque nouvel
//    arrivant est sanctionné, ainsi que ceux arrivés pendant la vague.
const db = require('./db');
const { sendLog } = require('./punish');

const DEFAULTS = { enabled: false, minAgeDays: 0, massCount: 10, massSeconds: 10, action: 'kick', raidMinutes: 5 };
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
  return c;
}

function setConfig(guildId, patch) {
  const g = db.guild(guildId);
  g.joinguard = { ...config(guildId), ...patch };
  g.joinguard = config(guildId);
  db.save();
  return g.joinguard;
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

async function onJoin(member) {
  if (!member?.guild || member.user?.bot) return;
  const gid = member.guild.id;
  const cfg = config(gid);
  if (!cfg.enabled) return;
  const g = db.guild(gid);
  if ((g.whitelist[member.id] || []).includes('all')) return;
  const now = Date.now();

  // Vague d'arrivées
  const list = (recent.get(gid) || []).filter(x => now - x.at <= cfg.massSeconds * 1000);
  list.push({ id: member.id, at: now });
  recent.set(gid, list);
  if (!raidActive(gid) && list.length >= cfg.massCount) {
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
    return;
  }
  if (raidActive(gid)) { await act(member, cfg, 'raid en cours'); return; }

  // Compte trop récent
  if (cfg.minAgeDays > 0) {
    const ageDays = (now - (member.user.createdTimestamp || now)) / 86400000;
    if (ageDays < cfg.minAgeDays && await act(member, cfg, `compte créé il y a moins de ${cfg.minAgeDays} jour(s)`)) {
      await sendLog(member.guild, {
        title: 'Compte trop récent',
        lines: [`<@${member.id}> (\`${member.user.tag}\`)`, `Compte créé <t:${Math.floor(member.user.createdTimestamp / 1000)}:R>.`, `Sanction : **${cfg.action === 'ban' ? 'Ban' : 'Kick'}**`],
        color: 0xfee75c,
      }).catch(() => {});
    }
  }
}

module.exports = { DEFAULTS, LIMITS, ACTIONS, config, setConfig, onJoin, raidActive };
