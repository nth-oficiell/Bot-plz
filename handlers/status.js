const { text, v2e } = require('../utils/ui');
const { isStaff } = require('../utils/perms');
const S = require('../utils/status');

module.exports = {
  verifapi_refresh: async i => {
    if (!isStaff(i.member, i.user)) return i.reply(v2e([text('Cette action est réservée au staff.')]));
    await i.deferUpdate();
    const results = await S.runChecks(i.client, i.guild);
    return i.editReply(S.reportPayload(results));
  }
};
