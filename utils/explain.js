// Dit en clair pourquoi une action a raté, à partir de l'erreur renvoyée par Discord.
// Les bots y accèdent par globalThis.__glowWhy (ils ne peuvent pas charger les fichiers du manager).
const { ContainerBuilder, TextDisplayBuilder, MessageFlags } = require('discord.js');

const CODES = {
  10003: 'Ce salon n’existe plus.',
  10007: 'Cette personne n’est plus sur le serveur.',
  10008: 'Ce message n’existe plus.',
  10011: 'Ce rôle n’existe plus.',
  10013: 'Utilisateur introuvable.',
  10014: 'Cet emoji n’existe plus.',
  10026: 'Cette personne n’est pas bannie.',
  30005: 'Le serveur a déjà 250 rôles, le maximum chez Discord.',
  30007: 'Ce salon a déjà 15 webhooks, le maximum chez Discord.',
  30008: 'Le serveur n’a plus de place pour un emoji.',
  30013: 'Le serveur a déjà 500 salons, le maximum chez Discord.',
  40005: 'Le fichier est trop lourd pour Discord.',
  50007: 'Cette personne a fermé ses messages privés.',
  50034: 'Discord ne laisse pas supprimer en groupe les messages de plus de 14 jours.',
  50035: 'Discord a refusé une des valeurs : texte trop long, lien ou emoji invalide.',
  60003: 'Ce serveur demande la double authentification (A2F) au propriétaire du bot.',
};

// La permission qui manque, devinée avec l'adresse demandée à Discord.
function permission(e) {
  const url = String(e.url || '').replace(/^.*\/api(\/v\d+)?/, '').split('?')[0], method = String(e.method || '').toUpperCase();
  const body = e.requestBody?.json || {};
  if (/^\/guilds\/\d+\/(bans|bulk-ban)/.test(url)) return 'Bannir des membres';
  if (/\/members\/\d+\/roles\//.test(url) || /^\/guilds\/\d+\/roles/.test(url)) return 'Gérer les rôles';
  if (/^\/guilds\/\d+\/members\//.test(url)) {
    if (method === 'DELETE') return 'Expulser des membres';
    if ('communication_disabled_until' in body) return 'Exclure temporairement des membres';
    if ('nick' in body) return 'Gérer les pseudos';
    if ('channel_id' in body) return 'Déplacer des membres';
    if ('mute' in body) return 'Rendre les membres muets';
    if ('deaf' in body) return 'Mettre en sourdine des membres';
    return 'Gérer les rôles';
  }
  if (/\/audit-logs/.test(url)) return 'Voir les logs du serveur';
  if (/\/webhooks/.test(url)) return 'Gérer les webhooks';
  if (/\/(emojis|stickers)/.test(url)) return 'Gérer les expressions';
  if (/\/reactions/.test(url)) return method === 'PUT' ? 'Ajouter des réactions' : 'Gérer les messages';
  if (/\/pins/.test(url)) return 'Épingler des messages';
  if (/\/messages/.test(url)) return method === 'POST' && !/bulk-delete/.test(url) ? 'Envoyer des messages' : method === 'GET' ? 'Voir les anciens messages' : 'Gérer les messages';
  if (/\/permissions\//.test(url)) return 'Gérer les rôles';
  if (/\/invites/.test(url)) return method === 'POST' ? 'Créer une invitation' : 'Gérer le serveur';
  if (/\/threads/.test(url)) return 'Créer des fils';
  if (/^\/channels\/\d+$/.test(url) || /^\/guilds\/\d+\/channels/.test(url)) return 'Gérer les salons';
  if (/^\/guilds\/\d+$/.test(url)) return 'Gérer le serveur';
  return null;
}

// Une phrase, ou null si l'erreur ne vient pas de Discord.
function why(e) {
  const code = Number(e?.code);
  if (code === 50013) {
    const p = permission(e);
    // Bannir, donner un rôle, changer un pseudo : le rôle du bot compte autant que la permission.
    const rank = p && /rôles|membres|pseudos/i.test(p) ? ', ou mon rôle est placé trop bas dans la liste des rôles' : '';
    return p ? `Il me manque la permission « ${p} »${rank}.` : 'Il me manque une permission, ou mon rôle est placé trop bas dans la liste des rôles.';
  }
  if (code === 50001) return /^.*\/channels\//.test(String(e.url || '')) ? 'Je n’ai pas accès à ce salon.' : 'Je n’ai pas accès à ça sur ce serveur.';
  if (CODES[code]) return CODES[code];
  if (Number(e?.status) >= 500 || Number(e?.status) === 429) return 'Discord répond mal en ce moment. Réessaie dans une minute.';
  return null;
}

const message = (text, flags = 0) => ({
  components: [new ContainerBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(text))],
  flags: MessageFlags.IsComponentsV2 | flags,
  allowedMentions: { parse: [] },
});

// Répond à une commande ou un bouton qui vient de rater. Sans ça, « réfléchit… » reste affiché pour toujours.
// `late` : le dire aussi quand une réponse est déjà partie.
async function answer(i, e, { late = false } = {}) {
  if (!i?.isRepliable?.() || (i.replied && !late)) return;
  const text = why(e) || 'Une erreur est survenue. Elle est notée, réessaie dans un instant.';
  try {
    if (i.replied) await i.followUp(message(text, MessageFlags.Ephemeral));
    else if (!i.deferred) await i.reply(message(text, MessageFlags.Ephemeral));
    // Après deferUpdate, modifier la réponse effacerait le panneau : on écrit à côté.
    else if (i.ephemeral == null) await i.followUp(message(text, MessageFlags.Ephemeral));
    else { const { components, allowedMentions } = message(text); await i.editReply({ components, allowedMentions, flags: MessageFlags.IsComponentsV2 }); }
  } catch {}
}

globalThis.__glowWhy = why;
globalThis.__glowAnswer = answer; // pour les bots donnés par un bot Manager

module.exports = { why, answer };
