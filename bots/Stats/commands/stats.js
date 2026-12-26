const { SlashCommandBuilder } = require('discord.js');
const views = require('../src/views');

module.exports = {
  data: new SlashCommandBuilder().setName('stats').setDescription('Tes stats ou celles d’un membre : messages, vocal, classements')
    .addUserOption(o => o.setName('membre').setDescription('Le membre (toi par défaut)')),
  async execute(i) {
    const user = i.options.getUser('membre') || i.user;
    const member = await i.guild.members.fetch(user.id).catch(() => null);
    if (!member) return i.reply(views.note('Ce membre ne fait pas partie du serveur.'));
    await i.deferReply();
    return i.editReply(await views.user(member, 'g', i.user.id));
  },
};
