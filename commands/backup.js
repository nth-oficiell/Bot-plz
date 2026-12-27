const fs = require('fs');
const path = require('path');
const { SlashCommandBuilder, AttachmentBuilder } = require('discord.js');
const config = require('../config');
const { text, sep, file: joint, v2e, v2eph } = require('../utils/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('backup')
    .setDescription('Recevoir une sauvegarde de data/db.json en privé (owners)'),
  execute: i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    const file = path.join(__dirname, '..', 'data', 'db.json');
    if (!fs.existsSync(file)) return i.reply(v2e([text('Fichier de base de données introuvable.')]));
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    // Jamais en public : le fichier contient les tokens de tous les bots.
    return i.reply({
      ...v2eph([text('## Sauvegarde de la base de données'), sep(), text('Le fichier `data/db.json` est joint à ce message.\n\n-# Attention : ce fichier contient les tokens et les données des clients.'), joint(`db-backup-${stamp}.json`)]),
      files: [new AttachmentBuilder(file, { name: `db-backup-${stamp}.json` })]
    });
  }
};
