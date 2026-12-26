// Remplace les emojis classiques du manager par ceux du pack ajouté à son application.
// Ils sont retrouvés par le numéro au début de leur nom, sans ID à copier.
const config = require('../config');

const PACK = {
  title: '294025', crown: '861752', gear: '984149', back: '755819', invite: '373988',
  update: '858081', token: '184723', link: '926683', minus: '793645', error: '187302', success: '411785',
};

async function load(client) {
  const all = await client.application.emojis.fetch();
  for (const [key, number] of Object.entries(PACK)) {
    const e = all.find(x => x.name.startsWith(number));
    if (e) config.emojis[key] = e.toString();
    else console.warn(`[emojis] introuvable pour "${key}" (${number}) : emoji classique gardé`);
  }
}

module.exports = { load };
