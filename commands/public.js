const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { data, save } = require('../utils/db');
const { text, sep, v2 } = require('../utils/ui');
const S = require('../utils/shop');

const store = () => (data.publicBots ??= {});
const keyOf = name => String(name || '').trim().toLowerCase().slice(0, 60);
const validLink = link => {
  try {
    const u = new URL(String(link || '').trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? String(link).trim() : null;
  } catch { return null; }
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('public')
    .setDescription('Gérer les bots publics')
    .addSubcommand(sc => sc.setName('ajouter')
      .setDescription('Rendre un bot public ou modifier son lien')
      .addStringOption(o => o.setName('nom').setDescription('Nom du bot').setRequired(true).setAutocomplete(true).setMaxLength(60))
      .addStringOption(o => o.setName('lien').setDescription('Lien du bot (invitation, site...)').setRequired(true).setMaxLength(500)))
    .addSubcommand(sc => sc.setName('retirer')
      .setDescription('Retirer un bot de la liste publique')
      .addStringOption(o => o.setName('nom').setDescription('Nom du bot').setRequired(true).setAutocomplete(true).setMaxLength(60))),

  autocomplete: i => {
    try {
      const q = String(i.options.getFocused() || '').toLowerCase();
      const names = new Set([...Object.values(store()).map(b => b?.name).filter(Boolean), ...S.products()]);
      return i.respond([...names].filter(n => n.toLowerCase().includes(q)).slice(0, 25).map(n => ({ name: n.slice(0, 100), value: n })));
    } catch { return i.respond([]); }
  },

  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) {
      return i.reply(v2([text('Cette commande est réservée aux owners.')]));
    }
    const sub = i.options.getSubcommand();
    const bots = store();
    if (sub === 'ajouter') {
      const name = String(i.options.getString('nom', true) || '').trim().slice(0, 60);
      const link = validLink(i.options.getString('lien', true));
      if (!name) return i.reply(v2([text('Nom invalide.')]));
      if (!link) return i.reply(v2([text('Lien invalide : utilise un lien qui commence par http:// ou https://.')]));
      const key = keyOf(name);
      if (!key) return i.reply(v2([text('Nom invalide.')]));
      const existed = !!bots[key];
      bots[key] = { name, link, addedBy: i.user.id, addedAt: Date.now() };
      save();
      return i.reply(v2([
        text(existed ? 'Bot public mis à jour' : 'Bot public ajouté'),
        sep(),
        text(`**${name}**\n${link}\n\n-# Visible avec \`/pub\`.`)
      ]));
    }
    if (sub === 'retirer') {
      const key = keyOf(i.options.getString('nom', true));
      const current = bots[key];
      if (!current) return i.reply(v2([text('Bot public introuvable.')]));
      delete bots[key];
      save();
      return i.reply(v2([text(`Le bot public **${current.name}** a été retiré.`)]));
    }
    return i.reply(v2([text('Action inconnue.')]));
  }
};
