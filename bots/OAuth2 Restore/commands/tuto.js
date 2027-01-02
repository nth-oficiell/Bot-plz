const { SlashCommandBuilder, ActionRowBuilder, StringSelectMenuBuilder } = require('discord.js');
const { container } = require('../src/ui');
const { DEFAULT_RELAY_URL } = require('../src/oauth');

const RELAY = '`' + DEFAULT_RELAY_URL + '`';

// Une étape par écran : tout d'un coup, personne ne s'y retrouvait.
const STEPS = [
  { part: 'config', title: 'Application Discord', body: [
    "Ouvre le Developer Portal (discord.com/developers/applications) et choisis l'application du bot, celle qui possède son token.",
    '- Menu OAuth2 > Redirects : ajoute l’adresse du relais ' + RELAY + '.',
    '- Menu OAuth2 : copie le Client Secret.'] },
  { part: 'config', title: 'Le fichier config.js', body: [
    'Le manager génère `Buyer/<numero>/config.js`. Remplis `clientSecret` avec le Client Secret copié.',
    'Laisse vides `redirectUri`, `relayUrl` et `clientId` : le relais et l’identifiant du bot sont utilisés tout seuls.',
    '```js\nclientSecret: "SECRET_DE_TON_APPLICATION",\nredirectUri: "",\nrelayUrl: "",\npublicUrl: "",\nport: 20280\n```',
    'La configuration est relue toutes les 5 secondes. En cas de doute, redémarre le bot.'] },
  { part: 'config', title: 'Adresse, port et rôle', body: [
    '**publicUrl** (facultatif) : adresse HTTP du bot, par exemple `http://1.2.3.4:20280/callback`. Vide, le bot détecte son adresse IP. Avec un port dans l’adresse, il écoute sur ce port.',
    '**port** : `20280` par défaut. Il doit être ouvert et joignable depuis Internet. Les bots OAuth2 Restore d’un même manager le partagent.',
    'Si ton hébergeur donne un port (`SERVER_PORT`), le bot le prend tout seul. N’utilise pas le port 80 d’un hébergeur partagé.',
    'Si le port est pris et que tu n’as ni `publicUrl` ni `SERVER_PORT`, le bot essaie les suivants.',
    '**verifyRoleId** (facultatif) : rôle donné aux membres vérifiés. Le bot doit avoir **Gérer les rôles** et être au-dessus de ce rôle.'] },
  { part: 'config', title: 'Avec ou sans HTTPS', body: [
    '**Sans HTTPS (recommandé)**',
    '1. Discord envoie le membre vers le relais HTTPS.',
    '2. Le relais renvoie le code à ton bot, en HTTP.',
    '3. Le bot termine avec Discord. Aucun certificat à installer.',
    '**Avec ton propre HTTPS**',
    'Renseigne `redirectUri` (ex. `https://mondomaine.fr/callback`) et ajoute la même adresse dans Redirects. Il faut un reverse proxy HTTPS, ou `tlsCert` et `tlsKey`. Le relais n’est alors plus utilisé.'] },
  { part: 'utilisation', title: 'Pour les membres', body: [
    '1. Le membre tape `/verify` (serveur ou message privé), ou ouvre le lien déjà partagé : c’est le même pour tout le monde.',
    '2. Il clique sur « Autoriser sur Discord » et accepte.',
    '3. La page « Merci ! » confirme. Le rôle de vérification est donné s’il est réglé.',
    '4. `/forget` supprime ses données quand il veut.'] },
  { part: 'utilisation', title: 'Pour les administrateurs', body: [
    '1. Invite le bot sur le serveur recréé avec la permission **Créer une invitation** (ou Administrateur).',
    '2. `/restore` rajoute tous les membres sauvegardés, `/restore membre:` un seul.',
    '3. Le résultat montre les ajoutés, les déjà présents et les échecs avec leur raison.',
    '4. `/count` montre le nombre de membres sauvegardés.',
    'Un membre ne peut être rajouté que s’il est allé au bout de `/verify` et n’a pas retiré son autorisation.'] },
  { part: 'depannage', title: '`/verify` refuse de donner le lien', body: [
    '**« Configuration requise »** : renseigne `clientSecret` dans config.js.',
    '**« Adresse publique introuvable »** : renseigne `publicUrl` et vérifie que le port est ouvert.',
    '**« Serveur de vérification indisponible »** : le message dit pourquoi (port pris, port refusé, certificats illisibles). Libère le port ou redémarre l’hébergeur. Avec `publicUrl` ou `SERVER_PORT`, c’est ce port que le bot doit avoir.'] },
  { part: 'depannage', title: 'Le lien ne marche pas', body: [
    '**« Invalid OAuth2 redirect_uri »** : ajoute exactement ' + RELAY + ' dans Developer Portal > OAuth2 > Redirects. Avec ton propre HTTPS, `redirectUri` doit être identique à l’adresse ajoutée.',
    '**« Lien invalide »** sur le relais : laisse `redirectUri` et `relayUrl` vides, puis relance `/verify`.',
    '**La page ne se charge pas** : ouvre le port chez ton hébergeur et renseigne `publicUrl`. Derrière une box, redirige le port.',
    '**Le lien finit sur `http://IP/callback`** : retire `port: 80` de config.js, ou mets dans `publicUrl` le port ouvert par l’hébergeur.'] },
  { part: 'depannage', title: '`/restore` échoue', body: [
    '**« Jeton invalide ou application différente »** : laisse `clientId` vide, vérifie `clientSecret`, redémarre, puis le membre refait `/verify`.',
    '**« Permission Créer une invitation manquante »** : réinvite le bot avec cette permission ou Administrateur.',
    '**Un membre manque** : il n’a pas terminé `/verify` ou a retiré son autorisation.'] },
];

function page(n, uid) {
  const k = STEPS[n] ? n : 0;
  const menu = new StringSelectMenuBuilder().setCustomId(`tuto:${uid}`).setPlaceholder('Choisir une étape')
    .addOptions(STEPS.map((s, j) => ({ label: `${j + 1}. ${s.title.replace(/`/g, '')}`, value: String(j), default: j === k })));
  return container({ title: `Tuto : ${STEPS[k].title}`, desc: `Étape ${k + 1} sur ${STEPS.length}`, body: STEPS[k].body.join('\n'), rows: [new ActionRowBuilder().addComponents(menu)] });
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('tuto')
    .setDescription('Expliquer la configuration et l\'utilisation du bot')
    .addStringOption(o => o
      .setName('partie')
      .setDescription('Partie à afficher (le début par défaut)')
      .setRequired(false)
      .addChoices(
        { name: 'Configuration', value: 'config' },
        { name: 'Utilisation', value: 'utilisation' },
        { name: 'Dépannage', value: 'depannage' }
      )),
  execute: async i => {
    const part = i.options.getString('partie');
    return i.reply(page(Math.max(0, STEPS.findIndex(s => s.part === part)), i.user.id));
  },
  page,
  STEPS
};
