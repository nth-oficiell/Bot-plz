// Commande tapée avec une faute : propose les commandes proches (noms et alias).
const { payload, COLORS } = require('./slash-core');
const aliases = require('./aliases');

function distance(a, b) {
  const m = a.length, n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); // lettres inversées
    }
  }
  return d[m][n];
}

// Commandes proches de ce qui a été tapé (la meilleure correspondance par commande, 10 max)
function similar(input) {
  const q = String(input || '').toLowerCase();
  const tolerance = q.length <= 4 ? 1 : q.length <= 7 ? 2 : 3;
  const best = new Map();
  for (const command of require('./permissions').commandNames()) {
    for (const label of [command, ...aliases.of(command)]) {
      let score = null;
      if (q.length >= 2 && label.startsWith(q)) score = 0;
      else if (q.length >= 3 && label.includes(q)) score = 1.5;
      else {
        const d = distance(q, label);
        if (d <= tolerance) score = d;
      }
      if (score === null) continue;
      if (!best.has(command) || best.get(command) > score) best.set(command, score);
    }
  }
  return [...best].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).slice(0, 10).map(([c]) => c);
}

async function unknown(message, cmd, prefix) {
  if (!/^[\p{L}\d_]{2,}$/u.test(cmd)) return; // pas une vraie tentative de commande (ex. « -_- », « -- »)
  if (require('./permissions').isKnownCommand(cmd)) return; // commande connue gérée ailleurs
  const hits = similar(cmd);
  if (!hits.length) return;
  const body = `\`${prefix}${cmd}\` n'existe pas. Tu voulais peut-être :\n\`\`\`\n${hits.map(h => `${prefix}${h}`).join('\n')}\n\`\`\`\n-# Utilise \`${prefix}search <commande>\` pour le détail d'une commande`;
  return message.channel.send({ ...payload({ title: 'Commande introuvable', body, color: COLORS.red }), allowedMentions: { parse: [] } }).catch(() => {});
}

module.exports = { similar, unknown };
