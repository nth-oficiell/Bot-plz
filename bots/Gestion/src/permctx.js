const { AsyncLocalStorage } = require('async_hooks');

// Contexte de la commande en cours : bypass = true quand le système de permissions
// (+change / +setperm) a déjà autorisé l'exécution, les contrôles de permissions Discord internes sont alors ignorés.
const als = new AsyncLocalStorage();
// `only` : l'accès ne vaut que pour cette action (« blvoc add »), vérifié de nouveau par subperms.block.
const run = (fn, only = null) => als.run({ bypass: true, only }, fn);
const only = () => als.getStore()?.only || null;
const isBypass = () => !!als.getStore()?.bypass;

module.exports = { run, isBypass, only };
