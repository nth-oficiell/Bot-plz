// Derniers messages supprimes par salon (commande +snipe). Conserve en memoire.
const MAX = 25;
const deleted = new Map();

function push(channelId, item) {
  const arr = deleted.get(channelId) || [];
  arr.unshift(item);
  if (arr.length > MAX) arr.length = MAX;
  deleted.set(channelId, arr);
}

function onDelete(message) {
  if (!message?.guild || !message.author || message.author.bot) return;
  const attachments = message.attachments?.size || 0;
  if (!message.content && !attachments) return;
  push(message.channelId, {
    authorId: message.author.id,
    authorTag: message.author.tag,
    content: message.content || '',
    attachments: attachments ? [...message.attachments.values()].map(a => a.url) : [],
    at: Date.now()
  });
}

function getDeleted(channelId) {
  return deleted.get(channelId) || [];
}

function clear(channelId) {
  deleted.delete(channelId);
}

module.exports = { onDelete, getDeleted, clear };
