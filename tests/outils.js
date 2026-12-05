// Outils communs aux tests : on lit les fonctions directement dans index.html et dans le connecteur,
// sans rien recopier, pour tester le vrai code (et vérifier que les deux copies disent la même chose).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { stripTypeScriptTypes } = require('module');

const RACINE = path.join(__dirname, '..');
const APP = path.join(RACINE, 'index.html');
const CONNECTEUR = path.join(RACINE, 'supabase/functions/ma-cave-mcp/index.ts');

// Le script de l'app (entre <script> et </script>)
function scriptApp() {
  const html = fs.readFileSync(APP, 'utf8');
  return html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
}

// Le connecteur sans ses types TypeScript (même nombre de lignes)
function scriptConnecteur() {
  return stripTypeScriptTypes(fs.readFileSync(CONNECTEUR, 'utf8'));
}

// Déclarations de haut niveau (en colonne 0) : nom → texte. Une déclaration court sur les lignes
// indentées (ou vides) qui suivent, plus la ligne fermante en colonne 0 (« } », « ]; »…) s'il y en a une.
function declarations(source) {
  const lignes = source.split('\n');
  const decl = {};
  for (let i = 0; i < lignes.length; i++) {
    const m = lignes[i].match(/^(?:export\s+)?(?:async\s+)?(?:function\s*\*?\s*([\p{L}\w$]+)|(?:const|let|var)\s+([\p{L}\w$]+)\s*=)/u);
    if (!m) continue;
    let j = i;
    while (j + 1 < lignes.length && (lignes[j + 1] === '' || /^\s/.test(lignes[j + 1]))) j++;
    if (j + 1 < lignes.length && /^[}\])]/.test(lignes[j + 1])) j++;
    while (j > i && lignes[j] === '') j--;
    decl[m[1] || m[2]] = lignes.slice(i, j + 1).join('\n');
  }
  return decl;
}

// Charge les fonctions demandées et tout ce dont elles dépendent dans le même fichier,
// dans un bac à sable sans DOM ni réseau. Renvoie un objet { nom: valeur }.
function charger(source, noms) {
  const decl = declarations(source);
  const pris = new Set();
  const ajouter = (nom) => {
    if (pris.has(nom) || !decl[nom]) return;
    pris.add(nom);
    for (const autre of Object.keys(decl)) {
      if (autre !== nom && new RegExp(`(?<![\\p{L}\\w$.])${autre.replace(/\$/g, '\\$')}(?![\\p{L}\\w$])`, 'u').test(decl[nom])) ajouter(autre);
    }
  };
  for (const n of noms) {
    if (!decl[n]) throw new Error(`Déclaration introuvable : ${n}`);
    ajouter(n);
  }
  // Ordre d'origine du fichier, pour que les constantes existent avant d'être lues
  const ordre = Object.keys(decl).filter((n) => pris.has(n));
  const code = ordre.map((n) => decl[n].replace(/^export\s+/, '')).join('\n;\n')
    + `\n;({ ${noms.join(', ')} })`;
  return vm.runInNewContext(code, { console, URL, Date, Intl, Math }, { filename: 'extrait.js' });
}

const app = (...noms) => charger(scriptApp(), noms);
const connecteur = (...noms) => charger(scriptConnecteur(), noms);

module.exports = { RACINE, APP, CONNECTEUR, scriptApp, scriptConnecteur, declarations, app, connecteur };
