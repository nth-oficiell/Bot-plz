// Les commandes publiques sont desactivees par defaut (+public on pour les reactiver).
const perms = require('./permissions');

if (!perms.__publicDefaultOff) {
  const state = perms.state;
  perms.state = function (guildId) {
    const s = state(guildId);
    s.public = s.public || { enabled: false, channels: {} };
    if (!s.public.defaultOff) { s.public.enabled = false; s.public.defaultOff = true; }
    s.public.channels = s.public.channels || {};
    return s;
  };
  const check = perms.check;
  perms.check = function (ctx, cmd) {
    if (ctx?.guild?.id) perms.state(ctx.guild.id);
    return check(ctx, cmd);
  };
  if (typeof perms.applySnapshot === 'function') {
    const applySnapshot = perms.applySnapshot;
    perms.applySnapshot = function (guildId, snap) {
      applySnapshot(guildId, snap);
      const s = perms.state(guildId);
      if (!snap?.public?.defaultOff) { s.public.enabled = false; s.public.defaultOff = true; }
      perms.save();
    };
  }
  perms.__publicDefaultOff = true;
}

module.exports = perms;
