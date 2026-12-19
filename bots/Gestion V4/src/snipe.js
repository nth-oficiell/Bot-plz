const MAX = 25;
const deleted = new Map();
const edited = new Map();

function push(map, channelId, item) {
  const arr = map.get(channelId) || [];
  arr.unshift(item);
  if (arr.length > MAX) arr.length = MAX;
  map.set(channelId, arr);
}

function onDelete(message) {
  if (!message?.guild || !message.author || message.author.bot) return;
  if (!message.content && !message.attachments?.size) return;
  push(deleted, message.channelId, {
    authorId: message.author.id,
    authorTag: message.author.tag,
    content: message.content || '',
    attachments: message.attachments?.map(a => a.url) || [],
    at: Date.now()
  });
}

function onEdit(oldMessage, newMessage) {
  if (!newMessage?.guild || !newMessage.author || newMessage.author.bot) return;
  const before = oldMessage?.content || '';
  const after = newMessage.content || '';
  if (before === after) return;
  push(edited, newMessage.channelId, {
    authorId: newMessage.author.id,
    authorTag: newMessage.author.tag,
    before,
    after,
    at: Date.now()
  });
}

function getDeleted(channelId) {
  return deleted.get(channelId) || [];
}

function getEdited(channelId) {
  return edited.get(channelId) || [];
}

function clear(channelId) {
  deleted.delete(channelId);
  edited.delete(channelId);
}

module.exports = { onDelete, onEdit, getDeleted, getEdited, clear };
