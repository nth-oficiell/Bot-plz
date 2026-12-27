const { text, sep, ts, v2, v2eph } = require('../utils/ui');
const { isBlacklisted } = require('../utils/blacklist');
const G = require('../utils/gifts');


const botSteps = sub => `Ton bot **${sub.product}** (n°${sub.id}) expire <t:${ts(sub.expiresAt)}:R>.\nUtilise \`/mybots\` pour le voir, puis \`/changetoken\` pour le démarrer.`;

module.exports = {
  gift_cal: async (i, id) => {
    if (i.user.bot) return;
    if (isBlacklisted(i.user.id)) return i.reply(v2eph([text('Tu ne peux pas recevoir de cadeau.')]));
    const r = G.claimCalendar(id, i.user.id);
    if (!r.ok) {
      const c = G.state().calendars[id];
      // Le cadeau est fini : on grise le bouton (via l'interaction, sans dépendre du cache du salon).
      if (r.closed && c) {
        await i.update(G.calendarView(c));
        return i.followUp(v2eph([text(r.error)]));
      }
      return i.reply(v2eph([text(r.error)]));
    }
    // Met à jour le compteur du message tout de suite, puis répond en privé à la personne.
    // Le bot est déjà donné : si le panneau a disparu, la personne reçoit quand même sa confirmation.
    const success = v2eph([text('## 🎁 Joyeux Noël !'), sep(), text(`Tu as reçu **${G.durationText(r.cal)}** d'essai d'un bot **${r.sub.product}**.\n${botSteps(r.sub)}`)]);
    const shown = r.cal.claimed.length;
    const updated = await i.update(G.calendarView(r.cal)).then(() => true).catch(() => false);
    if (updated) {
      await i.followUp(success).catch(() => {});
      // Deux clics très rapprochés : on renvoie le compteur le plus récent pour qu'une ancienne version ne reste pas affichée.
      if (r.cal.claimed.length !== shown) await i.editReply(G.calendarView(r.cal)).catch(() => {});
    } else if (!i.replied && !i.deferred) await i.reply(success).catch(() => {});
    else await i.followUp(success).catch(() => {});
    i.user.send(v2([text('## 🎁 Cadeau du calendrier'), sep(), text(botSteps(r.sub))])).catch(() => {});
  },

  gift_dropmodal: async (i, key) => {
    const { pending } = require('../commands/drop');
    const p = pending.get(key);
    if (!p) return i.reply(v2eph([text('Ce formulaire a expiré, relance `/drop lancer`.')]));
    pending.delete(key);
    const d = G.createDrop({ ...p, title: i.fields.getTextInputValue('title').trim(), message: i.fields.getTextInputValue('message').trim(), by: i.user.id });
    if (d.scheduledAt) {
      return i.reply(v2eph([text('## Drop programmé'), sep(), text(`À gagner : ${G.dropPrize(d)}\nIl sera envoyé dans <#${p.channelId}> le <t:${ts(d.scheduledAt)}:F> (<t:${ts(d.scheduledAt)}:R>)${d.pingRoleId ? ` avec un ping <@&${d.pingRoleId}>` : ''}.\n-# \`/drop programmes\` pour voir ou annuler les drops prévus.`)]));
    }
    let msg;
    try { msg = await G.postDrop(i.client, d); }
    catch {
      delete G.state().drops[d.id];
      require('../utils/db').save();
      return i.reply(v2eph([text(`Impossible d'envoyer le drop dans <#${p.channelId}> : vérifie mes permissions.`)]));
    }
    return i.reply(v2eph([text('## Drop lancé'), sep(), text(`À gagner : ${G.dropPrize(d)}\nDans <#${p.channelId}>${d.pingRoleId ? ` avec un ping <@&${d.pingRoleId}>` : ''}, le premier qui clique gagne.\n[Voir le message](${msg.url})`)]));
  },

  gift_droprole: async i => {
    if (!i.guild || i.user.bot) return;
    const roleId = G.dropRoleId(i.guild.id);
    const member = i.member?.roles?.cache ? i.member : await i.guild.members.fetch(i.user.id).catch(() => null);
    if (!roleId || !member) return i.reply(v2eph([text('Le rôle des drops n\'existe plus. Un owner peut le recréer avec `/drop role`.')]));
    const has = member.roles.cache.has(roleId);
    try { has ? await member.roles.remove(roleId, 'Rôle des drops') : await member.roles.add(roleId, 'Rôle des drops'); }
    catch { return i.reply(v2eph([text('Je n\'arrive pas à changer ton rôle : mon rôle doit être au-dessus du rôle des drops.')])); }
    return i.reply(v2eph([text(has ? `🔕 Tu ne seras plus pingé aux drops (<@&${roleId}> retiré).` : `🔔 Tu seras pingé à chaque drop (<@&${roleId}> ajouté).`)]));
  },

  gift_drop: async (i, id) => {
    if (i.user.bot) return;
    if (isBlacklisted(i.user.id)) return i.reply(v2eph([text('Tu ne peux pas participer à ce drop.')]));
    const r = G.claimDrop(id, i.user.id);
    if (!r.ok) return i.reply(v2eph([text(r.error)]));
    // Le lot est déjà donné : même si le panneau ne se met pas à jour, la personne reçoit sa confirmation.
    await i.update(G.dropView(r.drop)).catch(() => i.message?.edit(G.dropView(r.drop)).catch(() => {}));
    const lines = [`Tu as remporté le drop : ${G.dropPrize(r.drop)}.`];
    if (r.sub) lines.push(botSteps(r.sub));
    if (r.drop.prize) lines.push(`Pour recevoir **${r.drop.prize}**, ouvre un ticket au support ou contacte le staff.`);
    await i.followUp(v2eph([text('## 🏆 Bravo !'), sep(), text(lines.join('\n'))])).catch(() => {});
    i.user.send(v2([text('## 🏆 Drop gagné'), sep(), text(lines.join('\n'))])).catch(() => {});
  }
};
