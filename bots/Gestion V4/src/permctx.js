const { AsyncLocalStorage } = require('async_hooks');

// Contexte de la commande en cours : bypass = true quand le systeme de permissions
// (+change / +setperm) a deja autorise l'execution, les controles de permissions Discord internes sont alors ignores.
const als = new AsyncLocalStorage();
const run = (fn) => als.run({ bypass: true }, fn);
const isBypass = () => !!als.getStore()?.bypass;

module.exports = { run, isBypass };
