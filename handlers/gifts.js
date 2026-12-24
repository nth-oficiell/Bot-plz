const { text, sep, ts, v2, v2eph } = require('../utils/ui');
const { isBlacklisted } = require('../utils/blacklist');
const G = require('../utils/gifts');

const editTimers = new Map();

const botSteps = sub => `Ton bot **${sub.product}** (n°${sub.id}) expire <t:${ts(sub.expiresAt)}:R>.\nUtilise \`/mybots\` pour le voir, puis \`/changetoken\` pour le démarrer.`;

module.exports = {
  gift_cal: async (i, id) => {
    if (i.user.bot) return;
    if (isBlacklisted(i.user.id)) return i.reply(v2eph([text('Tu ne peux pas recevoir de cadeau.')]));
    const r = G.claimCalendar(id, i.user.id);
    if (!r.ok) {
      if (r.closed) {
        const c = G.state().calendars[id];
        if (c) await i.message.edit(G.calendarView(c)).catch(() => {});
      }
      return i.reply(v2eph([text(r.error)]));
    }
    await i.reply(v2eph([text('## 🎁 Joyeux Noël !'), sep(), text(`Tu as reçu **${G.durationText(r.cal)}** d'essai d'un bot **${r.sub.product}**.\n${botSteps(r.sub)}`)]));
    // Met à jour le compteur sans spammer l'API : au plus une édition toutes les 5 secondes.
    const c = r.cal;
    if (!editTimers.has(c.id)) {
      const t = setTimeout(() => { editTimers.delete(c.id); i.message.edit(G.calendarView(c)).catch(() => {}); }, 5000);
      t.unref?.();
      editTimers.set(c.id, t);
    }
    i.user.send(v2([text('## 🎁 Cadeau du calendrier'), sep(), text(botSteps(r.sub))])).catch(() => {});
  },

  gift_drop: async (i, id) => {
    if (i.user.bot) return;
    if (isBlacklisted(i.user.id)) return i.reply(v2eph([text('Tu ne peux pas participer à ce drop.')]));
    const r = G.claimDrop(id, i.user.id);
    if (!r.ok) return i.reply(v2eph([text(r.error)]));
    await i.update(G.dropView(r.drop));
    const lines = [`Tu as remporté le drop : ${G.dropPrize(r.drop)}.`];
    if (r.sub) lines.push(botSteps(r.sub));
    if (r.drop.prize) lines.push(`Pour recevoir **${r.drop.prize}**, ouvre un ticket au support ou contacte le staff.`);
    await i.followUp(v2eph([text('## 🏆 Bravo !'), sep(), text(lines.join('\n'))])).catch(() => {});
    i.user.send(v2([text('## 🏆 Drop gagné'), sep(), text(lines.join('\n'))])).catch(() => {});
  }
};
