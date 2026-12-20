const { PermissionFlagsBits } = require('discord.js');

const MAX_LEN = 2000;

// Repartit les mentions dans le moins de messages possible (2000 caracteres maximum par message).
function buildChunks(ids, maxLen = MAX_LEN) {
  const chunks = [];
  let cur = '';
  for (const id of ids) {
    const tag = `<@${id}>`;
    if (!cur) cur = tag;
    else if (cur.length + 1 + tag.length <= maxLen) cur += ` ${tag}`;
    else {
      chunks.push(cur);
      cur = tag;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

async function run(message) {
  const guild = message.guild;
  const member = message.member || await guild.members.fetch(message.author.id).catch(() => null);
  // Meme regle que Discord : il faut la permission Mentionner @everyone (ou Administrateur).
  const allowed = !!member?.permissions?.has?.(PermissionFlagsBits.MentionEveryone);
  await message.delete().catch(() => {});
  if (!allowed) {
    const warn = await message.channel.send({ content: 'Permission requise : Mentionner @everyone.', allowedMentions: { parse: [] } }).catch(() => null);
    if (warn?.delete) {
      const t = setTimeout(() => { warn.delete().catch(() => {}); }, 4000);
      if (t.unref) t.unref();
    }
    return { ok: false, reason: 'permission' };
  }
  let members;
  try {
    members = await guild.members.fetch();
  } catch {
    members = guild.members.cache;
  }
  const ids = [...members.values()]
    .filter(m => !m.user?.bot)
    .map(m => m.user?.id || m.id)
    .filter(Boolean);
  if (!ids.length) return { ok: false, reason: 'empty' };
  const chunks = buildChunks(ids);
  for (const content of chunks) {
    await message.channel.send({ content, allowedMentions: { parse: ['users'] } }).catch(() => {});
  }
  return { ok: true, messages: chunks.length, members: ids.length };
}

module.exports = { MAX_LEN, buildChunks, run };
