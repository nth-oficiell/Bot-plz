const store = require('../src/store');
const ranks = require('../src/ranks');
const annonces = require('../src/annonces');

// Un rang donné ou enlevé à la main dans Discord : la liste du staff suit.
module.exports = {
  name: 'guildMemberUpdate',
  execute(before, after) {
    ranks.seen(after.guild, after.id);
    const g = store.get(after.guild.id);
    if (!g.board) return;
    if (before.partial || g.cats.some(c => c.roles.some(id => before.roles.cache.has(id) !== after.roles.cache.has(id)))) annonces.refresh(after.guild);
  },
};
