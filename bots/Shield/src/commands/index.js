module.exports = [
  require('./help'),
  require('./panel'),
  require('./config'),
  require('./whitelist'),
  require('./joinguard'),
  require('./scan'),
  require('./historique'),
  ...require('./blacklist'),
  require('./permission'),
  require('./owners'),
  require('./systeme'),
  require('./onepage'),
];
