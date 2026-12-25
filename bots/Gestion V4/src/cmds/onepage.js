const { payload, COLORS, settings } = require('../core');

module.exports = [
  {
    name: 'onepage', description: 'Afficher toutes les commandes du bot sur une seule page', category: 'general',
    execute: ctx => {
      const prefix = require('../prefix');
      const help = require('../help');
      const p = settings.getPrefix(ctx.guild.id);
      const all = prefix.list();
      const used = new Set();
      const line = list => list.map(c => `${p}${c.name}`).join(' · ');
      const groups = help.ORDER.map(key => {
        const list = all.filter(c => c.category === key).sort((a, b) => a.name.localeCompare(b.name));
        for (const c of list) used.add(c.name);
        if (!list.length) return null;
        return `__**${help.CATS[key].label}**__\n${line(list)}`;
      }).filter(Boolean);
      const extra = all.filter(c => !used.has(c.name)).sort((a, b) => a.name.localeCompare(b.name));
      if (extra.length) groups.push(`__**Autres**__\n${line(extra)}`);
      // Découpe en plusieurs messages si la liste dépasse la limite de texte d'un container.
      const bodies = [];
      let cur = groups.shift() || '';
      for (const g of groups) {
        if (cur.length + g.length + 2 > 3700) { bodies.push(cur); cur = g; } else cur += `\n\n${g}`;
      }
      bodies.push(cur);
      return (async () => {
        for (let i = 0; i < bodies.length; i++) {
          await ctx.channel.send(payload({
            title: bodies.length > 1 ? `Toutes les commandes (${i + 1}/${bodies.length})` : 'Toutes les commandes',
            body: bodies[i],
            color: COLORS.gray,
            footer: `Préfixe actuel : ${p} • © Glow Bots`
          }));
        }
      })();
    }
  }
];
