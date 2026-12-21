const fs = require('fs');
const path = require('path');
const botconfig = require('./botconfig');

// Dossier des modèles de bots du manager principal.
// Fonctionne depuis bots/Manager/src (modele) comme depuis Buyer/<numero>/src (bot vendu).
function templatesDir() {
  const tries = [
    path.join(__dirname, '..', '..', '..', 'bots'),
    path.join(process.cwd(), 'bots'),
  ];
  for (const dir of tries) {
    try {
      if (fs.statSync(dir).isDirectory() && dir !== path.join(__dirname, '..')) return dir;
    } catch {}
  }
  return null;
}

function templateDir(name) {
  if (!name || /[\\/]/.test(name) || name === '.' || name === '..') return null;
  const root = templatesDir();
  if (!root) return null;
  const dir = path.join(root, name);
  try {
    if (!fs.statSync(dir).isDirectory()) return null;
    if (!fs.existsSync(path.join(dir, 'product.json'))) return null;
  } catch {
    return null;
  }
  return dir;
}

// Tous les bots disponibles dans le manager principal (sans Manager lui-meme).
function available() {
  const root = templatesDir();
  if (!root) return [];
  try {
    return fs.readdirSync(root, { withFileTypes: true })
      .filter(d => d.isDirectory() && d.name !== 'Manager' && templateDir(d.name))
      .map(d => d.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

// Bots que le manager principal a autorises pour ce manager.
function allowed() {
  const list = botconfig.get().allowedProducts || [];
  const av = available();
  const out = [];
  for (const name of list) {
    if (name !== 'Manager' && av.includes(name) && !out.includes(name)) out.push(name);
  }
  return out;
}

function isAllowed(name) {
  return allowed().includes(name);
}

module.exports = { templatesDir, templateDir, available, allowed, isAllowed };
