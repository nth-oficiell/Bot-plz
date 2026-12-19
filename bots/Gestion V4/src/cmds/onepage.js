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
      const groups = help.ORDER.map(key => {
        const list = all.filter(c => c.category === key).sort((a, b) => a.name.localeCompare(b.name));
        for (const c of list) used.add(c.name);
        if (!list.length) return null;
        return `**${help.CATS[key].label} (${list.length})**\n${list.map(c => `\`${p}${c.name}\``).join(', ')}`;
      }).filter(Boolean);
      const extra = all.filter(c => !used.has(c.name));
      if (extra.length) groups.push(`**Autres (${extra.length})**\n${extra.map(c => `\`${p}${c.name}\``).join(', ')}`);
      const body = [
        `**Commandes :** ${all.length} · **Préfixe :** \`${p}\``,
        '',
        groups.join('\n\n')
      ].join('\n');
      return ctx.channel.send(payload({
        title: 'Toutes les commandes',
        body,
        color: COLORS.gray,
        footer: '© NexStudio'
      }));
    }
  }
];
