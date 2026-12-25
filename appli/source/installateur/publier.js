'use strict';
// node publier.js "<Installer Glow Bots.exe>" <version> <signature.pem> <dossier appli/ du dépôt>
// Signe l'installateur, vérifie avec la clé publique de l'appli, puis écrit installer.exe et version.json.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const [exe, version, pem, to] = process.argv.slice(2);
if (!to || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version)) { console.error('Utilisation : node publier.js <installateur> <version> <signature.pem> <dossier>'); process.exit(1); }
const bytes = fs.readFileSync(exe);
const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
const message = Buffer.from(`GlowBots ${version} ${sha256}`);
const key = crypto.createPrivateKey(fs.readFileSync(pem));
const point = crypto.createPublicKey(key).export({ type: 'spki', format: 'der' }).subarray(-65).toString('hex');
if (point !== fs.readFileSync(path.join(__dirname, '../res/cle-publique.txt'), 'utf8').trim()) { console.error('Cette clé ne va pas avec celle de l’appli : rien n’est publié.'); process.exit(1); }
const signature = crypto.sign('sha256', message, { key, dsaEncoding: 'ieee-p1363' }).toString('hex');
fs.mkdirSync(to, { recursive: true });
fs.writeFileSync(path.join(to, 'installer.exe'), bytes);
fs.writeFileSync(path.join(to, 'version.json'), JSON.stringify({ version, sha256, signature }, null, 2) + '\n');
console.log(`Version ${version} prête, ${bytes.length} octets, ${sha256}`);
