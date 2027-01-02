const db = require('./db');
const { box, text, sep, payload, formatDuration, footer } = require('./ui');

async function applyPunishment(member, p, reason) {
  try {
    switch (p.type) {
      case 'mute':
        await member.timeout(Math.min(p.duration || 600000, 28 * 864e5), reason);
        return `Mute ${formatDuration(p.duration || 600000)}`;
      case 'kick':
        await member.kick(reason);
        return 'Kick';
      case 'ban':
        await member.ban({ reason, deleteMessageSeconds: 3600 });
        return 'Ban';
      case 'derank': {
        // @everyone est implicite, les roles geres ou au-dessus du bot ne peuvent pas etre retires.
        const keep = member.roles.cache.filter((r) => r.id !== member.guild.id && (r.managed || !r.editable || p.keep?.includes(r.id)));
        await member.roles.set(keep, reason);
        return 'Derank';
      }
      default:
        return null;
    }
  } catch (err) {
    return `Échec (${err.message})`;
  }
}

// `message` : un message déjà prêt, à la place du titre et des lignes.
async function sendLog(guild, { title, lines, color = 0xed4245, message = null }) {
  const g = db.guild(guild.id);
  if (!g.logChannel) return;
  const ch = guild.channels.cache.get(g.logChannel);
  if (!ch) return;
  if (message) return void await ch.send(message).catch(() => {});
  const c = box(color);
  text(c, `## ${title}`);
  sep(c);
  text(c, lines.join('\n'));
  await ch.send(payload(footer(c))).catch(() => {});
}

module.exports = { applyPunishment, sendLog };
