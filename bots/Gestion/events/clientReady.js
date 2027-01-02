const giveaway = require('../src/giveaway');
const tempvoice = require('../src/tempvoice');

const safe = async (label, fn) => {
  try { await fn(); } catch (e) { console.error(`[${label}]`, e); }
};

module.exports = {
  name: 'clientReady',
  async execute(client) {
    client.cmdStats = (gid, n) => require('../src/cmdstats').series(gid, n);
    safe('emojis', () => require('../src/appemojis').install(client)); // sans await
    safe('emojis des panneaux', () => client.copyEmojis?.(require('../src/panneaux').EMOJIS));
    safe('roleperso', () => require('../src/roleperso').start(client));
    safe('giveaway', () => giveaway.start(client));
    safe('tickets', () => require('../src/ticketplus').start(client)); // relance des membres qui ne répondent plus
    safe('temprole', () => require('../src/salonsroles').start(client));
    safe('invites', () => require('../src/invites').init(client));
    safe('voicestats', () => require('../src/voicestats').resume(client)); // compte les membres déjà en vocal
    safe('live', () => require('../src/live').start(client)); // classements en direct
    safe('compteur', () => require('../src/compteur').start(client));
    safe('status', () => require('../src/owner').start(client));
    await safe('tempvoice sweep', () => tempvoice.sweep(client));
    safe('bump', () => require('../src/communaute').startBumpTimer(client));
    safe('staff', () => require('../src/staff').restore(client));
    safe('quota', () => require('../src/quota').start(client));
    safe('annonces', () => require('../src/annonces').start(client));
    safe('programmes', () => require('../src/programmes').restore(client));
    safe('rappels', () => require('../src/social').restore(client));
    safe('autoclear', () => require('../src/autoclear').start(client));
    safe('tempban', () => require('../src/tempbans').restore(client));
    safe('tempmute', () => require('../src/tempmutes').restore(client));
    safe('protections', () => require('../src/demenage').schedule(client));
  },
};
