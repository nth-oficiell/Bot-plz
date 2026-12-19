const fs = require('fs');
const path = require('path');
const { SlashCommandBuilder, AttachmentBuilder } = require('discord.js');
const config = require('../config');
const { text, sep, v2e } = require('../utils/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('backup')
    .setDescription('Recevoir une sauvegarde de data/db.json en privé (owners)'),
  execute: i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    const file = path.join(__dirname, '..', 'data', 'db.json');
    if (!fs.existsSync(file)) return i.reply(v2e([text('Fichier de base de données introuvable.')]));
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    return i.reply({
      ...v2e([text('## Sauvegarde de la base de données'), sep(), text('Le fichier `data/db.json` est joint à ce message.\n\n-# Attention : ce fichier contient les tokens et les données des clients.')]),
      files: [new AttachmentBuilder(file, { name: `db-backup-${stamp}.json` })]
    });
  }
};
