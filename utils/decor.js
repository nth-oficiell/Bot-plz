'use strict';

// Emojis perso : une icône blanche devant les titres, les lignes d'infos, les boutons et les menus, dans tous les bots et le manager.
// Les bots n'ont rien à faire : tout s'ajoute au moment de l'envoi à Discord (utils/appEmojis.js). Les images (utils/icones.json, licence MIT)
// sont ajoutées à l'application de chaque bot, sous le nom `glow_<icône>`.
// Un texte reçoit une icône seulement s'il est écrit dans le code du bot : ce qu'un membre ou un client a tapé reste tel quel.
const fs = require('fs');
const path = require('path');
const style = require('./style');
const { raw: isRaw, RAW } = style;

const ROOT = path.join(__dirname, '..');
const MAX_TEXT = 4000; // limite de Discord pour tous les textes d'un message
const MAX_LINES = 40; // au-delà, seuls les titres sont décorés : un téléphone affiche mal un message trop chargé

// ------------------------------------------------------------------ quelle icône pour quel texte

// « Règles » (le règlement) et « réglés » (les réglages) sont le même mot sans accents.
const plain = s => String(s).replace(/r[èÈ]gle/gi, 'reglement').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[’‘]/g, "'").replace(/^[^a-z0-9@/+]+/, '').replace(/\s+/g, ' ').trim();

// [icône, mots]. La première ligne qui correspond gagne : les verbes des boutons, puis les sujets, puis les mots vagues.
const RULES = [
  // ---- une vraie question (« Quel âge as-tu ? »), puis le résultat d'une action, avant tout le reste
  ['question', "^(quel(le)?s?|pourquoi|comment|combien|as-tu|es-tu|peux-tu|veux-tu|est-ce|que|qui|qu'|ou|depuis quand|a quoi)\\b.*\\?$"],
  ['erreur', '^(erreur|echec)|(impossibles?|introuvables?|indisponible|invalide|incorrecte?)$|^(impossible|indisponible)|non autorise|trop tard|^pas (assez|en vocal)|perdu$|^aucune donnee|^(serveur|configuration) requise?$|^en cas d.echec'],
  ['non', "^([^ ]+ ){0,4}(?<!si )(refuse|rejete|annule)e?s?$|^mauvaise reponse|^(annuler|tout annuler|non\\b|refuser|abandonner|j'annule|ne rien|ne pas|aucune?$|pas d'|fermer$|il n'existe pas)"],
  ['ok', "^([^ ]+ ){0,4}(?<!si )(accepte|verifie|resolu)e?s?$|^bonne reponse|^aucun probleme|en bon etat|^(oui|confirmer|valider|accepter|autoriser|terminer$|marquer comme|j'ai paye|se verifier|verifier$|procede)"],
  ['magie', '^(je reglement tout|tout regler|auto-config|creer (la|les \\d+) configurations?)'],
  // ---- présence d'un bot, interrupteurs, phrases courantes des réglages
  ['activite', '^en ligne$'], ['lune', '^(inactif|absent)$'], ['silence', '^ne pas deranger'], ['masquer', '^invisible$'],
  ['actif', '^(ce qui est allume|allumee?s?$|rien n.est allume)'], ['main', '^prise en charge$'], ['fusee', '^pour commencer'], ['maison', '^page d.accueil'],
  // ---- boutons : le verbe compte plus que le sujet
  ['maison', '^(accueil|home|page accueil)\\b'],
  ['retour', '^retour\\b(?! prevu)|mon retour$'],
  ['precedent', '^(precedent|plus recents)'],
  ['suivant', '^(suivant|plus anciens)'],
  ['supprimer', '^(supprimee?s?$|supprimer|tout supprimer|effacer|detruire|suppression|messages? supprime|salon supprime|bot supprime)'],
  ['nettoyer', '^(vider|tout vider|nettoyer|clear)'],
  ['de', '^retirer au sort'], ['descendre', '^derank'],
  ['ajouter', '^ajouter (un|une|des|le|la)\\b(?!.*a droite)'],
  ['retirer', '^(retirer|enlever|retiree?s?$|rang enleve|role enleve|fond enleve)'],
  ['inactif', '^(desactiver|tout desactiver|eteint)|desactivee?s?$'],
  ['actif', '^(activer|tout activer|activee?s?$|allume|serveur active|mp active)|activee?s?$'],
  ['envoyer', '^(envoyer|postuler|envoi\\b(?! impossible))|envoyee?s?$'],
  ['actualiser', '^(actualiser|rafraichir|mettre a jour|synchronis|desynchronis|relancer|refaire|reverifier|redemarr|relire)|mise? a jour'],
  ['recommencer', '^(recommencer|(tout )?reinitialis|remettre|remplacer|rouvrir|changer mes reponses)|remettre a zero'],
  ['rechercher', '^(rechercher|recherche|chercher|je regarde|resultats? (de recherche|pour))|investigation'],
  ['importer', '\\bimport(er|ee)?\\b'],
  ['telecharger', 'telecharg|export(er|ee?)\\b'],
  ['copier', '^copier'],
  ['transferer', '^transferer'],
  ['interdit', '^(bloquer|bloque)'],
  ['verrou', '^(verrouill|lock|fermer le ticket|confidentialite)'],
  ['ouvert', '^(deverrouill|unlock|debloquer)'],
  ['masquer', '^(masque|cache|prive$|hide)|cacher aux'],
  ['stop', '^(stop|arreter)|arretes$|^arrete$'],
  ['pause', '^(pause|en pause|mettre en pause)|suspendu$'],
  ['lecture', '^(reprendre|demarrer|commencer|lancer$|lecture\\b)'], ['ok', '^pour( \\d+)?$'], ['non', '^contre( \\d+)?$'],
  ['monter', '^(monter|montee)|rank-?up|rankup'],
  ['descendre', '^(descendre|descente)'],
  ['depart', '^(quitter|expulser|depart|au depart)|^departs?$'],
  // ---- musique
  ['melanger', 'melang'], ['boucle', 'boucle'], ['paroles', 'paroles|karaoke'], ['file', "^file\\b(?! des)|file d'attente|duree de la file"], ['radio', 'radio'],
  ['casque', '\\bdj\\b'], ['moins_fort', '^vol (–|-)'], ['vocal', '^vol\\b|volume'], ['signal', 'lavalink|^ping$|latence|passerelle|gateway|pong'], ['musique', 'musique|playlist|titre ou l.artiste'],
  // ---- concours, cadeaux, jeux
  ['roue', '\\broue\\b'], ['cadeau', "cadeau|offre un|on t'offre|compensation|\\bdrops?\\b|^essai de"], ['sapin', "noel|calendrier de l'avent"],
  ['giveaway', 'giveaway|concours|gagnant|a gagner|^lots?\\b|son lot|mon lot|felicitations|tu as gagne|^participer|tirage|^gagne$|participation'],
  ['lune', 'loup|^nuit'], ['soleil', '^jour \\d|^jour$'], ['quiz', 'quiz|devinette'], ['de', 'pile ou face|^de a |boule magique|hasard|\\bde\\b.*faces'],
  ['jeu', 'jeux?\\b|morpion|\\bpendu\\b|puissance 4|pierre-papier|partie\\b|^fun$|blague'],
  ['gateau', 'anniversaire'], ['rupture', 'divorce'], ['mariage', 'mariage|maries|couple|\\blove\\b|amour'], ['calin', 'calin|caresse'], ['main', 'claque'],
  ['epee', 'braqu|attaque|cambriolage|contrat|hack$|troupes|^tueur'], ['soin', 'soigner|blesses'], ['camp', '\\bcamp\\b'], ['batiment', 'batiments?'], ['gemme', 'minerais?\\b|^(charbon|fer|or|diamant)$'], ['ferme', 'recolte|^cultivateur'], ['coin', '^blanchisseur'], ['colis', 'inventaire|objets?\\b|wagon|article'],
  ['batiment', '^(bar|magasin|garage|cinema|gare|mairie|tycoon)$'], ['banque', '^(banqu|livret$)'], ['coffre', '^coffres?\\b'], ['de', 'casino'], ['epee', '^(carjacking|casse|crime|pegre)$'], ['boutique', '^marche noir'], ['medaille', 'badges?\\b'], ['identifiant', '^cartes?$'], ['main', '^beg$'], ['calendrier', '^(daily|weekly)$'], ['chrono', '^attentes?$'], ['tuto', '^bien demarrer'], ['annonce', '^nouveautes'], ['bouclier', '^policier'], ['code', '^hacker'], ['outil', '^ouvrier'], ['travail', 'metiers?|^mine(ur)?$|boulot|^work$'], ['courbe', '^bourse|crypto'], ['mp', '^telephone'], ['colis', '^(drugs|entrepot|stocks?|collection)$'], ['eclair', 'capacites?'], ['feu', '^feu\\b|serie'],
  // ---- tickets et aide
  ['mp', 'modmail|message prive|messages prives|\\bmp\\b'], ['ticket', 'tickets?\\b'], ['tuto', 'tuto|guide|depannage|page .fichiers'], ['aide', '^aide\\b|support|centre d.aide|\\bhelp\\b'], ['question', 'questions?\\b|faq|^quel |^pour combien|^combien de'],
  // ---- modération et sécurité
  ['prison', 'prison'], ['piege', 'honeypot|piege'], ['mute', '\\bmutes?\\b|muet|exclusion|\\bunmute|muteall'], ['muet', 'deaf'], ['kick', '\\bkick|expulsion'],
  ['whitelist', 'whitelist|membres epargnes|exceptions|exemptions'], ['interdit', 'blacklist|interdits?\\b|interdites|acces refuse|permission (manquante|refusee)|reserve'],
  ['ban', '\\b(un|de)?ban(s|nis?|nissements?|nir|ne|ned|nies?)?\\b|debanni|deban\\b'],
  ['attention', 'avert|\\bwarn|attention|\\baffiche «|n.arrive pas|ne marche pas|problemes? detecte|trop recent'], ['signaler', 'signal(er|ement|ements)|reports?\\b|plaintes?|\\babus\\b|rejet'],
  ['filtre', 'filtre|mots? interdit'], ['alerte', "\\braid\\b|alertes?\\b|flood|spam|lockdown|vague|coordonne|securites"], ['bouclier', 'protection|protege|antili(en|nk)|securite|antiraid|anti-|antiscam|automod|systemes?$|audit|^defense'],
  ['sanction', 'sanctions?\\b|punition|fautes?'],
  // ---- rangs, statistiques, classements
  ['classement', 'classements?|^top\\b|les plus riches|cumuls'], ['trophee', 'records?\\b|bravo|meilleur|podium|recompenses?'], ['objectif', 'objectifs?|quotas?\\b'], ['diplome', 'integration|recrutement|candidatures?|questionnaire'],
  ['rang', '\\brangs?\\b|hierarchie|\\brank\\b|\\bgrades?\\b|niveaux?\\b|paliers?|^il peut donner'], ['etoile', "reputation|\\bxp\\b|^experience$|etoiles?|starboard|\\bnotes? (de <|du staff)|notation|^note$|\\bavis\\b|moyenne|nombre de notes"],
  ['courbe', 'progression|evolution|pics|regularite|semaine par semaine'], ['activite', 'activite'], ['stats', 'statistiques?|\\bstats?\\b|graphique|ce qui compte|comparaison|resultats?$|ta semaine|ventes?\\b|revenus?'],
  // ---- argent et abonnements
  ['promo', 'codes? promo|coupons?|reduction'], ['panier', "panier|^ta commande|^commande (payee|livree|en attente)"], ['recu', '\\brecus?\\b|recapitulatif|reference de commande'], ['paiement', 'paiement|commande remboursee|\\bpay|paypal|virement|iban|total a payer'], ['boutique', 'boutique|catalogue|produit|achat|acheter|commander'],
  ['abonnement', 'abonnement|renouvel|prolong'], ['coin', 'coins?\\b|portefeuille|^tu gagnes|solde|economie|gains?|^(miser|vendre)|argent|prix|euros?|points?\\b'],
  // ---- vocaux
  ['micro', 'panel de controle vocal|controle vocal|panneau de controle'], ['vocal', 'vocal|vocaux|\\bvocals\\b|\\bvoice\\b|generateur'],
  // ---- vie du serveur
  ['reveil', 'rappels?|reveil|\\bbump\\b'], ['absence', 'absen(ce|t)'], ['bienvenue', 'bienvenue'], ['arrivee', 'arrivees?\\b|arrives?\\b|nouveaux membres|rejoint?|^rejoindre'], ['invitation', 'invit'],
  ['partenaire', 'partenar|partenaires?'], ['idee', 'suggestions?|idees?'], ['sondage', 'sondage|votes?\\b'], ['regles', 'reglements?'], ['citation', 'citation'], ['annonce', 'annonces?\\b|^annoncer'], ['cloche', 'notif|pinge|^ping\\b|evenements|prevenir'], ['mention', 'mention|ghostping'],
  ['bouclier', 'verification|captcha|code de l.image|recopie ce code|ecrire le code'],
  // ---- sauvegardes et technique
  ['restaurer', 'restaur'], ['sauvegarde', 'sauv(er|egard)|backup|base de donnees|donnees'], ['historique', 'historique|derniers? (changements?|recus)|pseudos de|dernieres? (?!24)'], ['logs', '\\blogs?\\b|\\bjournal\\b|^noter|ce qui est note'],
  ['cle', 'token|\\bcles?\\b|mot de passe|secret|code de recuperation|jetons?|connexion|oauth2'], ['ia', '\\bia\\b|modele|groq|freellmapi'], ['memoire', '\\b(memoire|vps|cpu|ram)\\b'], ['outil', 'maintenance|outils?|utilitaires?|technique'],
  ['bug', '\\bbugs?\\b|erreurs?$|journal des erreurs'], ['code', '^push\\b|commit|branche|pull request|release|workflow|depot|discord\\.js|github'],
  ['live', '\\blives?\\b|en direct|stream|twitch'], ['video', 'video|youtube|chaines?\\b'],
  // ---- mise en forme d'un message
  ['separateur', 'separateur'], ['section', 'sections?\\b'], ['bouton', 'boutons?\\b'], ['menu', 'menus?\\b|selecteur|liste deroulante'], ['couleur', 'couleurs?|\\bhex\\b|\\brgb\\b|decimal|degrade|^(gris|bleu|vert|rouge)$|opacite|spoiler'],
  ['avatar', 'avatar|photo de profil|photos? uniquement|selfie|icone|thumbnail|petite image'], ['banniere', 'banniere|\\bfonds?\\b'], ['image', 'images?\\b|\\bgif\\b|\\bmedias?\\b'], ['emoji', 'emojis?|reactions?\\b'], ['sticker', 'stickers?'],
  ['titre', '\\btitres?\\b'], ['lien', '\\bliens?\\b|webhook|redirect|\\burl\\b'], ['texte', 'textes?\\b|majuscules|descriptions?|footer|bas de page|embed|field|container|composants?'], ['variable', 'variables?|placeholder'],
  // ---- objets de Discord
  ['balance', '\\bjuges?\\b|tribunal'], ['staff', 'staffs?\\b|moderat|gerants?|animateur|\\bgestions?( abus)?$|chef gestion|^gestions? \\('],
  ['owner', 'owners?\\b|proprietaires?|createur|organise|couronne'], ['permission', 'permissions?|\\bperms?\\b|\\bacces\\b|qui peut|peuvent utiliser|administrateur|\\badmins?\\b|niveau de verif|^autorise'], ['role', 'roles?\\b'],
  ['bot', '\\bbots?\\b|application|manager'], ['site', '^public$|\\bsite\\b|\\bweb\\b|adresse|\\bports?\\b|https|hote|relais|certificat|tls'], ['serveur', 'serveurs?\\b|guilde|hebergeur'],
  ['prefixe', 'prefixe?s?\\b'], ['commande', 'commandes?\\b|slash'], ['module', 'modules?\\b|fonctions?$|panels?$|panneaux?'], ['categorie', 'categories?|dossiers?'], ['epingle', 'epingle|sticky'],
  ['identifiant', '\\bids?\\b|identifiants?'], ['pseudo', 'dehoist|pseudos?\\b|\\bnoms?\\b|renommer'],
  ['message', '^(twitter|reddit)|messages?\\b|discussions?|conversations?|reponses?|commentaire|contenu|suivi|\\bfils\\b|^mot qui'], ['salon', 'salons?\\b|textuel|a garder|nsfw|sujet'], ['message', 'bonne reponse|repond'],
  // ---- le temps
  ['chrono', '\\brythme\\b|mode lent|slowmode|cooldown|delai|attente entre|attente la plus|compte a rebours|uptime|en ligne depuis|patiente|timestamp'], ['duree', "durees?|temps\\b|\\bfin\\b|expir|restante?s?|en cours|en attente|jusqu'au|presque fini|minutes? sans|^temporaire|se termine|\\bexpires?\\b"],
  ['horloge', "heures?\\b|horaires?|minutes?|secondes?|depuis|maintenant|dernieres 24"], ['calendrier', '\\bdates?\\b|\\bjours?\\b|quand|cree le|compte cree|\\bage\\b|anciennete|aujourd|ajoute le|semaines?|\\bmois\\b|annees?|\\b\\d ans?\\b|programme|sessions?|debut|retour prevu'],
  // ---- personnes
  ['membres', 'membres|\\bsocial\\b|utilisateurs|personnes|participants|clients|humains|boosters?|amis?|^contacts?|equipes?|teams?|destinataires|qui et ou|communaute|presents|partage'],
  ['membre', "membre|utilisateur|auteur|client|^par\\b|\\bpar$|joueur|personne|cible|executeur|profil|^toi$|\\bfiche\\b|comptes?\\b|bio|binome|duos?$|demande par"],
  ['nitro', 'boosts?\\b'], ['coeur', 'soutien|soutenir'],
  // ---- mots vagues, à la fin
  ['main', '^(auto)?claim|^prendre en charge'], ['couleur', '^styles?$'], ['boucle', 'rotation|automatique'], ['eclair', '^(agir|actions?|automatisation|declencheurs?)\\b'], ['boucle', 'frequence'], ['prefixe', 'ecriture'], ['bienvenue', '^bon retour'], ['activite', '^(en ligne|actifs\\b)'], ['colis', 'recuper'], ['base', 'collecte'], ['etoile', 'bonus|jokers?'],
  ['options', '\\boptions?\\b|methode|fonctionnement|seuils?|general|apparence|personnalis|positionnement|comportement'],
  ['reglages', "reglages?|regler|parametres?|config|settings|\\bregles? |a regler"],
  ['liste', 'listes?\\b|toutes les|\\btous les|placement|rangement'],
  ['compteur', 'nombre|total|compteurs?|comptage|limite|places|positions?|maximum|max$|minimum|taille|\\d+ sur|utilisations?|quantite|combien|pages?\\b'],
  ['note', 'raisons?|motifs?|explications?|details?|preuves?|causes?|resume|exemple|numero|condition|note'],
  ['attention', 'obligatoire'], ['lieu', 'region|endroit|ou ca|destination'], ['code', '\\bcodes?\\b'], ['fichier', 'fichiers?|pieces jointes'],
  ['info', 'infos?|informations?|etat|statuts?|presence|a savoir$|avant|apres|source|service|valeur|type|resultat'],
  ['ajouter', '^(ajouter|creer|donner|nouveau|nouvelle|autre)|^(cree|ajoutee?)s?\\b'],
  ['modifier', '^(modifier|changer|choisir|selectionner|corriger|ecrire|renseigner|edit)|modifiee?$|changee?$'],
  ['ouvrir', '^(ouvrir|aller sur|ouverture)'], ['voir', '^(voir|afficher|regarder|apercu|visible|mentionnable|affiche)|^separe$'],
  ['ok', "reussi|accepte|valid(e|ee)$|effectue|enregistre|applique|termine|confirme|regle|c'est fait|succes|verifie|creee?$|donnee?$|ajoutee?$|traite|ok$|attribue|actifs?$|active"],
  ['non', 'annulee?|refuse|retiree?$|manque'],
].map(([icon, words]) => [icon, new RegExp(words)]);

const picked = new Map();
// L'icône d'un texte, ou null.
function pick(text) {
  const t = plain(text).replace(/^\d+[.)] /, '').replace(/[\s:.!…,;]+$/, ''); // « 3. Redémarrage : »
  if (!/[a-z]{2}/.test(t)) return null;
  if (picked.has(t)) return picked.get(t);
  const rule = RULES.find(([, re]) => re.test(t)), icon = rule ? rule[0] : null;
  if (picked.size > 5000) picked.clear();
  picked.set(t, icon);
  return icon;
}

// Une phrase seule (« Salon verrouillé. ») : réussite, refus ou simple information.
const BAD = /n'(existe|as pas|es pas|a pas|est pas|ai pas|ont pas|etes pas)|\bne (peux|peut|peuvent|pouvez|vois|trouve)\b|\bne \w+ pas\b|\bil faut\b|demande la \W*perm|^seule?s? |introuvable|impossible|reserve|refuse|invalide|incorrect|echou|erreur|interdit|manque|fermee?s? pour (le moment|l'instant)|(pas|non) compris|(aussi|plus|trop) haut|\bpas (le droit|la permission|encore|assez|de )|\btrop\b/;
const STILL = /\bdeja\b|n'(est|es|a|as|ont|etes) plus\b|^aucune?\b/; // rien n'a changé, ou rien à montrer
// « ajouté » est une réussite, « ajoute » une consigne : ici, les accents comptent.
const GOOD = /(?<!\p{L})(?:(?:a|ont|as|ai) été|(?:est|sont|es|peut|peuvent|peux) (?:maintenant|bien|désormais)|c'est (?:fait|bon|noté|réglé)|passe de|s'appelle maintenant|(?:ajouté|enregistré|envoyé|activé|désactivé|modifié|créé|réglé|retiré|supprimé|vidé|terminé|annulé|appliqué|donné|fermé|ouvert|verrouillé|déverrouillé|sauvegardé|lancé|restauré|débanni|banni|expulsé|effacé|publié|posté|connecté|déconnecté|défini|débloqué|bloqué|caché|affiché|rouvert|renommé|déplacé|épinglé|copié|transféré|programmé|prolongé|importé|synchronisé|nettoyé|relancé|arrêté|remis)e?s?|mise?s? à jour|réussie?s?)(?!\p{L})/u;
const status = text => (STILL.test(plain(text)) ? 'info' : BAD.test(plain(text)) ? 'erreur' : GOOD.test(text.normalize('NFC').toLowerCase().replace(/[’‘]/g, "'")) ? 'ok' : 'info');

// Emojis classiques encore écrits dans les bots -> icône.
const CHARS = Object.fromEntries(Object.entries({
  ok: '✅ ✔️', non: '❌ ✖️', interdit: '⛔ 🚫', attention: '⚠️ ❗ 🟠', question: '❓', info: 'ℹ️', mp: '📨 📩 ✉️ 💌', telecharger: '📥', importer: '📤', reglages: '⚙️', outil: '🛠️ 🔧', message: '💬',
  liste: '📋', logs: '📜', note: '📝', modifier: '✏️', supprimer: '🗑️', trophee: '🏆', micro: '🎙️', paroles: '🎤', etoile: '⭐ 🌟', intelligence: '✨', actualiser: '♻️ 🔄', boucle: '🔁', maison: '🏠', ajouter: '➕', retirer: '➖',
  verrou: '🔒', ouvert: '🔓', cle: '🔑', giveaway: '🎉 🎊', cadeau: '🎁', image: '🖼️', couleur: '🎨', membre: '👤', membres: '👥', pause: '⏸️', lecture: '▶️', stop: '⏹️', piste_precedente: '⏮️', piste_suivante: '⏭️',
  precedent: '◀️', retour: '⬅️ ↩️', etiquette: '🏷️', fichier: '📄', jeu: '🎮', lien: '🔗', ticket: '🎫 🎟️', dossier: '🗂️ 📁 📂', signal: '📡', piege: '🕵️', silence: '🔕', cloche: '🔔', horloge: '🕒', reveil: '⏰', duree: '⏳ ⌛',
  chrono: '⏱️', voir: '👀 👁️', rechercher: '🔍 🔎', annonce: '📢 📣', bienvenue: '👋', depart: '🚪', camera: '📸', ban: '🔨', kick: '👢', owner: '👑', ciseaux: '✂️', main: '🙋', objectif: '🎯', vocal: '🔊', muet: '🔇',
  feu: '🔥', eclair: '⚡', casque: '🎧', masquer: '🙈', site: '🌐', region: '🌍', stats: '📊', courbe: '📈', panier: '🛒', partenaire: '🤝', maj: '⬆️', fusee: '🚀', colis: '📦', prefixe: '⌨️', sapin: '🎄', drapeau: '🏁',
  calendrier: '📅 📆', bot: '🤖', musique: '🎵 🎶', gateau: '🎂', bouton: '⚪', section: '🧱',
}).flatMap(([icon, list]) => list.split(' ').map(c => [c.replace(/\uFE0F/g, ''), icon])));
// Les ronds : en ligne ou arrêté pour le manager, présence Discord pour les bots.
const DOTS = { manager: { '🟢': 'actif', '🔴': 'inactif' }, bot: { '🟢': 'actif', '🟡': 'lune', '🔴': 'interdit', '⚫': 'inactif' } };
const charsOf = product => ({ ...CHARS, ...(product ? DOTS.bot : DOTS.manager) });

// ------------------------------------------------------------------ les textes écrits dans le code

const key = s => plain(String(s).replace(/[*_~`]/g, '')).replace(/[\s:.!?…,;(\[«"#–—|-]+$/, '');
const HOLE = '\u0000'; // la place d'un ${…}

// Les chaînes d'un fichier JavaScript, sans dépendance : commentaires et expressions régulières sautés, `${…}` lu lui aussi.
function strings(src, out = [], from = 0, nested = false) {
  let i = from, before = ''; // dernier caractère utile : dit si « / » ouvre une expression régulière
  while (i < src.length) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { const n = src.indexOf('\n', i); i = n < 0 ? src.length : n; continue; }
    if (c === '/' && src[i + 1] === '*') { const n = src.indexOf('*/', i + 2); i = n < 0 ? src.length : n + 2; continue; }
    if (c === '/' && (!before || /[(,=:[!&|?{};+\-*%<>~^n]/.test(before))) {
      let k = i + 1, set = false;
      for (; k < src.length && src[k] !== '\n'; k++) { if (src[k] === '\\') k++; else if (src[k] === '[') set = true; else if (src[k] === ']') set = false; else if (src[k] === '/' && !set) break; }
      if (src[k] === '/') { i = k + 1; before = ')'; continue; }
    }
    if (c === "'" || c === '"') {
      let k = i + 1, s = '';
      for (; k < src.length && src[k] !== c && src[k] !== '\n'; k++) { if (src[k] === '\\') { k++; s += src[k] === 'n' ? '\n' : src[k] === 'u' || src[k] === 'x' ? ' ' : src[k]; } else s += src[k]; }
      if (s.length < 4000) out.push(s);
      i = k + 1; before = ')'; continue;
    }
    if (c === '`') {
      let k = i + 1, s = '';
      for (; k < src.length && src[k] !== '`'; k++) {
        if (src[k] === '\\') { k++; s += src[k] === 'n' ? '\n' : src[k]; }
        else if (src[k] === '$' && src[k + 1] === '{') { s += HOLE; k = strings(src, out, k + 2, true); }
        else s += src[k];
      }
      if (s.length < 8000) out.push(s);
      i = k + 1; before = ')'; continue;
    }
    if (nested && c === '{') { i = strings(src, out, i + 1, true) + 1; before = ')'; continue; }
    if (nested && c === '}') return i;
    if (!/\s/.test(c)) before = /[\w$)\]]/.test(c) ? (/\breturn$/.test(src.slice(Math.max(0, i - 6), i + 1)) ? 'n' : ')') : c;
    i++;
  }
  return nested ? i : out;
}

// exact : textes entiers ; heads et tails : ce qui entoure un `${…}` ; starts : premiers mots d'une phrase (trois, moins si une donnée suit).
const empty = () => ({ exact: new Set(), heads: new Set(), tails: new Set(), starts: new Set(), count: new Map() });
const letters = s => (s.match(/[a-z]/g) || []).length;
const MENTION = /<(?:@[!&]?|#)\d+>,?/g;
const start = (s, n) => { const w = key(s).split(' '); return w.length < n ? '' : w.slice(0, n).join(' '); };
// Les icônes dont un bot a besoin : les plus utilisées sont ajoutées en premier.
const count = (k, icon) => { if (icon) k.count.set(icon, (k.count.get(icon) || 0) + 1); };
function learn(k, phrase) {
  const p = phrase.replace(/^[\s>•\-*]+/, '');
  const t = p.replace(/^[^\p{L}\d\u0000]+/u, '');
  if (!/^(\p{Lu}|\d|\u0000|\+)/u.test(t)) {
    // « sur les 7 derniers jours », « peut maintenant régler… » : la majuscule ou le nom arrive à l'affichage.
    if (start(t, 3) && t.length <= 90 && !t.includes(HOLE)) { k.exact.add(key(t)); k.starts.add(start(t, 3)); }
    return;
  }
  // « bot n°${id} » : le mot collé à la donnée ne compte pas.
  const holes = t.split(HOLE).map((h, n, l) => (n < l.length - 1 ? h.replace(/\S+$/, '') : h)), head = key(holes[0]), tail = key(holes.at(-1));
  if (holes.length === 1) { if (letters(head) > 1 && head.length <= 90) k.exact.add(head); }
  else { if (letters(head) > 2 && head.length <= 90) k.heads.add(head); if (letters(tail) > 3 && tail.length <= 90) k.tails.add(tail); }
  if (letters(head) > 1 && head.length <= 90) count(k, pick(holes[0]));
  const s = holes.find(h => letters(key(h)) > 1) || '', first = start(s, 3) || (holes.length > 1 ? start(s, 2) || (letters(key(s)) > 7 && key(s)) : '');
  if (first) k.starts.add(first);
}
function read(k, file) {
  const src = fs.readFileSync(file, 'utf8');
  if (src.length > 400000) return; // des images, pas des textes
  // La boutique de Coin : chaque clé est le nom d'un objet ou d'un métier.
  if (file.endsWith('.json')) return void JSON.parse(src, (name, value) => { if (letters(name) > 1) { k.exact.add(key(name)); count(k, pick(name)); } return value; });
  for (const s of strings(src)) {
    for (const [c] of s.matchAll(/\p{Extended_Pictographic}/gu)) count(k, CHARS[c]); // remplacé à l'envoi
    for (const line of s.split('\n')) {
      if (!line.trim() || line.length > 400) continue;
      learn(k, line.replace(/^\s*(?:>\s*)?#{1,3}\s+/, ''));
      for (const [, bold] of line.matchAll(/\*\*([^*]{2,60}?)\*\*/g)) learn(k, bold);
    }
  }
}
function files(dir) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return list.flatMap(e => (['node_modules', 'data', 'assets', 'Buyer', 'package.json', 'product.json', 'icones.json'].includes(e.name) ? [] : e.isDirectory() ? files(path.join(dir, e.name)) : /\.js(on)?$/.test(e.name) ? [path.join(dir, e.name)] : []));
}
// Messages envoyés par le manager au nom des bots.
const SHARED = ['botowners.js', 'explain.js', 'arrivee.js', 'guildconf.js', 'permbots.js'];
const learned = new Map(); // produit -> promesse : lu une fois, puis gardé
const knownOf = product => { const id = product || ''; if (!learned.has(id)) learned.set(id, study(product)); return learned.get(id); };
async function study(product) {
  const k = empty();
  const list = product ? [...files(path.join(ROOT, 'bots', product)), ...SHARED.map(f => path.join(__dirname, f))] : ['commands', 'handlers', 'events', 'utils'].flatMap(d => files(path.join(ROOT, d)));
  if (!product) for (const q of require('../config').faq || []) learn(k, String(q?.q || q?.question || '')); // la FAQ se règle dans config.js
  for (const f of list) {
    try { read(k, f); } catch (e) { console.warn('[decor]', path.basename(f), e.message); }
    await new Promise(setImmediate); // les autres bots continuent de répondre entre deux fichiers
  }
  return k;
}
// La partie du texte écrite dans le code : tout, ou « Rang » dans « Rang Helper ». Vide si rien n'en vient.
function fromCode(k, text) {
  const t = key(text);
  if (letters(t) < 2) return '';
  if (k.exact.has(t) || k.heads.has(t) || k.tails.has(t)) return t;
  let head = '', tail = '';
  for (let i = t.indexOf(' '); i > 0; i = t.indexOf(' ', i + 1)) {
    const a = key(t.slice(0, i)), b = key(t.slice(i));
    if (k.heads.has(a)) head = a;
    if (!tail && k.tails.has(b)) tail = b;
  }
  return head || tail;
}
const isKnown = (k, text) => Boolean(fromCode(k, text));
// L'icône d'un texte écrit dans le code ; undefined si ce texte vient d'ailleurs. Le nom ajouté au bout ne change pas l'icône.
function iconOf(k, text) {
  const own = fromCode(k, text), all = text.replace(/[*_~`]/g, '');
  return !own ? undefined : /^\W*`[^`]+`\W*$/.test(text) ? 'commande' : own === key(text) ? pick(all) : pick(own) || pick(all);
}
// Une phrase commence souvent par un nom : « @Léa a été banni ».
const isSentence = (k, text) => {
  const s = text.replace(/^(?:<(?:@[!&]?|#)\d+>|\*\*[^*]+\*\*|`[^`]+`)\s*/, '').replace(MENTION, '');
  // « Salons fermés » est une donnée du code, suivie de « pour @Membres » : deux mots connus suffisent, un seul si la phrase dit que c'est fait.
  const begins = n => k.starts.has(start(s, n) || ' ');
  return k.exact.has(key(s)) || begins(3) || begins(2) || k.exact.has(start(s, 2) || ' ') || (begins(1) && status(s) === 'ok') || /^Utilisation\b/.test(s);
};

// ------------------------------------------------------------------ décorer un message

const STARTED = /^(?:<a?:\w+:\d+>|\p{Extended_Pictographic})/u;
// L’icône passe-partout que Gestion (étoile), Coin (pièce) et le manager (outils) mettent devant un titre : elle laisse la place à la bonne.
const STAR = /^(?:(?:✨|🛠)\uFE0F?|<a?:(?:\w*sparkles\w*|294025staff|coin_coin|glow_(?:intelligence|outil)):\d+>)\s*(?=\S)/u;
const TITLE = /^((?:>\s*)?#{1,3}\s+)(\S.*)$/;
const FIELD = /^((?:>\s*)?(?:[-•]\s+)?)((?:__)?\*\*([^*\n]{2,60}?)\*\*.*)$/;
// « ・Commandes utiles », « • Modération » : l'icône remplace ce petit signe.
const bare = s => s.replace(/^([*_~]*)[・•·»▸►]\s*/, '$1');
const DEFAULTS = { Gestion: 'reglages', 'Gestion publique': 'reglages', 'Gestion V4': 'reglages', Shield: 'bouclier', Sanction: 'sanction', Blacklist: 'interdit', Giveaway: 'giveaway', 'Voice Master': 'vocal', Stats: 'stats', Tribunal: 'balance', Games: 'jeu', Musique: 'musique', 'Musique V2': 'musique', Manager: 'bot', Coin: 'coin', 'Ghost backup JS': 'sauvegarde', 'OAuth2 Restore': 'cle' };

// « État : Activé » : l'icône suit la valeur.
const STATE = [['inactif', /^(desactiv|inactif|coupe|eteint|hors ligne|non$)/], ['actif', /^(activ|actif|allume|en ligne|oui$)/]];
const stateOf = rest => STATE.find(([, re]) => re.test(plain(rest)))?.[0];

// env : { known, icon(nom) -> { id, name, text } ou null, fallback }. level 2 : titres et lignes d'infos ; 1 : titres seuls.
// some : une autre ligne du message a une icône, celles qui n'en ont pas reçoivent un point pour rester alignées.
function decorateText(content, env, level, some) {
  if (!/#|\*\*/.test(content)) return { out: content, titles: 0, fields: 0, icons: 0 };
  const lines = content.split('\n'), plan = [];
  let fence = false, titles = 0, fields = 0, run = []; // run : lignes d'infos qui se suivent
  // Une liste de noms (membres, rôles…) où un seul mot est connu par hasard reste sans icône.
  const end = () => { const named = run.filter(p => p); if (named.length * 2 > run.length || run.length < 3) plan.push(...named); run = []; };
  lines.forEach((line, n) => {
    if ((line.match(/```/g) || []).length % 2) { fence = !fence; return; }
    if (fence) return;
    const t = TITLE.exec(line), f = t ? null : FIELD.exec(line);
    if (!f) end();
    if (t) {
      titles++;
      const rest = t[2].replace(STAR, ''), star = rest !== t[2];
      const icon = (star || !STARTED.test(rest)) && rest[0] !== '`' ? iconOf(env.known, rest) : undefined;
      if (icon || (icon === null && !star)) plan.push([n, t[1], rest, icon || env.fallback]);
    } else if (f) {
      fields++;
      const icon = level > 1 && !STARTED.test(f[3]) ? iconOf(env.known, f[3]) : undefined;
      run.push(icon === undefined ? null : [n, f[1], f[2], (!icon || icon === 'info') && stateOf(line.slice(line.lastIndexOf('**') + 2)) || icon, true]);
    }
  });
  end();
  const icons = plan.filter(([, , , icon, field]) => field && icon).length;
  for (const [n, lead, rest, icon, field] of plan) {
    const e = icon ? env.icon(icon) : field && (icons || some) && !/[-•]/.test(lead) ? env.icon('point') : null; // une ligne de liste a déjà sa puce
    if (e) lines[n] = `${lead}${e.text} ${bare(rest)}`;
  }
  return { out: lines.join('\n'), titles, fields, icons };
}

const texts = (list, every = false, out = []) => { for (const c of list || []) { if (!every && isRaw(c)) continue; if (c?.type === 10) out.push(c); else if (c?.components) texts(c.components, every, out); } return out; };
const sizeOf = list => list.reduce((n, c) => n + c.content.length, 0);

// brut(bloc) ou brut(() => salon.send(…)) : un texte écrit par un client part tel quel, sans icône ajoutée.
// Un bloc est marqué par son `id` Discord : il reste brut quand le message est relu puis modifié.
const raw = new (require('async_hooks').AsyncLocalStorage)();
let marks = Math.floor(Math.random() * 1_000_000); // au hasard : un message d'avant un redémarrage garde ses numéros, et chacun doit être unique
function brut(x) {
  if (typeof x === 'function') return raw.run(true, x);
  const id = RAW + (marks = (marks + 1) % 1_000_000);
  if (typeof x?.setId === 'function') x.setId(id); else if (x) x.id = id;
  return x;
}
globalThis.__glowBrut = brut;
const entry = e => ({ id: e.id, name: e.name, animated: Boolean(e.animated) });
const real = label => typeof label === 'string' && /\p{L}{3}|^\d+ \p{L}/u.test(label) && !STARTED.test(label);

function button(c, env) {
  const icon = c.emoji || c.style === 6 || !real(c.label) ? undefined : iconOf(env.known, c.label);
  if (icon === undefined) return c;
  const e = env.icon(icon || (c.style === 5 ? 'lien' : ''));
  return e ? { ...c, emoji: entry(e) } : c;
}
// Ce qu'un menu propose : « Serveur dont les bans sont levés » propose des serveurs.
const ASKED = /^(?:(?:choisi(?:r|s|ssez)|selectionne[rz]?|quel(?:le)?s?|corriger|regler|voir|ouvrir|limiter|retirer|ajouter|enlever|supprimer|modifier) )?(?:(?:une?|les?|la|des|tes|ton|ta|vos|votre) )?(serveurs?|salons?|roles?|membres?|quelqu'un|categories?|bots?|rangs?|themes?|commandes?|modules?|tickets?|giveaways?|sauvegardes?)\b/;
const asked = placeholder => { const m = ASKED.exec(plain(placeholder)); return pick(!m ? placeholder : m[1] === "quelqu'un" ? 'membre' : m[1]); };
function menu(c, env) {
  const options = c.options || [];
  if (!options.length || options.some(o => o.emoji)) return c;
  // « Antilien · Désactivé » : l'état d'abord.
  const own = options.map(o => (real(o.label) ? stateOf(/ [·:] ([^·:]+)$/.exec(o.label)?.[1] || '') || iconOf(env.known, o.label) : null));
  // Une liste de salons, de membres ou de bots : l'icône de la question posée par le menu, la même partout.
  const all = c.placeholder && isKnown(env.known, c.placeholder) ? asked(c.placeholder) : null;
  if (!own.some(Boolean) && !all) return c;
  const mine = own.filter(Boolean).length * 2 >= options.length;
  const icons = options.map((o, n) => env.icon((mine ? own[n] : null) || all || (mine ? 'point' : '')));
  return icons.every(Boolean) ? { ...c, options: options.map((o, n) => ({ ...o, label: bare(o.label), emoji: entry(icons[n]) })) } : c;
}

// Les composants d'un message, avec leurs icônes. Les mêmes objets reviennent quand rien ne change.
function decorate(components, env, bad = false) {
  const all = texts(components), made = new Map();
  const fixed = sizeOf(texts(components, true)) - sizeOf(all); // les blocs laissés tels quels comptent dans la limite
  let titles = 0, fields = 0, icons = 0;
  for (const c of all) { const r = decorateText(c.content, env, 2); titles += r.titles; fields += r.fields; icons += r.icons; }
  for (const level of fields && fields <= MAX_LINES ? [2, 1] : [1]) {
    made.clear();
    let total = fixed;
    for (const c of all) { const { out } = decorateText(c.content, env, level, icons > 0); total += out.length; if (out !== c.content) made.set(c, out); }
    if (total <= MAX_TEXT) break;
    made.clear();
  }
  // Une réponse d'une phrase, sans titre : l'icône dit si c'est fait ou refusé.
  const head = all[0], line = head?.content.split('\n')[0] || '';
  const alone = !titles && !icons && fields < 2 && !fixed && all.length < 4 && !/^\*\*[^*]+(:\s*\*\*|\*\*\s*:)/.test(line);
  if (head && alone && !STARTED.test(line) && !/^(-#|>|```|[-•\d])/.test(line)) {
    const about = /^([^*:]{3,40}) : /.exec(line)?.[1]; // « Couleur globale : **rose** »
    const said = bad ? 'erreur' : status(line), known = about && isKnown(env.known, about);
    const e = !bad && !known && !isSentence(env.known, line) ? null : env.icon(known && said === 'info' && !/^Utilisation/.test(line) ? pick(about) || said : said);
    if (e && sizeOf(all) + e.text.length + 1 <= MAX_TEXT) made.set(head, `${e.text} ${head.content}`);
  }
  const walk = c => {
    if (!c || typeof c !== 'object' || isRaw(c)) return c;
    if (c.type === 10) return made.has(c) ? { ...c, content: made.get(c) } : c;
    if (c.type === 2) return button(c, env);
    if (c.type === 3) return menu(c, env);
    if (!c.components && !c.accessory) return c;
    return { ...c, ...(c.components && { components: c.components.map(walk) }), ...(c.accessory && { accessory: walk(c.accessory) }) };
  };
  return components.map(walk);
}

// ------------------------------------------------------------------ les images sur l'application de chaque bot

const images = () => require('./icones.json');
const PREFIX = 'glow_';
// Trois envois à la fois, chacun son tour : un bot qui arrive ne bloque pas les autres.
const lane = { active: 0, queue: [] };
function pump() {
  while (lane.active < 3 && lane.queue.length) {
    const s = lane.queue.shift();
    let held = true;
    const free = () => { if (held) { held = false; lane.active--; pump(); } };
    const slow = setTimeout(free, 5000).unref(); // Discord fait patienter ce bot : il rend sa place aux autres
    lane.active++;
    upload(s).finally(() => { clearTimeout(slow); free(); s.queued = false; line(s); });
  }
}
function line(s) { if (s.have && !s.stop && s.want.size && !s.queued) { s.queued = true; lane.queue.push(s); pump(); } }
async function upload(s) {
  const name = s.want.values().next().value;
  s.want.delete(name);
  if (s.have.has(name)) return;
  try {
    const e = await s.client.application.emojis.create({ name: PREFIX + name, attachment: Buffer.from(images()[name], 'base64') });
    save(s, name, e);
    s.errors = 0;
  } catch (e) {
    // Application pleine, bot arrêté ou refus répété : les messages partent sans ces icônes.
    if (e?.code === 30008 || ++s.errors >= 3) { s.stop = true; console.warn(`[decor] ${s.client.user?.tag || 'bot'} : ajout des emojis arrêté (${e?.message})`); }
  }
}
function save(s, name, e) {
  s.have.set(name, { id: e.id, name: e.name, text: `<:${e.name}:${e.id}>` });
  for (const [char, icon] of Object.entries(charsOf(s.product))) if (icon === name) s.chars?.set(char, { id: e.id, name: e.name, animated: false, text: `<:${e.name}:${e.id}>` });
}

const on = () => { try { return require('../config').decor !== false; } catch { return true; } };

// client : un bot, ou le manager (sans produit). chars : la table des emojis classiques remplacés (utils/appEmojis.js).
function attach(client, product, chars) {
  const s = { client, product, chars, have: null, want: new Set(), queued: false, stop: false, errors: 0 };
  const icon = name => {
    if (!name) return null;
    const e = s.have?.get(name);
    if (!e && s.have && !s.stop && images()[name]) { s.want = new Set([name, ...s.want]); line(s); } // demandée maintenant : elle passe devant
    return e || null;
  };
  let env = null;
  return {
    // own : les emojis déjà sur l'application.
    async ready(own) {
      s.have = new Map(); s.stop = false; s.errors = 0;
      for (const e of own.values()) if (e.name?.startsWith(PREFIX) && images()[e.name.slice(PREFIX.length)]) save(s, e.name.slice(PREFIX.length), e);
      env ??= { known: await knownOf(product), icon, fallback: DEFAULTS[product] || (product ? null : 'bot') };
      if (!on()) return;
      const first = ['ok', 'erreur', 'info', 'point', env.fallback], used = [...env.known.count].sort((a, b) => b[1] - a[1]).map(([n]) => n);
      s.want = new Set([...first, ...used, ...Object.values(product ? DOTS.bot : DOTS.manager)].filter(n => n && images()[n] && !s.have.has(n)));
      line(s);
    },
    apply(route, body) {
      if (raw.getStore()) return body;
      const hook = /^\/webhooks\/(\d+)\//.exec(route || '');
      // Un webhook du serveur recopie le message de quelqu'un : on n'y touche pas.
      if (!/^\/(channels\/\d+\/(messages|threads)|interactions\/|webhooks\/)/.test(route || '') || (hook && hook[1] !== client.application?.id)) return body;
      const at = body.data && (body.type === 4 || body.type === 7) ? 'data' : body.message?.components ? 'message' : null, box = at ? body[at] : body;
      if (!Array.isArray(box?.components) || !box.components.length || (body.type === 9 && body.data)) return body;
      const r = style.apply(box.components), components = env && s.have && on() ? decorate(r.components, env, r.mal) : r.components;
      return at ? { ...body, [at]: { ...box, components } } : { ...box, components };
    },
    // Discord a refusé un message décoré : un emoji a sans doute été supprimé, on relit la liste.
    async refresh() { try { await this.ready(await client.application.emojis.fetch()); } catch {} },
  };
}

module.exports = { attach, brut, pick, status, strings, knownOf, isKnown, decorate, RULES, CHARS, DOTS, PREFIX, DEFAULTS };
