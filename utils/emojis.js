// Remplace les emojis classiques du manager par ceux du pack ajouté à son application.
// Ils sont retrouvés par le numéro au début de leur nom, sans ID à copier.
// Si un emoji du pack manque sur l'application, le manager l'installe lui-même avec
// l'image du dépôt (bots/Gestion publique/assets/emojis) avant de l'utiliser.
const fs = require('fs');
const path = require('path');
const config = require('../config');

// clé de config.emojis -> [numéro, fichier image du pack]
const PACK = {
  title: ['294025', '294025-staff.png'],
  crown: ['861752', '861752-staff.png'],
  gear: ['984149', '984149-edit.png'],
  back: ['755819', '755819-back.png'],
  invite: ['373988', '373988-mail.png'],
  update: ['858081', '858081-nextpage.png'],
  token: ['184723', '184723-locked.png'],
  link: ['926683', '926683-website.png'],
  minus: ['793645', '793645-subtract.png'],
  error: ['187302', '187302-ban.png'],
  success: ['411785', '411785-whitetick.png'],
};

const PACK_DIR = path.join(__dirname, '..', 'bots', 'Gestion publique', 'assets', 'emojis');

async function load(client) {
  const all = await client.application.emojis.fetch();
  let applied = 0;
  for (const [key, [number, file]] of Object.entries(PACK)) {
    let e = all.find(x => x.name.startsWith(number));
    if (!e) {
      try {
        const name = `${number}${path.basename(file, '.png').replace(/^\d+-?/, '')}`;
        const attachment = fs.readFileSync(path.join(PACK_DIR, file));
        e = await client.application.emojis.create({ name, attachment });
        console.log(`[emojis] ${key} installé sur l'application : ${e.name}`);
      } catch (err) {
        console.warn(`[emojis] ${key} (${number}) : ${err.message}`);
      }
    }
    if (e) {
      config.emojis[key] = e.toString();
      applied++;
    } else {
      console.warn(`[emojis] introuvable pour "${key}" (${number}) : emoji classique gardé`);
    }
  }
  console.log(`[emojis] pack appliqué : ${applied}/${Object.keys(PACK).length}`);
}

module.exports = { load, PACK };
