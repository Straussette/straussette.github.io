#!/usr/bin/env bash
# Vérifications à passer avant chaque push (lancées aussi sur GitHub à chaque PR et sur main) :
#  1. syntaxe du script de l'app et des deux fonctions Supabase ;
#  2. version de l'app : même valeur dans index.html et version.txt, augmentée si index.html a changé ;
#  3. fonctions pures de l'app et du connecteur, et copies identiques des deux côtés (tests/fonctions.test.js) ;
#  4. app dans un vrai navigateur, Supabase simulé : onglets, fiche, ajout, déconnexion, clair et sombre (tests/navigateur.js).
# Il faut Node 22 et, pour l'étape 4, Playwright avec Chromium (déjà là dans Claude Code sur le web).
# Usage : tests/verifier.sh   (code de sortie 0 si tout passe)
cd "$(dirname "$0")/.." || exit 1
echecs=0
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
etape() { echo; echo "▶ $1"; }
rate() { echo "✗ $1"; echecs=$((echecs + 1)); }

etape "Syntaxe"
awk '/<script>/{f=1;next}/<\/script>/{f=0}f' index.html > "$TMP/app.js"
if node --check "$TMP/app.js"; then echo "✓ index.html"; else rate "Syntaxe du script de index.html"; fi
for f in supabase/functions/*/index.ts; do
  nom=$(basename "$(dirname "$f")")
  node --no-warnings -e "process.stdout.write(require('module').stripTypeScriptTypes(require('fs').readFileSync(process.argv[1], 'utf8')))" "$f" > "$TMP/$nom.mjs" \
    && node --check "$TMP/$nom.mjs" && echo "✓ $nom" || rate "Syntaxe de $f"
done

etape "Version de l'app"
version=$(grep -o -m1 '<meta name="app-version" content="[^"]*"' index.html | head -1 | sed 's/.*content="//; s/"$//')
if [ "$version" = "$(tr -d '[:space:]' < version.txt)" ]; then echo "✓ version.txt = $version"; else rate "version.txt ($(cat version.txt)) diffère de app-version ($version)"; fi
git fetch -q --depth=50 origin main 2>/dev/null
if ! git rev-parse -q --verify origin/main >/dev/null; then
  echo "– origin/main introuvable : comparaison sautée"
elif git diff --quiet origin/main -- index.html; then
  echo "✓ index.html inchangé par rapport à main"
else
  avant=$(git show origin/main:index.html | grep -o -m1 '<meta name="app-version" content="[^"]*"' | head -1 | sed 's/.*content="//; s/"$//')
  if [ "$avant" != "$version" ]; then echo "✓ Version augmentée ($avant → $version)"; else rate "index.html a changé sans augmenter app-version ($version)"; fi
fi

etape "Fonctions pures et copies app / connecteur"
node --no-warnings --test tests/*.test.js > "$TMP/tests.txt" 2>&1
if [ $? -eq 0 ]; then grep -E '^# (pass|fail)' "$TMP/tests.txt"; echo "✓ Tests unitaires"; else cat "$TMP/tests.txt"; rate "Tests unitaires"; fi

etape "App dans le navigateur"
NODE_PATH="${NODE_PATH:-$(npm root -g)}" node tests/navigateur.js || rate "Tests de l'app dans le navigateur"

echo
if [ "$echecs" -gt 0 ]; then echo "✗ $echecs vérification(s) en échec : ne pas pousser."; exit 1; fi
echo "✓ Tout est bon : on peut pousser."
