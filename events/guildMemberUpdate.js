const { Events } = require('discord.js');
const config = require('../config');
const { text, v2 } = require('../utils/ui');

const BOOST_CHANNEL_ID = '1585065916658487556';

module.exports = {
  name: Events.GuildMemberUpdate,
  async execute(before, after) {
    // Uniquement au moment où le membre commence à booster.
    if (before.partial || before.premiumSinceTimestamp || !after.premiumSinceTimestamp) return;
    const channelId = config.channels?.boost || BOOST_CHANNEL_ID;
    const channel = after.guild.channels.cache.get(channelId);
    if (!channel) return;
    try {
      await channel.send({
        ...v2([text(`<@${after.id}> Merci d'avoir boost le serveur !`)]),
        allowedMentions: { users: [after.id] }
      });
    } catch (e) {
      console.error('[boost]', e.message);
    }
  }
};
