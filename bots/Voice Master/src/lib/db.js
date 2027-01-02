const fs = require("fs");
const path = require("path");
const DIR = path.join(__dirname, "..", "..", "data");
fs.mkdirSync(DIR, { recursive: true });
const FILE = path.join(DIR, "data.json");

let data = { generators: {}, temp: {}, stats: {} };
try {
    const parsed = JSON.parse(fs.readFileSync(FILE, "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = { ...data, ...parsed };
} catch (e) {
    // Fichier abîmé : on le garde de côté, la prochaine sauvegarde l’écraserait.
    if (e.code !== "ENOENT") {
        console.log("[DB] base illisible, copie gardée :", e.message);
        try { fs.renameSync(FILE, `${FILE}.abime-${Date.now()}`); } catch {}
    }
}
for (const key of ["generators", "temp", "stats"]) {
    if (!data[key] || typeof data[key] !== "object" || Array.isArray(data[key])) data[key] = {};
}

let dirty = false;
let timer = null;

function flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!dirty) return;
    dirty = false;
    try {
        // Ecriture atomique : un fichier temporaire puis un renommage, pour ne jamais perdre la base.
        const tmp = `${FILE}.tmp-${process.pid}`;
        fs.writeFileSync(tmp, JSON.stringify(data));
        fs.renameSync(tmp, FILE);
    } catch (e) { console.log("[DB] erreur d'ecriture", e.message); }
}

// Ecritures regroupees : plusieurs modifications rapprochees ne font qu'une seule ecriture disque.
function save() {
    dirty = true;
    if (timer) return;
    timer = setTimeout(flush, 300);
}

const flushHooks = (globalThis.__botFlushHooks ||= new Set());
if (!globalThis.__botFlushHooked) {
    globalThis.__botFlushHooked = true;
    process.on("exit", () => { for (const fn of globalThis.__botFlushHooks) { try { fn(); } catch {} } });
}
flushHooks.add(flush);

module.exports = { get: () => data, save };
