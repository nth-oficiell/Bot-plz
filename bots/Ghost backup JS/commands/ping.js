const { SlashCommandBuilder } = require('discord.js');
const ui = require('../src/ui');

function fmtUptime(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  const total = Math.floor(ms / 1000);
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const parts = [];
  if (d) parts.push(`${d}j`);
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}m`);
  if (s || !parts.length) parts.push(`${s}s`);
  return parts.join(' ');
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Afficher la latence du bot et son uptime'),

  async execute(i) {
    const ping = Math.max(0, Number(i.client?.ws?.ping) || 0);
    return i.reply(ui.payload({
      title: `${ui.GEAR} Pong`,
      body: `**Latence :** \`${ping} ms\`\n**En ligne depuis :** \`${fmtUptime(i.client?.uptime)}\``,
      ephemeral: true
    }));
  }
};
