const fs = require('fs');
const path = require('path');
const MODS = require('../settings/modules');

const FILE = path.join(__dirname, '..', '..', 'data', 'db.json');
let data = {};
try { data = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}

let timer = null;
function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  }, 400);
}

function guild(id) {
  data.guilds ||= {};
  const g = (data.guilds[id] ||= {});
  g.logChannel ??= null;
  g.owners ||= [];
  g.perms ||= { protection: [], blacklist: [] };
  g.perms.protection ||= [];
  g.perms.blacklist ||= [];
  g.whitelist ||= {};
  g.blacklist ||= {};
  g.modules ||= {};
  for (const [k, d] of Object.entries(MODS)) {
    g.modules[k] ||= { enabled: true, count: d.count, seconds: d.seconds, punishment: { type: 'mute', duration: 600000 } };
  }
  return g;
}

function systems() { data.systems ||= []; return data.systems; }

module.exports = { guild, systems, save };
