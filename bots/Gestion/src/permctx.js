const { AsyncLocalStorage } = require('async_hooks');

// Contexte de la commande en cours : bypass = true quand le système de permissions
// (+change / +setperm) a déjà autorisé l'exécution, les contrôles de permissions Discord internes sont alors ignorés.
const als = new AsyncLocalStorage();
const run = (fn) => als.run({ bypass: true }, fn);
const isBypass = () => !!als.getStore()?.bypass;

module.exports = { run, isBypass };
