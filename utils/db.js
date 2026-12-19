const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const file = path.join(__dirname, '..', 'data', 'db.json');
fs.mkdirSync(path.dirname(file), { recursive: true });

let data = {
  counter: 1000,
  subs: [],
  orders: [],
  prevnames: {},
  settings: {},
  tickets: {},
  ticketCounter: 0,
  maintenance: { enabled: false, message: '' },
  coupons: {}
};
if (fs.existsSync(file)) data = { ...data, ...JSON.parse(fs.readFileSync(file, 'utf8')) };

const save = () => fs.writeFileSync(file, JSON.stringify(data, null, 2));

const genCode = () => crypto.randomBytes(6).toString('hex').toUpperCase().match(/.{4}/g).join('-');

function track(user) {
  const h = (data.prevnames[user.id] ??= []);
  const last = h[h.length - 1];
  if (!last || last.name !== user.username) {
    h.push({ name: user.username, at: Date.now() });
    save();
  }
}

module.exports = { data, save, genCode, track };
