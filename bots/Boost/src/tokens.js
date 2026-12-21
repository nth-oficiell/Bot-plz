const fs = require('fs');
const path = require('path');
const botconfig = require('./botconfig');

const FILE_NAME = 'tokens.json';
const TOKEN_RE = /^[A-Za-z0-9_.-]{30,}$/;

function file() {
  return path.join(botconfig.dataDir(), FILE_NAME);
}

function clean(list) {
  const out = [];
  const seen = new Set();
  for (const value of Array.isArray(list) ? list : []) {
    const token = String(value ?? '').trim();
    if (!TOKEN_RE.test(token) || seen.has(token)) continue;
    seen.add(token);
    out.push(token);
  }
  return out;
}

function read() {
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
    return clean(Array.isArray(raw) ? raw : raw?.tokens);
  } catch {
    return [];
  }
}

function save(list) {
  const f = file();
  const tmp = `${f}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify({ tokens: clean(list) }, null, 2));
  fs.renameSync(tmp, f);
}

function parse(raw) {
  const parts = String(raw || '').split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);
  const valid = [];
  const seen = new Set();
  let invalid = 0;
  for (const part of parts) {
    if (!TOKEN_RE.test(part)) { invalid++; continue; }
    if (seen.has(part)) continue;
    seen.add(part);
    valid.push(part);
  }
  return { valid, invalid };
}

function add(raw) {
  const { valid, invalid } = parse(raw);
  const list = read();
  const set = new Set(list);
  let added = 0;
  let duplicates = 0;
  for (const token of valid) {
    if (set.has(token)) { duplicates++; continue; }
    set.add(token);
    added++;
  }
  if (added) save([...set]);
  return { added, duplicates, invalid, total: set.size };
}

function count() {
  return read().length;
}

module.exports = { FILE_NAME, TOKEN_RE, parse, add, read, count };
