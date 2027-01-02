const { ChannelType, SlashCommandBuilder } = require('discord.js');

function toSlash(cmd) {
  const b = new SlashCommandBuilder().setName(cmd.name).setDescription(cmd.description).setDMPermission(false);
  for (const a of cmd.args || []) {
    const base = (o) => o.setName(a.name).setDescription(a.description).setRequired(!!a.required);
    if (a.type === 'user') b.addUserOption(base);
    else if (a.type === 'role') b.addRoleOption(base);
    else if (a.type === 'channel') b.addChannelOption((o) => base(o).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement));
    else b.addStringOption((o) => { base(o); if (a.choices) o.addChoices(...a.choices); return o; });
  }
  return b;
}

function fromSlash(cmd, i) {
  const args = {};
  for (const a of cmd.args || []) {
    if (a.type === 'user') args[a.name] = i.options.getUser(a.name);
    else if (a.type === 'role') args[a.name] = i.options.getRole(a.name);
    else if (a.type === 'channel') args[a.name] = i.options.getChannel(a.name);
    else args[a.name] = i.options.getString(a.name);
  }
  return args;
}

async function fromPrefix(cmd, tokens, client, guild) {
  const args = {};
  let idx = 0;
  for (const a of cmd.args || []) {
    const tok = tokens[idx];
    if (tok === undefined) break;
    if (a.type === 'user') {
      const id = tok.replace(/[<@!>]/g, '');
      if (!/^\d{15,20}$/.test(id)) continue;
      args[a.name] = await client.users.fetch(id).catch(() => null);
      idx++;
    } else if (a.type === 'role') {
      const id = tok.replace(/[<@&>]/g, '');
      args[a.name] = guild.roles.cache.get(id) || null;
      idx++;
    } else if (a.type === 'channel') {
      const ch = guild.channels.cache.get(tok.replace(/[<#>]/g, ''));
      args[a.name] = ch?.isTextBased?.() && !ch.isThread?.() ? ch : null;
      idx++;
    } else if (a.rest) {
      args[a.name] = tokens.slice(idx).join(' ');
      idx = tokens.length;
    } else {
      args[a.name] = tok.toLowerCase();
      idx++;
    }
  }
  return args;
}

module.exports = { toSlash, fromSlash, fromPrefix };
