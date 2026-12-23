const { box, text, sep, payload } = require('../utils/ui');
const botconfig = require('../utils/botconfig');

function usage(PREFIX, cmd) {
  const args = (cmd.args || []).map(a => (a.required ? `<${a.name}>` : `[${a.name}]`)).join(' ');
  return `${PREFIX}${cmd.name}${args ? ` ${args}` : ''}`;
}

module.exports = {
  name: 'onepage',
  description: 'Afficher toutes les commandes du bot sur une seule page',
  access: 'public',
  args: [],
  async run(ctx) {
    const PREFIX = botconfig.prefix();
    const all = [...require('./index')].sort((a, b) => a.name.localeCompare(b.name));
    const lines = all.map(c => `· **\`${usage(PREFIX, c)}\`**${c.slash === false ? ' *(préfixe uniquement)*' : ''} — ${c.description}`);
    const c = box();
    text(c, `## Toutes les commandes\n**Commandes :** ${all.length} · **Préfixe :** ${PREFIX}`);
    sep(c);
    text(c, lines.join('\n').slice(0, 3400));
    sep(c);
    text(c, '-# © Glow Bots');
    return ctx.reply(payload(c));
  },
};
