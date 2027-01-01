const db = require("./db");

// Liste blanche par serveur : ces membres peuvent utiliser les commandes réservées au propriétaire du bot.
const listOf = (guildId) => db.get().wl?.[guildId] || [];
const has = (guildId, userId) => listOf(guildId).includes(userId);

// Renvoie false si rien ne change (déjà présent / absent).
function set(guildId, userId, add) {
    if (has(guildId, userId) === add) return false;
    const data = db.get();
    (data.wl ??= {})[guildId] = add ? [...listOf(guildId), userId] : listOf(guildId).filter(id => id !== userId);
    db.save();
    return true;
}

module.exports = { has, set };
