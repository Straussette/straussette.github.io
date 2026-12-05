// Tests des fonctions pures de l'app (index.html) et du connecteur (ma-cave-mcp), sans navigateur ni réseau.
// Les fonctions sont lues dans les vrais fichiers (tests/outils.js) : rien n'est recopié ici.
// Lancement : node --test tests/ (ou tests/verifier.sh, qui fait tout).
const test = require('node:test');
const assert = require('node:assert/strict');
const { app, connecteur, declarations, scriptApp, scriptConnecteur } = require('./outils');

const AN = new Date().getFullYear();
// Les objets créés dans le bac à sable n'ont pas les mêmes prototypes : on compare leur contenu
const simple = (x) => JSON.parse(JSON.stringify(x ?? null));

// Fonctions copiées dans les deux fichiers (liste de CLAUDE.md et de relecteur-cave), hors statut()
// dont le texte diffère volontairement
const COPIEES = [
  'sansAccent', 'norm', 'cleVin', 'nettoyerDomaine', 'cleDomaine', 'nettoyerAppellation', 'cleCatalogue',
  'sansMentions', 'memeDomaine', 'declinProbable', 'valeurUnitaire', 'marcheUnitaire', 'facteurFormat',
  'regionVin', 'REGIONS_APPELLATION', 'VILLAGES_BOURGOGNE', 'PAYS_REGIONS',
];

const A = app(...COPIEES, 'statut', 'niveauCru', 'grandCruParAppellation', 'esc', 'slug', 'nomVin',
  'comparerPrix', 'etatCaisses', 'pasVin');
const C = connecteur(...COPIEES, 'statut', 'repartition');

// Un échantillon de vins variés, pour comparer les deux copies
const VINS = [
  { domaine: 'Domaine Leflaive', cuvee: '', appellation: 'Puligny-Montrachet 1er Cru (Les Pucelles)', millesime: 2019, couleur: 'Blanc', region: 'Bourgogne (Côte de Beaune)', prixMin: 120, prixMax: 160 },
  { domaine: 'Château Latour', appellation: 'Pauillac AOC', millesime: 2010, couleur: 'Rouge', format: 'Magnum', prixMin: 900 },
  { domaine: 'EARL Dupont Père et Fils', cuvee: 'Vieilles Vignes', appellation: 'Morgon', millesime: '2021', couleur: 'Rouge', region: 'Beaujolais', prix: 18 },
  { domaine: 'Clos Rougeard (Foucault)', appellation: 'Saumur-Champigny', millesime: 2015, couleur: 'Rouge', region: 'Loire', boireDe: 2022, boireA: 2035 },
  { domaine: 'Domaine Huet', cuvee: 'Le Haut-Lieu Moelleux', appellation: 'Vouvray', millesime: 1989, couleur: 'Blanc', region: 'Loire' },
  { domaine: 'Domaine Ramonet', appellation: 'Bâtard-Montrachet Grand Cru', millesime: 1996, couleur: 'Blanc', region: 'Bourgogne' },
  { domaine: 'Château d\'Yquem', appellation: 'Sauternes', millesime: 1990, couleur: 'Liquoreux', format: 'Demi-bouteille', prixMax: 300 },
  { domaine: 'Jean-Louis Chave', appellation: 'Hermitage', millesime: 2017, couleur: 'Rouge', region: 'Rhône Nord', garde: { ouverture: 2025, apogeeDe: 2030, apogeeA: 2045, avant: 2050 } },
  { domaine: 'Giacomo Conterno', cuvee: 'Monfortino', appellation: 'Barolo', millesime: 2013, couleur: 'Rouge', region: 'Piémont' },
  { domaine: 'Domaine Comte Abbatucci', appellation: 'Vin de France', couleur: 'Rosé', region: 'Corse (Porto-Vecchio)' },
  { domaine: 'Krug', cuvee: 'Grande Cuvée', appellation: 'Champagne', couleur: 'Effervescent', format: 'Jéroboam', prixMin: 200, prixMax: 260 },
  { domaine: '', appellation: '', couleur: '' },
  { domaine: 'Domaine Tissot', appellation: 'Château-Chalon', millesime: 1995, couleur: 'Blanc', region: 'Jura', format: 'Clavelin 62 cl' },
  { domaine: 'Domaine Rostaing', appellation: 'Côte-Rôtie', millesime: AN - 2, couleur: 'Rouge', boireDe: AN + 3, boireA: AN + 15 },
  { domaine: 'Domaine X', appellation: 'Chinon', millesime: AN - 6, couleur: 'Rouge', boireDe: AN - 4, boireA: AN },
  { domaine: 'Domaine Y', appellation: 'Muscadet', millesime: AN - 8, couleur: 'Blanc', boireA: AN - 1 },
  { domaine: 'Domaine Z', appellation: 'Pomerol', couleur: 'Rouge', region: 'Bordeaux' },
  { domaine: 'Bodegas Vega Sicilia', cuvee: 'Único', appellation: 'Ribera del Duero', millesime: 2009, couleur: 'Rouge', region: 'Espagne - Castille' },
];

// Le texte d'une fonction, sans ce qui peut différer entre les deux fichiers (types déjà retirés,
// commentaires, guillemets, espaces)
function corps(source, nom) {
  return declarations(source)[nom]
    .replace(/(^|\s)\/\/.*$/gm, '$1')
    .replace(/"/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/\s*([(){}[\],;:=<>|&?+])\s*/g, '$1')
    .trim();
}

test('Fonctions copiées : même texte dans l\'app et dans le connecteur', () => {
  const sApp = scriptApp(), sCon = scriptConnecteur();
  for (const nom of COPIEES) {
    // declinProbable : « norm(b.couleur || '') » dans l'app, « norm(b.couleur) » dans le connecteur (même résultat)
    const a = corps(sApp, nom).replace("norm(b.couleur||'')", 'norm(b.couleur)');
    const c = corps(sCon, nom).replace("norm(b.couleur||'')", 'norm(b.couleur)');
    assert.equal(c, a, `${nom} diffère entre index.html et ma-cave-mcp/index.ts`);
  }
});

test('Fonctions copiées : mêmes résultats sur un échantillon de vins', () => {
  for (const b of VINS) {
    for (const nom of ['cleVin', 'cleCatalogue', 'declinProbable', 'valeurUnitaire', 'marcheUnitaire', 'regionVin']) {
      assert.deepEqual(simple(C[nom](b)), simple(A[nom](b)), `${nom}(${JSON.stringify(b)})`);
    }
    assert.equal(C.cleDomaine(b.domaine), A.cleDomaine(b.domaine));
    assert.equal(C.nettoyerAppellation(b.appellation), A.nettoyerAppellation(b.appellation));
    assert.equal(C.facteurFormat(b.format), A.facteurFormat(b.format));
  }
});

test('statut() : mêmes seuils dans l\'app et dans le connecteur', () => {
  // L'app renvoie une classe, le connecteur une phrase : on compare la catégorie
  const categorie = (s) => s === null || s === 'fenêtre inconnue' ? 'inconnue'
    : /^(trop tôt|tot)/i.test(s) ? 'tot'
    : /^(à boire bientôt|vite)/i.test(s) ? 'vite'
    : /^(à boire d'urgence|passe)/i.test(s) ? 'passe' : 'ok';
  const autres = [];
  for (let de = AN - 3; de <= AN + 3; de++) for (let a = AN - 3; a <= AN + 3; a++) autres.push({ boireDe: de, boireA: a });
  for (const o of [AN - 2, AN, AN + 2]) autres.push({ garde: { ouverture: o, apogeeDe: o + 2, apogeeA: o + 4, avant: o + 6 } });
  for (const b of [...VINS, ...autres, { boireA: AN }, { boireDe: AN }]) {
    const sa = A.statut(b);
    assert.equal(categorie(C.statut(b)), categorie(sa && sa.cls), JSON.stringify(b));
  }
});

test('cleVin : regroupe les mêmes vins, sépare les formats', () => {
  const v = { domaine: 'Domaine Leflaive', appellation: 'Puligny-Montrachet', millesime: 2019 };
  assert.equal(A.cleVin(v), A.cleVin({ ...v, domaine: 'domaine  LEFLAIVE' }));
  assert.equal(A.cleVin({ ...v, millesime: '' }).split('|')[3], 'nm');
  assert.notEqual(A.cleVin(v), A.cleVin({ ...v, format: 'Magnum' }));
  assert.notEqual(A.cleVin(v), A.cleVin({ ...v, millesime: 2020 }));
});

test('nettoyerDomaine et cleDomaine : une seule écriture par producteur', () => {
  assert.equal(A.nettoyerDomaine('EARL Domaine Dupont (Vosne-Romanée)'), 'Domaine Dupont');
  assert.equal(A.nettoyerDomaine('Domaine Dupont, anciennement Martin'), 'Domaine Dupont');
  assert.equal(A.nettoyerDomaine('Domaine Dupont. Vous avez écrit autre chose'), 'Domaine Dupont');
  assert.equal(A.nettoyerDomaine(null), '');
  assert.equal(A.cleDomaine('Château de la Tour'), A.cleDomaine('Château La Tour'));
  assert.equal(A.cleDomaine('Domaine Dupont Père et Fils'), 'dupont');
  assert.equal(A.cleDomaine('Clos Rougeard'), 'rougeard');
});

test('nettoyerAppellation et cleCatalogue', () => {
  assert.equal(A.nettoyerAppellation('Pauillac AOC (Médoc)'), 'Pauillac');
  assert.equal(A.cleCatalogue({ domaine: 'Domaine Faiveley', appellation: 'Mercurey', cuvee: 'Mercurey', millesime: 2020 }), 'vin:faiveley||mercurey|2020');
  assert.equal(A.cleCatalogue({ domaine: 'Domaine Faiveley', appellation: 'Mercurey', cuvee: 'Clos des Myglands', millesime: '' }), 'vin:faiveley|clos des myglands|mercurey|nm');
  assert.equal(A.cleCatalogue({ domaine: '', appellation: 'Mercurey' }), null);
  assert.equal(A.cleCatalogue({ domaine: 'Faiveley', appellation: '' }), null);
  // Le format ne compte pas : un magnum reprend la fiche de la bouteille
  assert.equal(A.cleCatalogue({ domaine: 'A', appellation: 'Chinon', format: 'Magnum' }), A.cleCatalogue({ domaine: 'A', appellation: 'Chinon' }));
});

test('memeDomaine : un nom plus court du même domaine', () => {
  assert.equal(A.memeDomaine('comte liger belair', 'liger belair'), true);
  assert.equal(A.memeDomaine('roulot', 'roulot'), true);
  assert.equal(A.memeDomaine('la tour', 'tour blanche'), false); // aucun mot de 4 lettres en commun suffisant
  assert.equal(A.memeDomaine('', 'roulot'), false);
  assert.equal(A.memeDomaine('roulot', 'leflaive'), false);
});

test('facteurFormat, valeurUnitaire et marcheUnitaire', () => {
  const f = (x) => A.facteurFormat(x);
  assert.deepEqual(simple([f(''), f('Bouteille'), f('Magnum'), f('1,5 L'), f('Double magnum'), f('Jéroboam'), f('Impériale'), f('Demi-bouteille'), f('37,5 cl'), f('Clavelin')]),
    [1, 1, 2, 2, 4, 4, 8, 0.5, 0.5, 0.83]);
  assert.equal(A.valeurUnitaire({ prixMin: 20, prixMax: 30 }), 25);
  assert.equal(A.valeurUnitaire({ prixMin: 20, prixMax: 30, format: 'Magnum' }), 50);
  assert.equal(A.valeurUnitaire({ prixMax: 40 }), 40);
  assert.equal(A.valeurUnitaire({ prix: 12 }), 12); // sans prix du marché : le prix payé
  assert.equal(A.valeurUnitaire({}), 0);
  assert.equal(A.marcheUnitaire({ prix: 12 }), 0); // le prix payé n'est pas un prix du marché
  assert.equal(A.marcheUnitaire({ prixMin: 10, format: 'Demi' }), 5);
});

test('declinProbable : vieux blancs secs seulement', () => {
  assert.equal(A.declinProbable({ couleur: 'Blanc', millesime: AN - 30, appellation: 'Meursault' }), 30);
  assert.equal(A.declinProbable({ couleur: 'Blanc', millesime: AN - 24, appellation: 'Meursault' }), 0);
  assert.equal(A.declinProbable({ couleur: 'Rouge', millesime: AN - 40 }), 0);
  assert.equal(A.declinProbable({ couleur: 'Blanc', millesime: AN - 40, appellation: 'Sauternes' }), 0);
  assert.equal(A.declinProbable({ couleur: 'Blanc', millesime: AN - 40, appellation: 'Côtes du Jura', cuvee: 'Vin Jaune' }), 0);
  assert.equal(A.declinProbable({ couleur: 'Blanc', millesime: AN - 40, appellation: 'Vouvray', classement: 'Moelleux' }), 0);
  assert.equal(A.declinProbable({ couleur: 'Blanc' }), 0);
});

test('statut() de l\'app : fenêtre simple et garde affinée', () => {
  const cls = (b) => A.statut(b)?.cls ?? null;
  assert.equal(cls({}), null);
  assert.equal(cls({ boireDe: AN + 1 }), 'tot');
  assert.equal(cls({ boireDe: AN - 1, boireA: AN + 5 }), 'ok');
  assert.equal(cls({ boireA: AN + 1 }), 'vite');
  assert.equal(cls({ boireA: AN }), 'vite');
  assert.equal(cls({ boireA: AN - 1 }), 'passe');
  const g = (o) => ({ garde: { ouverture: AN + o, apogeeDe: AN + o + 2, apogeeA: AN + o + 4, avant: AN + o + 6 } });
  assert.equal(cls(g(1)), 'tot');
  assert.equal(cls(g(0)), 'ok');     // ouvrable
  assert.equal(cls(g(-3)), 'ok');    // à l'apogée
  assert.match(A.statut(g(-3)).txt, /apogée/);
  assert.equal(cls(g(-5)), 'vite');
  assert.equal(cls(g(-7)), 'passe');
  // Un vieux blanc sec passe avant la fiche
  assert.equal(cls({ couleur: 'Blanc', millesime: AN - 30, boireA: AN + 10 }), 'passe');
});

test('niveauCru et grandCruParAppellation', () => {
  assert.equal(A.niveauCru({ appellation: 'Gevrey-Chambertin 1er Cru' }), 'pc');
  assert.equal(A.niveauCru({ classement: 'Premier Grand Cru Classé' }), 'pc');
  assert.equal(A.niveauCru({ appellation: 'Corton-Charlemagne Grand Cru' }), 'gc');
  assert.equal(A.niveauCru({ appellation: 'Bourgogne' }), '');
  // Grands crus qui ne portent pas la mention
  assert.equal(A.grandCruParAppellation({ appellation: 'Clos de Vougeot' }), true);
  assert.equal(A.grandCruParAppellation({ appellation: 'Chambertin' }), true);
  assert.equal(A.grandCruParAppellation({ appellation: 'Gevrey-Chambertin' }), false);
});

test('regionVin : grande région et sous-région', () => {
  const r = (b) => simple(A.regionVin(b));
  assert.deepEqual(r({ region: 'Bourgogne (Côte de Beaune)', appellation: 'Meursault' }), { region: 'Bourgogne', sous: 'Côte de Beaune' });
  assert.deepEqual(r({ appellation: 'Gevrey-Chambertin' }), { region: 'Bourgogne', sous: 'Côte de Nuits' });
  assert.deepEqual(r({ appellation: 'Morgon' }), { region: 'Beaujolais', sous: '' });
  assert.deepEqual(r({ appellation: 'Pauillac' }), { region: 'Bordeaux', sous: 'Rive gauche' });
  assert.deepEqual(r({ region: 'Bordeaux', appellation: 'Pomerol' }), { region: 'Bordeaux', sous: 'Rive droite' });
  assert.deepEqual(r({ region: 'Vallée du Rhône septentrionale' }), { region: 'Rhône', sous: 'Rhône Nord' });
  assert.deepEqual(r({ region: 'Piémont' }), { region: 'Italie', sous: 'Piémont' });
  assert.deepEqual(r({ region: 'Corse (Porto-Vecchio)' }), { region: 'Corse', sous: 'Porto-Vecchio' });
  assert.deepEqual(r({}), { region: 'Région inconnue', sous: '' });
});

test('esc : tout ce qui entre dans le HTML est échappé', () => {
  assert.equal(A.esc('<img src=x onerror="alert(\'1\')">&'), '&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;');
  assert.equal(A.esc(null), '');
  assert.equal(A.esc(0), '0');
});

test('nomVin : nom lisible, classement sans redite', () => {
  assert.equal(A.nomVin({ domaine: 'Roulot', appellation: 'Meursault', classement: 'Village', millesime: 2020 }), 'Roulot · Meursault · Village · 2020');
  assert.equal(A.nomVin({ domaine: 'Rousseau', appellation: 'Chambertin Grand Cru', classement: 'Grand Cru' }), 'Rousseau · Chambertin Grand Cru');
  assert.equal(A.nomVin({ domaine: 'Krug', format: 'Magnum' }), 'Krug (Magnum)');
  assert.equal(A.nomVin({}), 'Vin sans nom');
});

test('comparerPrix : prix proposé contre prix du marché, ajusté au format', () => {
  assert.equal(A.comparerPrix({ prix: 0 }, { prixMin: 10 }), null);
  assert.equal(A.comparerPrix({ prix: 20 }, null), null);
  assert.equal(A.comparerPrix({ prix: 20 }, {}), null);
  assert.equal(A.comparerPrix({ prix: 40 }, { prixMin: 45, prixMax: 55 }).cls, 'p-ouverte'); // −20 %
  assert.equal(A.comparerPrix({ prix: 60 }, { prixMin: 45, prixMax: 55 }).cls, 'p-alerte');  // +20 %
  assert.equal(A.comparerPrix({ prix: 52 }, { prixMin: 45, prixMax: 55 }).cls, 'p-neutre');
  // Un magnum à 100 € pour un vin à 50 € la bouteille : au prix du marché
  assert.equal(A.comparerPrix({ prix: 100, data: { format: 'Magnum' } }, { prixMin: 50 }).cls, 'p-neutre');
});

test('Caisses : pas imposé et remplissage', () => {
  assert.equal(A.pasVin({ data: { pas: '6' } }), 6);
  assert.equal(A.pasVin({ data: {} }), 1);
  assert.equal(A.pasVin({}), 1);
  assert.match(A.etatCaisses(12, 6), /2 caisses de 6 · ✓ caisses complètes/);
  assert.match(A.etatCaisses(7, 6), /1 caisse de 6.*il manque 5 bouteilles/);
  assert.match(A.etatCaisses(2, 3), /0 caisse de 3.*il manque 1 bouteille pour/);
});

test('Connecteur : repartition() regroupe comme l\'onglet Stats', () => {
  const r = C.repartition([
    { region: 'Bourgogne (Côte de Nuits)', appellation: 'Vosne-Romanée 1er Cru', couleur: 'Rouge', quantite: 2, prixMin: 100, prixMax: 140 },
    { appellation: 'Meursault', couleur: 'Blanc', quantite: 1, prix: 60 },
    { appellation: 'Pauillac', couleur: 'Rouge', quantite: 3, prixMin: 50 },
    { appellation: 'Chinon', couleur: 'Rouge', quantite: 0 },
  ]);
  assert.equal(r.bouteilles, 6);
  assert.deepEqual(simple(r.par_region.map((x) => [x.nom, x.bouteilles]).sort()), [['Bordeaux', 3], ['Bourgogne', 3]]);
  assert.deepEqual(simple(r.par_sous_region.map((x) => x.nom).sort()), ['Bordeaux › Rive gauche', 'Bourgogne › Côte de Beaune', 'Bourgogne › Côte de Nuits']);
  assert.deepEqual(simple(r.par_appellation.map((x) => x.nom).sort()), ['Meursault', 'Pauillac', 'Vosne-Romanée']);
  assert.deepEqual(simple(r.prix_unitaire_eur), { bas: 50, median: 60, haut: 120 });
});
