// Permissions par action : « +setcmd blvoc add 11 » règle seulement l'action add de blvoc.
// La règle est gardée dans levels['blvoc add'] ; sans règle, la commande garde sa permission.
const { fail, build } = require('./slash-core');
const perms = require('./permissions');

const DENY = "Tu n'as pas la permission d'utiliser cette commande.";
const cache = new Map();

// Liste des actions possibles d'une commande (sous-commandes ou choix de la première option).
function actions(cmd) {
  if (cache.has(cmd)) return cache.get(cmd);
  let out = null;
  try {
    const json = build(defOf(cmd)).data.toJSON();
    const opts = json.options || [];
    if (opts.length && opts.every(o => o.type === 1)) out = { type: 'sub', names: opts.map(o => o.name) };
    else {
      const opt = opts.find(o => o.type === 3 && o.choices?.length);
      if (opt) out = { type: 'opt', name: opt.name, first: opt === opts[0], choices: opt.choices.map(c => ({ value: String(c.value).toLowerCase(), name: String(c.name).toLowerCase() })) };
    }
  } catch {}
  cache.set(cmd, out);
  return out;
}
let defsGetter = null;
function defOf(cmd) {
  if (!defsGetter) defsGetter = require('./slash').defs;
  return defsGetter[cmd];
}

// Action utilisée par l'utilisateur pour cette commande (ex: « add »), ou null.
function actionUsed(cmd, i, sub) {
  const a = actions(cmd);
  if (!a) return null;
  if (a.type === 'sub') return sub ? String(sub).toLowerCase() : null;
  const raw = String(i.options?.getString?.(a.name) || '').trim().toLowerCase();
  if (!raw) return null;
  const hit = a.choices.find(c => c.value === raw || c.name === raw);
  return hit ? hit.value : null;
}

// Vérifie une règle propre à l'action (levels['cmd action'] ou accès spécifique).
// Renvoie la réponse de refus, ou null si l'action n'a pas de règle ou si elle est permise.
function block(cmd, i, sub) {
  if (!i?.guild || !i?.user) return null;
  const action = actionUsed(cmd, i, sub);
  const key = `${cmd} ${action}`;
  // Accès donné pour une seule action : il ne sert pas à en faire une autre.
  const only = require('./permctx').only();
  if (only && only !== key) return fail(i, DENY);
  if (!action) return null;
  const st = perms.state(i.guildId || i.guild.id);
  const override = st.levels[key];
  const specific = st.specific[key] || [];
  if (override === undefined && !specific.length) return null;
  if (perms.isOwnerLike(i.guild, i.user.id) || perms.isBypass()) return null;
  const roles = i.member?.roles?.cache;
  if (specific.includes(i.user.id) || specific.some(id => roles?.has(id))) return null;
  const level = perms.memberLevel(i.guild, i.member, i.user.id);
  if (override === undefined) return fail(i, DENY);
  if (override === 0 || level >= override) return null;
  return fail(i, DENY);
}

// Action valide pour « +setcmd <commande> <action> <niveau> » : renvoie le nom d'action reconnu.
function validAction(cmd, action) {
  const a = actions(cmd);
  if (!a) return null;
  const w = String(action || '').trim().toLowerCase();
  if (!w) return null;
  if (a.type === 'sub') return a.names.includes(w) ? w : null;
  const hit = a.choices.find(c => c.value === w || c.name === w);
  return hit ? hit.value : null;
}

// Les actions d'une commande, pour les montrer.
const names = cmd => { const a = actions(cmd); return !a ? [] : a.type === 'sub' ? a.names : a.choices.map(c => c.value); };

// Action écrite juste après une commande en préfixe (« +blvoc add … »), ou null.
function typed(cmd, word) {
  const a = actions(cmd);
  return a && (a.type === 'sub' || a.first) ? validAction(cmd, word) : null;
}

module.exports = { block, validAction, actionUsed, actions, names, typed };
