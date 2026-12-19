const fs = require("fs");
const path = require("path");
const DIR = path.join(__dirname, "..", "..", "data");
fs.mkdirSync(DIR, { recursive: true });
const FILE = path.join(DIR, "data.json");

let data = { generators: {}, temp: {}, stats: {} };
try {
    data = { ...data, ...JSON.parse(fs.readFileSync(FILE, "utf8")) };
} catch {  }

function save() {
    try { fs.writeFileSync(FILE, JSON.stringify(data, null, 2)); }
    catch (e) { console.log("[DB] erreur d'ecriture", e.message); }
}

module.exports = { get: () => data, save };
