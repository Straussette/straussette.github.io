// Vérification de l'app dans un vrai navigateur (Playwright + Chromium), sans réseau :
// Supabase est simulé (une cave de test, un compte administrateur), rien n'est lu ni écrit de réel.
// On parcourt les onglets, on ouvre la fiche d'un vin, la fenêtre d'ajout, « Mon compte », on joue
// « + », la recherche et la déconnexion, puis on vérifie :
//  - aucune erreur JavaScript ni console.error ;
//  - les éléments principaux de chaque onglet sont affichés ;
//  - pas de défilement horizontal sur un écran de téléphone (390 px), en clair comme en sombre ;
//  - les modifications partent bien vers Supabase (synchronisation).
// Lancement : node tests/navigateur.js (ou tests/verifier.sh, qui fait tout).
// Captures facultatives : CAPTURES=/un/dossier node tests/navigateur.js (jamais dans le dépôt).
const path = require('path');
const http = require('http');
const fs = require('fs');
const { chromium } = require('playwright');

const RACINE = path.join(__dirname, '..');
const UID = '11111111-2222-4333-8444-555555555555';
const AN = new Date().getFullYear();
const CAPTURES = process.env.CAPTURES || '';

// La cave de test : couleurs, régions, formats, fenêtres de garde et journal variés
const vin = (n, v) => ({ id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, quantite: 1, ajoute: `${AN - 1}-03-0${(n % 9) + 1}`, ...v });
const BOUTEILLES = [
  vin(1, { domaine: 'Domaine Leflaive', appellation: 'Puligny-Montrachet 1er Cru', cuvee: 'Les Pucelles', millesime: 2019, couleur: 'Blanc', region: 'Bourgogne (Côte de Beaune)', quantite: 3, prixMin: 150, prixMax: 190, prix: 120, boireDe: AN - 1, boireA: AN + 8 }),
  vin(2, { domaine: 'Château Latour', appellation: 'Pauillac', millesime: 2010, couleur: 'Rouge', region: 'Bordeaux', format: 'Magnum', quantite: 1, prixMin: 900, prixMax: 1100, classement: 'Premier Grand Cru Classé', garde: { ouverture: AN + 2, apogeeDe: AN + 8, apogeeA: AN + 25, avant: AN + 35 } }),
  vin(3, { domaine: 'Domaine Dupont', appellation: 'Morgon', cuvee: 'Côte du Py', millesime: AN - 3, couleur: 'Rouge', region: 'Beaujolais', quantite: 6, prix: 18, boireA: AN }),
  vin(4, { domaine: 'Domaine Rousseau', appellation: 'Chambertin', millesime: 2015, couleur: 'Rouge', quantite: 2, prixMin: 800, boireDe: AN + 3, boireA: AN + 30 }),
  vin(5, { domaine: 'Krug', cuvee: 'Grande Cuvée', appellation: 'Champagne', couleur: 'Effervescent', quantite: 2, prixMin: 200, prixMax: 240 }),
  vin(6, { domaine: 'Domaine Ramonet', appellation: 'Chassagne-Montrachet', millesime: AN - 30, couleur: 'Blanc', region: 'Bourgogne', quantite: 1 }),
  vin(7, { domaine: 'Giacomo Conterno', appellation: 'Barolo', millesime: 2013, couleur: 'Rouge', region: 'Piémont', quantite: 1, prixMax: 600 }),
  vin(8, { domaine: 'Château d\'Yquem', appellation: 'Sauternes', millesime: 2001, couleur: 'Liquoreux', format: 'Demi-bouteille', quantite: 2, prixMin: 250 }),
  // Vin bu (plus en cave) avec son journal et une dégustation
  vin(9, { domaine: 'Domaine Huet', appellation: 'Vouvray', cuvee: 'Le Mont Sec', millesime: 2018, couleur: 'Blanc', region: 'Loire', quantite: 0,
    ouvertures: [`${AN}-01-12T20:00:00.000Z`, `${AN}-02-14T20:00:00.000Z`],
    degustations: [{ date: `${AN}-02-14`, etat: 'apogee', note: 16.5, commentaire: 'Tendu, <b>salin</b>.' }] }),
  // Vin goûté ailleurs, hors cave
  vin(10, { domaine: 'Domaine Tissot', appellation: 'Arbois', couleur: 'Rouge', quantite: 0, horsCave: true,
    ouvertures: [`${AN}-03-01T20:00:00.000Z`], ailleurs: { [`${AN}-03-01T20:00:00.000Z`]: 'Chez des amis' } }),
];

// Serveur local des fichiers du dépôt
function servir() {
  const types = { '.html': 'text/html; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
  const serveur = http.createServer((req, res) => {
    const chemin = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const fichier = path.join(RACINE, chemin === '/' ? 'index.html' : chemin);
    if (!fichier.startsWith(RACINE) || !fs.existsSync(fichier) || fs.statSync(fichier).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(fichier)] || 'application/octet-stream' });
    fs.createReadStream(fichier).pipe(res);
  });
  return new Promise((ok) => serveur.listen(0, '127.0.0.1', () => ok(serveur)));
}

// Supabase simulé. Les écritures sont notées dans `ecritures`.
function simulerSupabase(page, ecritures) {
  return page.route(/supabase\.co\//, (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    const repondre = (corps, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(corps) });
    if (req.method() !== 'GET' && p.startsWith('/rest/v1/') && !p.startsWith('/rest/v1/rpc/')) {
      ecritures.push({ methode: req.method(), chemin: p, corps: req.postData() });
      return repondre([], 201);
    }
    if (p === '/rest/v1/bouteilles') return repondre(BOUTEILLES.map(({ id, ...data }) => ({ id, data, photo_path: null })));
    if (p === '/rest/v1/profils') return repondre([{ user_id: UID, pseudo: 'Testeur', claude_defaut: false }]);
    if (p === '/rest/v1/admins') return repondre([{ user_id: UID }]);
    if (p === '/rest/v1/membres') return repondre([{ user_id: UID, plafond: 0 }]);
    if (p.startsWith('/rest/v1/rpc/')) return repondre(p.endsWith('etat_cle_connecteur') ? null : []);
    if (p.startsWith('/rest/v1/')) return repondre([]);
    if (p === '/auth/v1/user') return repondre({ id: UID, email: 'testeur@exemple.fr', user_metadata: { pseudo: 'Testeur' } });
    if (p.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204 });
    if (p.startsWith('/storage/v1/')) return repondre([]);
    // Fonctions serveur (recherche payante, connecteur) : jamais appelées pendant ce test
    return repondre({ error: 'indisponible pendant les tests' }, 503);
  });
}

let echecs = 0;
const verifier = (ok, message) => {
  if (ok) console.log(`  ✓ ${message}`);
  else { console.log(`  ✗ ${message}`); echecs++; }
};

async function pasDeDefilementHorizontal(page, ou) {
  const trop = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  verifier(trop <= 1, `${ou} : pas de défilement horizontal${trop > 1 ? ` (${trop} px de trop)` : ''}`);
}

async function capture(page, nom) {
  if (!CAPTURES) return;
  fs.mkdirSync(CAPTURES, { recursive: true });
  await page.screenshot({ path: path.join(CAPTURES, `${nom}.png`), fullPage: false });
}

async function parcours(navigateur, adresse, theme) {
  console.log(`\n▶ Connecté, thème ${theme}`);
  const contexte = await navigateur.newContext({ viewport: { width: 390, height: 844 }, colorScheme: theme, locale: 'fr-FR' });
  const page = await contexte.newPage();
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(`pageerror : ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') erreurs.push(`console.error : ${m.text()}`); });
  page.on('dialog', (d) => d.accept()); // confirmations (« Se déconnecter ? »…)
  const ecritures = [];
  await simulerSupabase(page, ecritures);
  await page.addInitScript((uid) => {
    if (sessionStorage.getItem('deja')) return; // la déconnexion doit rester une déconnexion au rechargement
    sessionStorage.setItem('deja', '1');
    localStorage.setItem('ma-cave-session', JSON.stringify({
      access_token: 'jeton-de-test', refresh_token: 'renouvellement-de-test',
      expires_at: Math.floor(Date.now() / 1000) + 30 * 24 * 3600,
      user: { id: uid, email: 'testeur@exemple.fr', pseudo: 'Testeur', claudeDefaut: false },
    }));
  }, UID);

  await page.goto(adresse);
  await page.waitForFunction(() => typeof bottles !== 'undefined' && bottles.length > 0, null, { timeout: 15000 });
  await page.waitForTimeout(500);

  // Ma cave
  verifier(await page.isVisible('#onglets'), 'les onglets sont affichés');
  verifier(!(await page.isVisible('#accueil')), 'l\'écran d\'accueil des visiteurs est caché');
  verifier(await page.evaluate(() => bottles.length) === BOUTEILLES.length, `les ${BOUTEILLES.length} vins du compte sont chargés`);
  const stats = await page.textContent('#stats');
  verifier(/\d/.test(stats || ''), `le résumé de la cave est affiché (« ${(stats || '').trim().slice(0, 60)} »)`);
  verifier(await page.isVisible('#ongletAdmin'), 'l\'onglet Admin est visible pour un administrateur');
  // Tout déplier (tri intelligent) pour voir chaque carte
  await page.selectOption('#group', { index: 0 }).catch(() => {});
  await page.waitForTimeout(200);
  const cartes = await page.locator('#list .card').count();
  verifier(cartes > 0, `la liste affiche des cartes (${cartes})`);
  await pasDeDefilementHorizontal(page, 'Ma cave');
  await capture(page, `cave-${theme}`);

  // Recherche
  await page.fill('#search', 'leflaive');
  await page.waitForTimeout(200);
  const trouves = await page.locator('#list .card[data-id]').count();
  verifier(trouves === 1, `la recherche « leflaive » ne garde qu'un vin (${trouves})`);
  // « + » sur ce vin : la quantité monte et part vers Supabase
  const avant = ecritures.length;
  await page.locator('#list .card[data-id] [data-act="plus"]').first().click();
  await page.waitForTimeout(300);
  verifier(await page.evaluate((id) => bottles.find((b) => b.id === id).quantite, BOUTEILLES[0].id) === BOUTEILLES[0].quantite + 1, '« + » ajoute une bouteille');
  await page.evaluate(() => typeof synchroniser === 'function' && synchroniser());
  await page.waitForTimeout(800);
  verifier(ecritures.slice(avant).some((e) => e.chemin === '/rest/v1/bouteilles'), 'la modification est envoyée à Supabase (table bouteilles)');
  // Page de consultation du vin
  await page.locator('#list .card[data-id] [data-act="edit"]').first().click();
  await page.waitForTimeout(300);
  verifier(await page.evaluate(() => document.querySelector('#dlgVue').open), 'la page de consultation du vin s\'ouvre');
  const vue = await page.textContent('#dlgVue');
  verifier(/Leflaive/.test(vue) && /Pucelles/.test(vue), 'elle montre le domaine et la cuvée');
  await pasDeDefilementHorizontal(page, 'Fiche du vin');
  await capture(page, `fiche-${theme}`);
  await page.keyboard.press('Escape');
  await page.fill('#search', '');
  await page.waitForTimeout(200);

  // Fenêtre d'ajout
  await page.click('#btnAdd');
  await page.waitForTimeout(300);
  const ajoutOuvert = await page.evaluate(() => [...document.querySelectorAll('dialog')].some((d) => d.open));
  verifier(ajoutOuvert, 'le bouton « + Ajouter des bouteilles » ouvre une fenêtre');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // Les autres onglets
  const ONGLETS = [
    ['stats', '#vueStats'], ['bues', '#vueBues'], ['commandes', '#vueCommandes'], ['conseils', '#vueConseils'], ['admin', '#vueAdmin'],
  ];
  for (const [vue, selecteur] of ONGLETS) {
    await page.click(`#onglets button[data-vue="${vue}"]`);
    await page.waitForTimeout(500);
    verifier(await page.isVisible(selecteur) && !(await page.isVisible('#vueCave')), `onglet ${vue} : sa vue seule est affichée`);
    const texte = (await page.textContent(selecteur)) || '';
    verifier(texte.trim().length > 20, `onglet ${vue} : du contenu est affiché`);
    if (vue === 'bues') {
      verifier(/Huet/.test(texte) && /Tissot/.test(texte), 'Dégustées : le vin bu et le vin goûté ailleurs sont dans le journal');
      verifier(!/<b>salin<\/b>/.test(await page.innerHTML(selecteur)), 'Dégustées : le commentaire est échappé');
    }
    await pasDeDefilementHorizontal(page, `Onglet ${vue}`);
    await capture(page, `${vue}-${theme}`);
  }
  await page.click('#onglets button[data-vue="cave"]');

  // Mon compte puis déconnexion
  await page.click('#btnCompte');
  await page.waitForTimeout(300);
  verifier(await page.evaluate(() => document.querySelector('#dlgCompte').open), '« Mon compte » s\'ouvre');
  const deconnexion = page.locator('#dlgCompte button', { hasText: /déconnecter/i }).first();
  if (await deconnexion.count()) {
    await deconnexion.click();
    await page.waitForTimeout(600);
    await page.keyboard.press('Escape');
    verifier(await page.evaluate(() => !localStorage.getItem('ma-cave-session')), 'la déconnexion efface la session');
    verifier(await page.isHidden('#onglets'), 'après la déconnexion, les onglets disparaissent');
  } else verifier(false, 'bouton de déconnexion trouvé dans « Mon compte »');

  verifier(erreurs.length === 0, `aucune erreur JavaScript${erreurs.length ? ` :\n    ${erreurs.join('\n    ')}` : ''}`);
  await contexte.close();
}

async function visiteur(navigateur, adresse) {
  console.log('\n▶ Visiteur non connecté');
  const contexte = await navigateur.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-FR' });
  const page = await contexte.newPage();
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  await simulerSupabase(page, []);
  await page.goto(adresse);
  await page.waitForTimeout(800);
  verifier(await page.isVisible('#accueil'), 'l\'écran d\'accueil est affiché');
  verifier(await page.isHidden('#onglets'), 'les onglets sont cachés');
  verifier(await page.isHidden('#vueCave'), 'la cave est cachée');
  await pasDeDefilementHorizontal(page, 'Accueil');
  verifier(erreurs.length === 0, `aucune erreur JavaScript${erreurs.length ? ` : ${erreurs.join(' | ')}` : ''}`);
  await contexte.close();
}

(async () => {
  const serveur = await servir();
  const adresse = `http://127.0.0.1:${serveur.address().port}/`;
  const navigateur = await chromium.launch();
  try {
    await visiteur(navigateur, adresse);
    await parcours(navigateur, adresse, 'light');
    await parcours(navigateur, adresse, 'dark');
  } catch (e) {
    console.log(`✗ Le test s'est arrêté : ${e.message}`);
    echecs++;
  } finally {
    await navigateur.close();
    serveur.close();
  }
  console.log(echecs ? `\n✗ ${echecs} vérification(s) en échec` : '\n✓ App vérifiée dans le navigateur');
  process.exit(echecs ? 1 : 0);
})();
