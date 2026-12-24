// Sanctions automatiques après un nombre d'avertissements, réglées serveur par serveur.
// Exemple : 3 avertissements = mute 1 h, 5 = expulsion, 7 = bannissement.
const store = require('./store');

const KEY = 'warnsanctions';
const ACTIONS = ['mute', 'kick', 'ban'];
const MAX_RULES = 10;
const MAX_MUTE = 28 * 24 * 60 * 60 * 1000;
const LABELS = { mute: 'Mute', kick: 'Expulsion', ban: 'Bannissement' };

function clean(raw) {
  const rules = Array.isArray(raw?.rules) ? raw.rules : [];
  const seen = new Set();
  const out = [];
  for (const r of rules) {
    const count = Math.floor(Number(r?.count));
    if (!Number.isInteger(count) || count < 1 || count > 100 || seen.has(count)) continue;
    if (!ACTIONS.includes(r?.action)) continue;
    const rule = { count, action: r.action };
    if (r.action === 'mute') rule.duration = Math.min(Math.max(Number(r.duration) || 3600000, 60000), MAX_MUTE);
    seen.add(count);
    out.push(rule);
  }
  return { enabled: Boolean(raw?.enabled), rules: out.sort((a, b) => a.count - b.count).slice(0, MAX_RULES) };
}

const config = guildId => clean(store.peek(guildId, KEY));

function setConfig(guildId, patch) {
  const next = clean({ ...config(guildId), ...patch });
  store.set(guildId, KEY, next);
  return next;
}

function fmt(ms) {
  const units = [[86400000, 'j'], [3600000, 'h'], [60000, 'min']];
  for (const [u, l] of units) if (ms % u === 0) return `${ms / u} ${l}`;
  return `${Math.round(ms / 60000)} min`;
}

const ruleLabel = r => (r.action === 'mute' ? `${LABELS.mute} ${fmt(r.duration)}` : LABELS[r.action]);

// Applique la règle prévue pour ce nombre exact d'avertissements (chaque palier ne sert qu'une fois).
// Renvoie le texte de la sanction appliquée, ou null.
async function apply(guild, member, count, reason) {
  const cfg = config(guild.id);
  if (!cfg.enabled || !member) return null;
  const rule = cfg.rules.find(r => r.count === count);
  if (!rule) return null;
  const why = `Sanction automatique : ${count} avertissements${reason ? ` (dernier : ${reason})` : ''}`.slice(0, 500);
  try {
    if (rule.action === 'mute') {
      if (!member.moderatable) return `${ruleLabel(rule)} impossible (rôle trop haut).`;
      await member.timeout(rule.duration, why);
    } else if (rule.action === 'kick') {
      if (!member.kickable) return `${ruleLabel(rule)} impossible (rôle trop haut).`;
      await member.kick(why);
    } else {
      if (!member.bannable) return `${ruleLabel(rule)} impossible (rôle trop haut).`;
      await guild.members.ban(member.id, { reason: why });
    }
  } catch (e) {
    return `${ruleLabel(rule)} impossible : ${e.message}`;
  }
  return ruleLabel(rule);
}

module.exports = { KEY, ACTIONS, LABELS, MAX_RULES, MAX_MUTE, config, setConfig, apply, ruleLabel };
