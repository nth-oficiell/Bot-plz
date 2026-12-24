const fs = require('fs');
const { MessageFlags } = require('discord.js');
const config = require('../config');
const botlog = require('../utils/botlog');
const { data, save, genCode } = require('../utils/db');
const { text, sep, v2, v2e } = require('../utils/ui');
const S = require('../utils/shop');
const P = require('../utils/panels');
const runner = require('../utils/runner');

const E = config.emojis;
const own = (i, id) => {
  const s = data.subs.find(x => x.id === Number(id));
  return s && (s.ownerId === i.user.id || config.ownerIds.includes(i.user.id)) && !s.expired ? s : null;
};
const manage = (i, s, note) => P.buildManage(s, note, s.ownerId !== i.user.id);
const notFound = i => i.reply(v2e([text('Bot introuvable ou abonnement expiré.')]));

module.exports = {
  bot_page: async (i, p, uid) => {
    const target = uid && uid !== i.user.id ? uid : i.user.id;
    if (target !== i.user.id && !config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Seuls les owners peuvent voir les bots des autres.')]));
    const user = target === i.user.id ? i.user : await i.client.users.fetch(target);
    return i.update(v2(P.buildMyBots(user, Number(p))));
  },

  delbot_cancel: i => i.update(v2e([text('Suppression annulée.')])),

  delbot_confirm: async (i, id) => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    const idx = data.subs.findIndex(x => x.id === Number(id));
    if (idx === -1) return i.update(v2e([text('Bot introuvable ou déjà supprimé.')]));
    const s = data.subs[idx];
    runner.stop(s.id);
    try { fs.rmSync(runner.dirOf(s), { recursive: true, force: true }); } catch (e) { console.error(e); }
    data.subs.splice(idx, 1);
    save();
    botlog.log('delete', { sub: s, actor: i.user.id });
    try {
      const u = await i.client.users.fetch(s.ownerId);
      await u.send(v2([text('## Bot supprimé'), sep(), text(`Votre bot n°${s.id} (**${s.product}**) a été supprimé par l'équipe.`)]));
    } catch {}
    return i.update(v2e([text('## Bot supprimé'), sep(), text(`**${s.name ?? 'Non setup'}** n°${s.id} (${s.product}) a été supprimé.`)]));
  },

  bot_manage: (i, id) => {
    const s = own(i, id);
    return s ? i.update(v2(manage(i, s))) : notFound(i);
  },

  bot_status: (i, id) => {
    const s = own(i, id);
    return s ? i.showModal(P.statusModal(s)) : notFound(i);
  },

  bot_status_modal: (i, id) => {
    const s = own(i, id);
    if (!s) return notFound(i);
    const next = {
      text: i.fields.getTextInputValue('text').trim(),
      type: i.fields.getStringSelectValues('type')[0],
      presence: i.fields.getStringSelectValues('presence')[0]
    };
    const cur = s.status || {};
    const changed = cur.text !== next.text || cur.type !== next.type || cur.presence !== next.presence;
    if (changed) {
      s.status = next;
      save();
      runner.writeConfig(s);
      const c = runner.get(s.id);
      if (c) runner.applyStatus(c, s);
      botlog.log('status', { sub: s, actor: i.user.id, lines: [`« ${next.text || '(vide)'} » · ${next.type} · ${next.presence}`] });
    }
    return i.update(v2(manage(i, s, changed ? 'Statut mis à jour.' : 'Statut inchangé.')));
  },

  bot_token: (i, id) => {
    const s = own(i, id);
    return s ? i.showModal(P.tokenModal(s.id)) : notFound(i);
  },

  changetoken_select: (i) => {
    const s = own(i, i.values[0]);
    return s ? i.showModal(P.tokenModal(s.id)) : notFound(i);
  },

  bot_token_modal: async (i, id) => {
    await i.deferReply();
    const s = own(i, id);
    if (!s) return i.editReply(v2([text('Bot introuvable ou abonnement expiré.')]));
    const token = i.fields.getTextInputValue('token').trim();
    if (token === config.token || data.subs.some(x => x.token === token && x.id !== s.id)) {
      return i.editReply(v2([text('Ce token est déjà utilisé.')]));
    }
    const old = s.token;
    s.token = token;
    const r = await runner.start(s);
    if (!r.ok) {
      // Le token est remis a l'ancienne valeur : la base n'a pas change.
      s.token = old;
      runner.writeConfig(s);
      if (old) runner.start(s);
      return i.editReply(v2([text(`## Échec\n${r.error}`)]));
    }
    save();
    botlog.log('token', { sub: s, actor: i.user.id, lines: [`Bot Discord **${r.name}**${s.appId ? ` (\`${s.appId}\`)` : ''} démarré avec le nouveau token`] });
    return i.editReply(v2([
      text('## Token enregistré'),
      sep(),
      text(`Le bot **${r.name}** est démarré.\nLe code source de votre bot est installé dans \`${config.buyerFolder}/${s.id}\`.`)
    ]));
  },

  bot_start: async (i, id) => {
    const s = own(i, id);
    if (!s) return notFound(i);
    await i.deferUpdate();
    let note;
    if (s.suspended) note = `${E.error} Bot suspendu par l'équipe.${s.suspendedReason ? ` (${s.suspendedReason})` : ''}`;
    else if (!s.token) note = `${E.error} Aucun token enregistré. Utilisez le bouton de mise à jour ou /changetoken.`;
    else {
      if (s.disabled !== false) { s.disabled = false; save(); }
      const r = await runner.start(s);
      note = r.ok ? `${E.success} Bot démarré.` : `${E.error} ${r.error}`;
      if (r.ok) botlog.log('start', { sub: s, actor: i.user.id });
    }
    return i.editReply(v2(manage(i, s, note)));
  },

  bot_restart: async (i, id) => {
    const s = own(i, id);
    if (!s) return notFound(i);
    await i.deferUpdate();
    let note;
    if (s.suspended) note = `${E.error} Bot suspendu par l'équipe.${s.suspendedReason ? ` (${s.suspendedReason})` : ''}`;
    else if (!s.token) note = `${E.error} Aucun token enregistré.`;
    else {
      if (s.disabled !== false) { s.disabled = false; save(); }
      const r = await runner.start(s);
      note = r.ok ? `${E.success} Bot redémarré.` : `${E.error} ${r.error}`;
      if (r.ok) botlog.log('restart', { sub: s, actor: i.user.id });
    }
    return i.editReply(v2(manage(i, s, note)));
  },

  bot_stop: async (i, id) => {
    const s = own(i, id);
    if (!s) return notFound(i);
    if (s.disabled !== true) { s.disabled = true; save(); }
    runner.stop(s.id);
    botlog.log('stop', { sub: s, actor: i.user.id });
    return i.update(v2(manage(i, s, `${E.success} Bot arrêté.`)));
  },

  bot_cart: (i) => {
    const s = S.getS(i.user.id);
    return i.reply(v2e(S.buildCart(s.cart, s.coupon)));
  },

  bot_renew: (i, id) => {
    const s = own(i, id);
    if (!s) return notFound(i);
    const m = S.maintenanceInfo();
    if (m) return i.reply(v2e([text('## Maintenance en cours'), sep(), text(m.message || 'Les renouvellements sont temporairement suspendus.')]));
    return i.update(v2(S.buildRenewDur(s, `bot_manage:${s.id}`)));
  },

  bot_update: (i, id) => {
    const s = own(i, id);
    return s ? i.showModal(P.updateModal(s.id)) : notFound(i);
  },

  bot_update_modal: async (i, id) => {
    await i.deferReply();
    const s = own(i, id);
    if (!s) return i.editReply(v2([text('Bot introuvable ou abonnement expiré.')]));
    const token = i.fields.getTextInputValue('token').trim();
    if (token && (token === config.token || data.subs.some(x => x.token === token && x.id !== s.id))) {
      return i.editReply(v2([text(`${E.error} Ce token est déjà utilisé.`)]));
    }
    const old = s.token;
    let diff;
    try {
      runner.stop(s.id);
      diff = runner.refreshSource(s);
    } catch (e) {
      return i.editReply(v2([text(`${E.error} ${e.message}`)]));
    }
    const names = arr => arr.slice(0, 8).map(f => `\`${f}\``).join(', ') + (arr.length > 8 ? ` et ${arr.length - 8} autre(s)` : '');
    const parts = [];
    if (diff.added.length) parts.push(`**Ajouté (${diff.added.length}) :** ${names(diff.added)}`);
    if (diff.changed.length) parts.push(`**Modifié (${diff.changed.length}) :** ${names(diff.changed)}`);
    if (diff.removed.length) parts.push(`**Supprimé (${diff.removed.length}) :** ${names(diff.removed)}`);
    const summary = parts.length ? parts.join('\n') : 'Aucun changement : votre bot était déjà à jour.';
    botlog.log('update', { sub: s, actor: i.user.id, lines: [`${diff.added.length} ajouté(s), ${diff.changed.length} modifié(s), ${diff.removed.length} supprimé(s)${token ? ' · nouveau token configuré' : ''}`] });
    if (token) s.token = token;
    if (!s.token) {
      save();
      return i.editReply(v2([text(`## Mise à jour\n${E.success} Code source mis à jour. Enregistrez un token avec \`/changetoken\` pour démarrer le bot.\n\n${summary}`)]));
    }
    s.disabled = false;
    const r = await runner.start(s);
    if (!r.ok) {
      if (token) {
        s.token = old;
        runner.writeConfig(s);
        if (old) runner.start(s);
      }
      save();
      return i.editReply(v2([text(`## Mise à jour\n${E.success} Code source mis à jour.\n${summary}\n${E.error} Démarrage impossible : ${r.error}`)]));
    }
    save();
    return i.editReply(v2([text(`## Mise à jour\n${E.success} Code source mis à jour et bot **${r.name}** redémarré${token ? ' avec le nouveau token' : ''}.\n\n${summary}`)]));
  },

  bot_code: (i, id) => {
    const s = own(i, id);
    if (!s) return notFound(i);
    return i.reply(v2e([text(`## Code de récupération\n\`${s.code}\`\n\n-# Utilisez \`/recupbot\` avec ce code sur un nouveau compte Discord si le vôtre est banni.`)]));
  },

  renew_pick: i => {
    const s = data.subs.find(x => x.id === Number(i.values[0]) && x.ownerId === i.user.id);
    if (!s) return notFound(i);
    const m = S.maintenanceInfo();
    if (m) return i.reply(v2e([text('## Maintenance en cours'), sep(), text(m.message || 'Les renouvellements sont temporairement suspendus.')]));
    return i.update(v2(S.buildRenewDur(s)));
  },

  renew_back: i => i.update(v2(S.buildRenewPick(i.user.id))),

  renew_dur: (i, id) => {
    const s = data.subs.find(x => x.id === Number(id) && x.ownerId === i.user.id);
    if (!s) return notFound(i);
    const m = S.maintenanceInfo();
    if (m) return i.reply(v2e([text('## Maintenance en cours'), sep(), text(m.message || 'Les renouvellements sont temporairement suspendus.')]));
    const months = Number(i.values[0]);
    const sess = S.getS(i.user.id);
    sess.renew = { items: [{ product: s.product, months, qty: 1, renewSubId: s.id }] };
    return i.update(v2(S.buildRecap(sess.renew.items, 'renew')));
  },

  avis_modal: async i => {
    const note = i.fields.getStringSelectValues('note')[0];
    const msg = i.fields.getTextInputValue('text').trim();
    try {
      const ch = i.client.channels.cache.get(config.channels.avis) ?? await i.client.channels.fetch(config.channels.avis);
      await ch.send(v2([
        text('## Nouvel avis'),
        sep(),
        text(`**Auteur :** <@${i.user.id}> (\`${i.user.username}\`)\n**Note :** ${note}/5\n\n${msg || '*Aucun commentaire.*'}`)
      ]));
    } catch (e) { console.error(e); }
    return i.reply(v2e([text('Merci pour votre avis.')]));
  }
};