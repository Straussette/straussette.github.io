// Supabase Edge Function : chercher-vin
// Reçoit { requete: "Jamet Côte-Rôtie 2015" } et renvoie une fiche de vin
// trouvée par Claude avec la recherche web.
// La clé API est lue dans le secret ANTHROPIC_API_KEY (jamais dans le code).

const ORIGINES_AUTORISEES = [
  "https://macave.pstrauss.org",
  "https://straussette.github.io", // ancienne adresse, gardée pendant la transition
];

const MODELE = "claude-sonnet-5-5";
const RECHERCHES_MAX = 4; // limite le nombre de recherches web (et donc le coût)
// Recherche web avec filtrage des pages avant lecture (réponses plus justes, moins de texte lu)
const OUTIL_RECHERCHE = "web_search_20260209";

const COULEURS = ["Rouge", "Blanc", "Rosé", "Effervescent", "Liquoreux"];

const CONSIGNE = `Tu es un sommelier expert. L'utilisateur décrit une bouteille de vin de sa cave.
Fais quelques recherches web ciblées (site du domaine, guides, critiques, cavistes) pour identifier précisément ce vin, puis réponds UNIQUEMENT avec un objet JSON valide, sans texte autour, de cette forme :
{
  "trouve": true,
  "domaine": "nom du domaine ou château",
  "cuvee": "nom de la cuvée, ou chaîne vide",
  "appellation": "appellation officielle",
  "classement": "Grand cru | Premier cru | Grand cru classé | Premier grand cru classé | Cru classé | Cru bourgeois | chaîne vide si aucun",
  "region": "région viticole (ex. Rhône Nord, Bourgogne, Bordeaux)",
  "pays": "pays",
  "couleur": "une valeur parmi ${COULEURS.join(", ")}",
  "millesime": 2015,
  "cepages": "cépages et proportions si connues",
  "boireDe": 2023,
  "boireA": 2040,
  "apogee": "courte phrase sur l'apogée, ex. 'apogée vers 2028-2035'",
  "description": "2 à 3 phrases : style, arômes, structure",
  "domaineInfo": "4 à 6 phrases sur le domaine (pas sur ce vin) : histoire et famille, qui le dirige aujourd'hui, taille du vignoble et parcelles notables, viticulture (bio, biodynamie…) et vinification, style maison, cuvées phares et réputation",
  "domaineSite": "URL du site officiel du domaine, ou chaîne vide",
  "accords": ["3 à 5 accords mets-vins précis"],
  "service": "température de service et carafage éventuel",
  "prixMin": 60,
  "prixMax": 90,
  "confiance": "haute | moyenne | faible",
  "sources": ["URLs principales utilisées"]
}
Règles :
- millesime, boireDe, boireA, prixMin, prixMax sont des nombres (ou null si inconnus). Les prix sont en euros, prix actuel du marché par bouteille 75 cl.
- La fenêtre de dégustation (boireDe → boireA) s'appuie de préférence sur des critiques ou le domaine ; sinon estime-la d'après l'appellation, le style et la qualité du millésime, et mets confiance à "moyenne" ou "faible".
- Si le millésime n'est pas précisé, raisonne sur le millésime le plus courant et mets millesime à null.
- Pour domaineInfo, appuie-toi de préférence sur le site du domaine ou une fiche producteur (guides, importateurs, cavistes) ; n'invente rien : si tu sais peu de choses, dis-le en une phrase.
- Si tu ne trouves pas le vin, renvoie {"trouve": false, "message": "explication courte"}.
- Réponds en français.`;

// Mode « domaine » : présentation d'un domaine (pour les vins déjà en cave sans cette information)
const CONSIGNE_DOMAINE = `Tu es un sommelier expert. Présente le domaine viticole indiqué, à partir de quelques recherches web ciblées (site officiel, guides, importateurs, cavistes).
Réponds UNIQUEMENT avec un objet JSON valide, sans texte autour :
{
  "trouve": true,
  "presentation": "4 à 6 phrases : histoire et famille, qui le dirige aujourd'hui, taille du vignoble et parcelles notables, viticulture (bio, biodynamie…) et vinification, style maison, cuvées phares et réputation",
  "site": "URL du site officiel, ou chaîne vide",
  "sources": ["URLs principales utilisées"]
}
Règles : n'invente rien ; si le domaine est introuvable, renvoie {"trouve": false, "message": "explication courte"}. Réponds en français.`;

// Mode « détecter » : repérer toutes les bouteilles d'une photo (sans recherche web)
const CONSIGNE_DETECTION = `Tu es un sommelier expert. On te montre une photo contenant une ou plusieurs bouteilles de vin.
Repère chaque bouteille dont l'étiquette est au moins partiellement lisible, lis son étiquette, et regroupe les bouteilles identiques (même domaine, cuvée, appellation, millésime ET format).
Réponds UNIQUEMENT avec un objet JSON valide, sans texte autour :
{
  "vins": [
    {
      "domaine": "nom du domaine ou château",
      "cuvee": "nom de la cuvée, ou chaîne vide",
      "appellation": "appellation",
      "classement": "Grand cru | Premier cru | Cru classé… ou chaîne vide",
      "millesime": 2015,
      "couleur": "une valeur parmi ${COULEURS.join(", ")}",
      "format": "chaîne vide pour une bouteille 75 cl, sinon Demi-bouteille | Magnum | Double magnum | Jéroboam…",
      "nombre": 2,
      "certitude": "haute | moyenne | faible",
      "position": "où elle est sur la photo, ex. 'à gauche', '3e en partant de la gauche'"
    }
  ],
  "nonIdentifiees": 1
}
Règles :
- millesime est un nombre, ou null s'il n'est pas visible (ne l'invente pas).
- Complète l'appellation et la couleur d'après tes connaissances si l'étiquette ne les montre pas clairement.
- Format : compare la taille des bouteilles entre elles et avec les objets autour. Un magnum (1,5 l) est nettement plus haut (environ 1,3 fois) et plus large qu'une bouteille 75 cl voisine ; une demi-bouteille est nettement plus petite. Tiens compte aussi d'une mention « Magnum » ou « 150 cl » sur l'étiquette ou la capsule. Deux bouteilles du même vin dans deux formats différents font deux entrées distinctes. Dans le doute, laisse format vide (75 cl).
- nonIdentifiees = nombre de bouteilles visibles dont tu n'as pas pu lire l'étiquette.
- S'il n'y a aucune bouteille de vin, renvoie {"vins": [], "nonIdentifiees": 0}.`;

// Mode « propale » : extraire les vins et les prix d'une proposition de caviste (photo, PDF ou tableau)
const CONSIGNE_PROPALE = `Tu es un sommelier expert et un assistant de saisie rigoureux. On te donne une proposition commerciale de vins (offre de caviste, de domaine ou de négociant : photo, PDF ou tableau).
Extrais chaque vin proposé avec son prix. Réponds UNIQUEMENT avec un objet JSON valide, sans texte autour :
{
  "fournisseur": "nom du caviste / domaine / négociant si visible, sinon chaîne vide",
  "vins": [
    {
      "domaine": "nom du domaine ou château",
      "cuvee": "nom de la cuvée, ou chaîne vide",
      "appellation": "appellation",
      "classement": "Grand cru | Premier cru | Cru classé… ou chaîne vide",
      "millesime": 2022,
      "couleur": "une valeur parmi ${COULEURS.join(", ")}",
      "format": "75cl | magnum | demi | autre (préciser)",
      "prix": 45.5,
      "prixHT": false,
      "quantiteMax": 12,
      "caisse": 6,
      "remarque": "allocation, conditions particulières, etc. ou chaîne vide"
    }
  ],
  "remarques": "conditions générales utiles (franco, délais, TVA…) ou chaîne vide"
}
Règles :
- prix = prix unitaire PAR BOUTEILLE en euros, TTC si les deux sont indiqués. Si seul un prix par carton est donné, divise par le nombre de bouteilles du carton. Si seul le HT est donné, mets ce prix et prixHT: true.
- millesime, prix, quantiteMax sont des nombres ou null. N'invente rien : si une information n'est pas visible, mets null ou chaîne vide.
- caisse = nombre de bouteilles par carton / caisse si c'est indiqué (souvent 6 ou 12), sinon null.
- Une ligne par vin et par format (un magnum est une ligne distincte).
- Complète la couleur et l'appellation d'après tes connaissances si c'est évident.
- Ignore les lignes qui ne sont pas des vins (frais de port, totaux…).`;

// Mode « inventaire » : relire une liste de vins existante (tableur, PDF, capture d'écran d'une autre app, liste écrite)
const CONSIGNE_INVENTAIRE = `Tu es un sommelier expert et un assistant de saisie rigoureux. On te donne l'inventaire d'une cave à vin tenu ailleurs : tableau Excel/CSV converti en texte, PDF, capture d'écran d'une application (Vivino, CellarTracker, notes…) ou photo d'une liste écrite à la main.
Extrais chaque vin avec le nombre de bouteilles. Réponds UNIQUEMENT avec un objet JSON valide, sans texte autour :
{
  "vins": [
    {
      "domaine": "nom du domaine ou château",
      "cuvee": "nom de la cuvée, ou chaîne vide",
      "appellation": "appellation",
      "classement": "Grand cru | Premier cru | Cru classé… ou chaîne vide",
      "millesime": 2018,
      "couleur": "une valeur parmi ${COULEURS.join(", ")}",
      "format": "chaîne vide pour 75 cl, sinon Magnum | Demi-bouteille | Jéroboam…",
      "nombre": 6,
      "prix": 35,
      "emplacement": "casier, étagère… ou chaîne vide",
      "boireDe": 2024,
      "boireA": 2032,
      "notes": "autre info utile de la ligne (commentaire, note…) ou chaîne vide",
      "certitude": "haute | moyenne | faible"
    }
  ],
  "remarques": "ce qui n'a pas pu être lu ou interprété, ou chaîne vide"
}
Règles :
- Une entrée par vin, millésime et format. Si le même vin apparaît sur plusieurs lignes, additionne les quantités.
- nombre = bouteilles en stock (1 si la quantité n'est pas indiquée). Ignore les vins à 0 bouteille, marqués bus ou sortis.
- prix = prix d'achat unitaire en euros s'il est indiqué, sinon null. boireDe/boireA = fenêtre de dégustation si elle est indiquée, sinon null. N'invente rien : millesime, prix, boireDe et boireA sont des nombres ou null.
- Complète l'appellation et la couleur d'après tes connaissances quand c'est évident ; corrige les fautes d'orthographe manifestes des noms de domaines.
- Ignore les lignes qui ne sont pas des vins (titres, totaux, spiritueux si clairement indiqués).
- certitude = "faible" si l'écriture ou la ligne est difficile à lire.`;

// Mode « garde » : recherche ciblée sur la fenêtre de dégustation d'un vin précis
const CONSIGNE_GARDE = `Tu es un sommelier spécialiste du vieillissement des vins. Détermine la fenêtre de dégustation la plus précise possible pour CE vin, CE millésime et CE format.
Méthode — cherche en priorité :
1. les fenêtres publiées par les critiques (Vinous, Wine Advocate, Jancis Robinson, Decanter, Wine Spectator, Burghound, Bettane+Desseauve, La Revue du vin de France, Guide Hachette) ;
2. les indications du domaine (fiche technique, potentiel de garde annoncé) ;
3. les retours de dégustation récents (CellarTracker, forums, cavistes) : dans quel état le vin est-il aujourd'hui ?
4. le profil du millésime dans cette région (tableaux de millésimes : précoce, de garde, hétérogène).
Croise ces sources et tranche : on veut des dates resserrées et utiles, pas une plage prudente.
Réponds UNIQUEMENT avec un objet JSON valide, sans texte autour :
{
  "ouverture": 2026,
  "apogeeDe": 2029,
  "apogeeA": 2036,
  "avant": 2042,
  "explication": "2 à 4 phrases : pourquoi ces dates (style du domaine, millésime, retours de dégustation)",
  "millesime": "appréciation courte du millésime dans cette région",
  "sources": [{ "nom": "Vinous (A. Galloni)", "fenetre": "2028-2040", "url": "https://..." }],
  "confiance": "haute | moyenne | faible",
  "conseil": "conseil pratique : carafage, température, quand rouvrir une bouteille…"
}
Règles :
- ouverture = année à partir de laquelle on peut l'ouvrir avec plaisir ; apogeeDe → apogeeA = sommet ; avant = à boire avant (début du déclin). Années en nombres, dans l'ordre.
- Un magnum évolue plus lentement (décale vers plus tard) ; une demi-bouteille plus vite.
- Les dégustations de l'utilisateur priment : « encore fermé » → décale l'apogée ; « à point » → l'apogée a commencé ; « fatigué » → avance la fin.
- Ne cite que des sources réellement consultées dans tes recherches, avec la fenêtre qu'elles donnent si elles en donnent une. Si aucune source ne donne de fenêtre, dis-le et mets confiance « faible » ou « moyenne ».
- Réponds en français.`;

// Mode « accord » : choisir dans la cave les meilleures bouteilles pour un repas
const CONSIGNE_ACCORD = `Tu es le sommelier personnel de l'utilisateur. Il te décrit ce qu'il va manger ; tu choisis dans SA cave (liste fournie, chaque vin a un identifiant) les meilleures bouteilles à ouvrir.
Critères, dans cet ordre :
1. l'accord mets-vin (structure, acidité, tanins, intensité aromatique, sauce, cuisson, accompagnements) ;
2. la maturité : privilégie les vins à l'apogée ou à boire bientôt ; écarte ou signale un vin trop jeune (sauf s'il est très adapté, avec conseil de carafage) ou en déclin ;
3. l'occasion : « quotidien » → évite d'ouvrir les bouteilles les plus précieuses ; « belle occasion » → n'hésite pas à proposer les plus belles.
Réponds UNIQUEMENT avec un objet JSON valide, sans texte autour :
{
  "plat": "reformulation courte du repas",
  "ideal": "le profil de vin idéal pour ce plat, en une phrase",
  "choix": [
    { "id": "identifiant exact du vin dans la liste", "accord": "pourquoi il va avec ce plat (1-2 phrases)", "maturite": "où il en est (1 phrase)", "service": "température, carafage, moment" }
  ],
  "remarque": "si rien dans la cave ne convient vraiment, dis-le et suggère quoi acheter ; sinon chaîne vide"
}
Règles : 3 à 5 choix maximum, du meilleur au moins bon ; uniquement des identifiants présents dans la liste ; ne propose pas un vin dont la quantité est 0. Réponds en français.`;

function reponse(corps: unknown, statut: number, cors: Record<string, string>) {
  return new Response(JSON.stringify(corps), {
    status: statut,
    headers: { ...cors, "Content-Type": "application/json; charset=utf-8" },
  });
}

function extraireJSON(texte: string) {
  const debut = texte.indexOf("{");
  const fin = texte.lastIndexOf("}");
  if (debut === -1 || fin <= debut) throw new Error("Pas de JSON dans la réponse");
  return JSON.parse(texte.slice(debut, fin + 1));
}

function cleSupabase() {
  let cle = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  try {
    cle = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}").default ?? cle;
  } catch { /* on garde la clé anon */ }
  return cle;
}

function jetonDe(req: Request) {
  const jeton = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return jeton.split(".").length === 3 ? jeton : "";
}

/* ---------- Coût des appels et plafond par compte ---------- */
// Tarifs Claude Sonnet 5.5 (USD) : 2 $ / M jetons en entrée, 10 $ / M en sortie, 10 $ / 1000 recherches web
const PRIX = { entree: 2 / 1e6, sortie: 10 / 1e6, recherche: 10 / 1000 };
type Compteur = { cout: number };

async function appelerClaude(cle: string, corps: unknown, compteur: Compteur) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": cle, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify(corps),
  });
  const data = await r.json();
  const u = data?.usage ?? {};
  compteur.cout += (u.input_tokens ?? 0) * PRIX.entree
    + (u.cache_creation_input_tokens ?? 0) * PRIX.entree * 1.25
    + (u.cache_read_input_tokens ?? 0) * PRIX.entree * 0.1
    + (u.output_tokens ?? 0) * PRIX.sortie
    + (u.server_tool_use?.web_search_requests ?? 0) * PRIX.recherche;
  // Claude peut refuser de répondre (réponse 200, stop_reason « refusal ») : on le traite comme une erreur lisible
  if (r.ok && data?.stop_reason === "refusal") {
    console.error("Refus de Claude", data?.stop_details?.category ?? "");
    return { ok: false, data: { error: { message: "Claude a refusé cette recherche. Essayez avec votre propre Claude (Mon compte → Brancher mon Claude)." } } };
  }
  // Réponse coupée par la limite de longueur (la réflexion de Claude compte dans max_tokens) : noté pour le suivi
  if (r.ok && data?.stop_reason === "max_tokens") console.error("Réponse coupée (max_tokens)", (corps as { max_tokens?: number })?.max_tokens);
  return { ok: r.ok, data };
}

// Dépense du mois en cours pour l'utilisateur (fonction SQL depense_mois, sous RLS)
async function depenseMois(req: Request): Promise<number> {
  const url = Deno.env.get("SUPABASE_URL");
  try {
    const r = await fetch(`${url}/rest/v1/rpc/depense_mois`, {
      method: "POST",
      headers: { apikey: cleSupabase(), Authorization: `Bearer ${jetonDe(req)}`, "Content-Type": "application/json" },
      body: "{}",
    });
    return r.ok ? Number(await r.json()) || 0 : 0;
  } catch {
    return 0;
  }
}

// Note la recherche et son coût dans le journal ; une erreur ici ne bloque rien
async function noterRecherche(req: Request, mode: string, cout: number) {
  const jeton = jetonDe(req);
  const url = Deno.env.get("SUPABASE_URL");
  if (!jeton || !url) return;
  try {
    await fetch(`${url}/rest/v1/recherches`, {
      method: "POST",
      headers: { apikey: cleSupabase(), Authorization: `Bearer ${jeton}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ mode, cout_usd: Math.round(cout * 1e5) / 1e5 }),
    });
  } catch { /* sans importance */ }
}

// Vérifie que la requête vient d'un utilisateur connecté inscrit dans la table « membres »
// et renvoie son plafond mensuel (null = illimité), ou null s'il n'est pas membre
async function lireMembre(req: Request): Promise<{ plafond: number | null } | null> {
  const jeton = jetonDe(req);
  if (!jeton) return null;
  const url = Deno.env.get("SUPABASE_URL");
  const cle = cleSupabase();
  if (!url || !cle) return null;
  try {
    // La table membres n'est lisible que par l'utilisateur concerné (RLS) :
    // si la ligne revient, le jeton est valide ET l'utilisateur est membre.
    const r = await fetch(`${url}/rest/v1/membres?select=plafond_usd&limit=1`, {
      headers: { apikey: cle, Authorization: `Bearer ${jeton}` },
    });
    if (!r.ok) return null;
    const lignes = await r.json();
    if (!Array.isArray(lignes) || !lignes.length) return null;
    const p = lignes[0].plafond_usd;
    return { plafond: p === null || p === undefined ? null : Number(p) };
  } catch {
    return null;
  }
}

async function extrairePropale(
  cle: string,
  piece: { type: "image" | "document" | "texte"; media_type?: string; data: string },
  cors: Record<string, string>,
  compteur: Compteur,
) {
  const contenu: unknown[] = [];
  if (piece.type === "texte") {
    contenu.push({ type: "text", text: "Voici la proposition (tableau converti en texte) :\n\n" + piece.data });
  } else {
    contenu.push({ type: piece.type, source: { type: "base64", media_type: piece.media_type, data: piece.data } });
    contenu.push({ type: "text", text: "Voici la proposition. Extrais les vins et leurs prix." });
  }
  try {
    const { ok, data } = await appelerClaude(cle, { model: MODELE, max_tokens: 8000, system: CONSIGNE_PROPALE, messages: [{ role: "user", content: contenu }] }, compteur);
    if (!ok) {
      console.error("Erreur API Anthropic", data);
      return reponse({ erreur: data?.error?.message ?? "Erreur du service d'IA" }, 502, cors);
    }
    const texte = (data.content ?? [])
      .filter((b: { type: string }) => b.type === "text")
      .map((b: { text: string }) => b.text)
      .join("\n");
    const res = extraireJSON(texte);
    const vins = (Array.isArray(res.vins) ? res.vins : []).map((v: Record<string, unknown>) => ({
      ...v,
      couleur: COULEURS.includes(String(v.couleur)) ? v.couleur : "",
      prix: Number(v.prix) > 0 ? Math.round(Number(v.prix) * 100) / 100 : null,
    }));
    return reponse({ fournisseur: res.fournisseur ?? "", vins, remarques: res.remarques ?? "" }, 200, cors);
  } catch (e) {
    console.error(e);
    return reponse({ erreur: "Impossible de lire la proposition, réessayez." }, 500, cors);
  }
}

async function lireInventaire(
  cle: string,
  piece: { type: "image" | "document" | "texte"; media_type?: string; data: string },
  cors: Record<string, string>,
  compteur: Compteur,
) {
  const contenu: unknown[] = [];
  if (piece.type === "texte") {
    contenu.push({ type: "text", text: "Voici l'inventaire (tableau converti en texte) :\n\n" + piece.data });
  } else {
    contenu.push({ type: piece.type, source: { type: "base64", media_type: piece.media_type, data: piece.data } });
    contenu.push({ type: "text", text: "Voici l'inventaire. Extrais tous les vins et leurs quantités." });
  }
  try {
    const { ok, data } = await appelerClaude(cle, { model: MODELE, max_tokens: 16000, system: CONSIGNE_INVENTAIRE, messages: [{ role: "user", content: contenu }] }, compteur);
    if (!ok) {
      console.error("Erreur API Anthropic", data);
      return reponse({ erreur: data?.error?.message ?? "Erreur du service d'IA" }, 502, cors);
    }
    const texte = (data.content ?? [])
      .filter((b: { type: string }) => b.type === "text")
      .map((b: { text: string }) => b.text)
      .join("\n");
    const res = extraireJSON(texte);
    const num = (x: unknown) => Number(x) > 0 ? Number(x) : null;
    const vins = (Array.isArray(res.vins) ? res.vins : []).map((v: Record<string, unknown>) => ({
      ...v,
      couleur: COULEURS.includes(String(v.couleur)) ? v.couleur : "",
      nombre: Math.max(1, Math.min(999, Math.round(Number(v.nombre)) || 1)),
      millesime: num(v.millesime), prix: num(v.prix), boireDe: num(v.boireDe), boireA: num(v.boireA),
    }));
    const tronque = data.stop_reason === "max_tokens";
    return reponse({ vins, remarques: res.remarques ?? "", tronque }, 200, cors);
  } catch (e) {
    console.error(e);
    return reponse({ erreur: "Impossible de lire cette liste (trop longue ?). Essayez en plusieurs morceaux." }, 500, cors);
  }
}

async function presenterDomaine(
  cle: string,
  vin: Record<string, unknown>,
  cors: Record<string, string>,
  compteur: Compteur,
) {
  const champ = (k: string) => String(vin[k] ?? "").slice(0, 120).trim();
  const messages: unknown[] = [{
    role: "user",
    content: `Domaine : ${champ("domaine")}\nAppellation d'un de ses vins : ${champ("appellation") || "—"}\nRégion : ${champ("region") || "—"}`,
  }];
  try {
    for (let tour = 0; tour < 3; tour++) {
      const { ok, data } = await appelerClaude(cle, {
          model: MODELE, max_tokens: 4000, system: CONSIGNE_DOMAINE, messages,
          tools: [{ type: OUTIL_RECHERCHE, name: "web_search", max_uses: 3,
            user_location: { type: "approximate", country: "FR", timezone: "Europe/Paris" } }],
        }, compteur);
      if (!ok) {
        console.error("Erreur API Anthropic", data);
        return reponse({ erreur: data?.error?.message ?? "Erreur du service d'IA" }, 502, cors);
      }
      if (data.stop_reason === "pause_turn") {
        messages.push({ role: "assistant", content: data.content });
        continue;
      }
      const texte = (data.content ?? [])
        .filter((b: { type: string }) => b.type === "text")
        .map((b: { text: string }) => b.text)
        .join("\n");
      const d = extraireJSON(texte);
      d.sources = (Array.isArray(d.sources) ? d.sources : []).slice(0, 5);
      return reponse(d, 200, cors);
    }
    return reponse({ erreur: "La recherche a pris trop de temps, réessayez." }, 504, cors);
  } catch (e) {
    console.error(e);
    return reponse({ erreur: "Impossible de lire la réponse, réessayez." }, 500, cors);
  }
}

async function affinerGarde(
  cle: string,
  vin: Record<string, unknown>,
  degustations: unknown[],
  cors: Record<string, string>,
  compteur: Compteur,
) {
  const champ = (k: string) => String(vin[k] ?? "").slice(0, 120).trim();
  const description = [
    `Domaine : ${champ("domaine")}`, `Cuvée : ${champ("cuvee") || "—"}`, `Appellation : ${champ("appellation")}`,
    `Classement : ${champ("classement") || "—"}`, `Millésime : ${champ("millesime") || "non millésimé"}`,
    `Couleur : ${champ("couleur")}`, `Format : ${champ("format") || "75 cl"}`,
  ].join("\n");
  const notes = (Array.isArray(degustations) ? degustations : []).slice(-10)
    .map((d) => {
      const x = d as Record<string, unknown>;
      return `- ${String(x.date ?? "").slice(0, 10)} : ${String(x.etat ?? "")}${x.note ? " — " + String(x.note).slice(0, 200) : ""}`;
    }).join("\n");
  const annee = new Date().getFullYear();
  const messages: unknown[] = [{
    role: "user",
    content: `Nous sommes en ${annee}. Vin à étudier :\n${description}` + (notes ? `\n\nDégustations de l'utilisateur :\n${notes}` : ""),
  }];
  try {
    for (let tour = 0; tour < 4; tour++) {
      const { ok, data } = await appelerClaude(cle, {
          model: MODELE, max_tokens: 6000, system: CONSIGNE_GARDE, messages,
          tools: [{ type: OUTIL_RECHERCHE, name: "web_search", max_uses: 6,
            user_location: { type: "approximate", country: "FR", timezone: "Europe/Paris" } }],
        }, compteur);
      if (!ok) {
        console.error("Erreur API Anthropic", data);
        return reponse({ erreur: data?.error?.message ?? "Erreur du service d'IA" }, 502, cors);
      }
      if (data.stop_reason === "pause_turn") {
        messages.push({ role: "assistant", content: data.content });
        continue;
      }
      const texte = (data.content ?? [])
        .filter((b: { type: string }) => b.type === "text")
        .map((b: { text: string }) => b.text)
        .join("\n");
      const g = extraireJSON(texte);
      // Années cohérentes et dans l'ordre
      const ans = ["ouverture", "apogeeDe", "apogeeA", "avant"].map((k) => Number(g[k]) || null);
      if (ans.some((x) => !x || x < 1900 || x > 2150)) return reponse({ erreur: "Fenêtre introuvable pour ce vin" }, 422, cors);
      const tries = [...ans as number[]].sort((a, b) => a - b);
      [g.ouverture, g.apogeeDe, g.apogeeA, g.avant] = tries;
      g.sources = (Array.isArray(g.sources) ? g.sources : []).slice(0, 8);
      return reponse(g, 200, cors);
    }
    return reponse({ erreur: "La recherche a pris trop de temps, réessayez." }, 504, cors);
  } catch (e) {
    console.error(e);
    return reponse({ erreur: "Impossible de lire la réponse, réessayez." }, 500, cors);
  }
}

async function conseillerAccord(
  cle: string,
  repas: string,
  occasion: string,
  cave: unknown[],
  cors: Record<string, string>,
  compteur: Compteur,
) {
  const lignes = cave.slice(0, 500).map((x) => {
    const v = x as Record<string, unknown>;
    return JSON.stringify(v).slice(0, 600);
  }).join("\n");
  const annee = new Date().getFullYear();
  try {
    const { ok, data } = await appelerClaude(cle, {
        model: MODELE, max_tokens: 5000, system: CONSIGNE_ACCORD,
        messages: [{ role: "user", content: `Nous sommes en ${annee}.\nRepas : ${repas}\nOccasion : ${occasion}\n\nMa cave (un vin par ligne) :\n${lignes}` }],
      }, compteur);
    if (!ok) {
      console.error("Erreur API Anthropic", data);
      return reponse({ erreur: data?.error?.message ?? "Erreur du service d'IA" }, 502, cors);
    }
    const texte = (data.content ?? [])
      .filter((b: { type: string }) => b.type === "text")
      .map((b: { text: string }) => b.text)
      .join("\n");
    const res = extraireJSON(texte);
    const ids = new Set(cave.map((x) => String((x as Record<string, unknown>).id)));
    res.choix = (Array.isArray(res.choix) ? res.choix : []).filter((c: Record<string, unknown>) => ids.has(String(c.id))).slice(0, 5);
    return reponse(res, 200, cors);
  } catch (e) {
    console.error(e);
    return reponse({ erreur: "Impossible de proposer un accord, réessayez." }, 500, cors);
  }
}

async function detecter(
  cle: string,
  image: { media_type: string; data: string },
  cors: Record<string, string>,
  compteur: Compteur,
) {
  try {
    const { ok, data } = await appelerClaude(cle, {
        model: MODELE,
        max_tokens: 5000,
        system: CONSIGNE_DETECTION,
        messages: [{
          role: "user",
          content: [
            { type: "image", source: { type: "base64", ...image } },
            { type: "text", text: "Liste les vins visibles sur cette photo." },
          ],
        }],
      }, compteur);
    if (!ok) {
      console.error("Erreur API Anthropic", data);
      return reponse({ erreur: data?.error?.message ?? "Erreur du service d'IA" }, 502, cors);
    }
    const texte = (data.content ?? [])
      .filter((b: { type: string }) => b.type === "text")
      .map((b: { text: string }) => b.text)
      .join("\n");
    const res = extraireJSON(texte);
    const vins = (Array.isArray(res.vins) ? res.vins : []).map((v: Record<string, unknown>) => ({
      ...v,
      couleur: COULEURS.includes(String(v.couleur)) ? v.couleur : "",
      nombre: Math.max(1, Math.min(48, Number(v.nombre) || 1)),
    }));
    return reponse({ vins, nonIdentifiees: Number(res.nonIdentifiees) || 0 }, 200, cors);
  } catch (e) {
    console.error(e);
    return reponse({ erreur: "Impossible de lire la photo, réessayez." }, 500, cors);
  }
}

Deno.serve(async (req) => {
  const origine = req.headers.get("origin") ?? "";
  const cors = {
    "Access-Control-Allow-Origin": ORIGINES_AUTORISEES.includes(origine) ? origine : ORIGINES_AUTORISEES[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-code-acces",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };

  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reponse({ erreur: "Méthode non autorisée" }, 405, cors);
  if (!ORIGINES_AUTORISEES.includes(origine)) return reponse({ erreur: "Origine non autorisée" }, 403, cors);

  // Accès : soit un membre connecté (compte autorisé), soit le code d'accès
  const codeAttendu = Deno.env.get("CODE_ACCES");
  const codeOk = !!codeAttendu && (req.headers.get("x-code-acces") ?? "") === codeAttendu;
  const membre = codeOk ? null : await lireMembre(req);
  if (!codeOk && !membre) {
    return reponse({ erreur: "Accès refusé : connectez-vous avec un compte autorisé", code: "CODE_INVALIDE" }, 401, cors);
  }

  const cle = Deno.env.get("ANTHROPIC_API_KEY");
  if (!cle) return reponse({ erreur: "Secret ANTHROPIC_API_KEY manquant dans Supabase" }, 500, cors);

  let requete = "";
  let mode = "rechercher";
  let image: { media_type: string; data: string } | null = null;
  let pdf = "";
  let texteTableau = "";
  let vinGarde: Record<string, unknown> | null = null;
  let repas = "";
  let occasion = "quotidien";
  let cave: unknown[] = [];
  let degustations: unknown[] = [];
  try {
    const corps = await req.json();
    requete = String(corps.requete ?? "").trim();
    if (corps.mode === "detecter") mode = "detecter";
    if (corps.mode === "propale") mode = "propale";
    if (corps.mode === "inventaire") mode = "inventaire";
    if (corps.mode === "domaine") {
      mode = "domaine";
      vinGarde = (corps.vin && typeof corps.vin === "object") ? corps.vin : null;
    }
    if (corps.mode === "accord") {
      mode = "accord";
      repas = String(corps.repas ?? "").trim().slice(0, 500);
      occasion = corps.occasion === "belle" ? "belle occasion" : "quotidien";
      cave = Array.isArray(corps.cave) ? corps.cave : [];
    }
    if (corps.mode === "garde") {
      mode = "garde";
      vinGarde = (corps.vin && typeof corps.vin === "object") ? corps.vin : null;
      degustations = Array.isArray(corps.degustations) ? corps.degustations : [];
    }
    if (corps.document) {
      const m = /^data:application\/pdf;base64,([A-Za-z0-9+/=]+)$/.exec(String(corps.document));
      if (!m) return reponse({ erreur: "Seuls les PDF sont acceptés" }, 400, cors);
      if (m[1].length > 8_000_000) return reponse({ erreur: "PDF trop lourd (6 Mo maximum)" }, 413, cors);
      pdf = m[1];
    }
    if (corps.texte) texteTableau = String(corps.texte).slice(0, 60_000);
    if (corps.image) {
      // Photo de l'étiquette envoyée en "data URL" (data:image/jpeg;base64,....)
      const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(corps.image));
      if (!m) return reponse({ erreur: "Format de photo non reconnu" }, 400, cors);
      if (m[2].length > 4_000_000) return reponse({ erreur: "Photo trop lourde" }, 413, cors);
      image = { media_type: m[1], data: m[2] };
    }
  } catch {
    return reponse({ erreur: "Requête invalide" }, 400, cors);
  }
  // Plafond de dépense mensuel du compte
  if (membre && membre.plafond !== null) {
    // Plafond à 0 : la recherche dans l'app est coupée, on oriente vers son propre Claude (gratuit).
    // Le mot « plafond » sert à l'app pour arrêter une lecture en plusieurs parties.
    if (membre.plafond <= 0) {
      return reponse({
        erreur: "plafond à 0 $ : cette fonction passe désormais par votre Claude, gratuitement (Mon compte → 🤖 Brancher mon Claude).",
        code: "PLAFOND",
      }, 402, cors);
    }
    const depense = await depenseMois(req);
    if (depense >= membre.plafond) {
      const f = (x: number) => x.toFixed(2).replace(".", ",");
      return reponse({
        erreur: `plafond mensuel atteint (${f(depense)} $ utilisés sur ${f(membre.plafond)} $). Il se remet à zéro le 1er du mois.`,
        code: "PLAFOND",
      }, 402, cors);
    }
  }

  const compteur: Compteur = { cout: 0 };
  const traiter = async (): Promise<Response> => {
  if (mode === "accord") {
    if (repas.length < 2) return reponse({ erreur: "Dites ce que vous allez manger" }, 400, cors);
    if (!cave.length) return reponse({ erreur: "Votre cave est vide" }, 400, cors);
    return await conseillerAccord(cle, repas, occasion, cave, cors, compteur);
  }

  if (mode === "domaine") {
    if (!vinGarde || !vinGarde.domaine) return reponse({ erreur: "Domaine à préciser" }, 400, cors);
    return await presenterDomaine(cle, vinGarde, cors, compteur);
  }

  if (mode === "garde") {
    if (!vinGarde || !(vinGarde.domaine || vinGarde.appellation)) return reponse({ erreur: "Vin à préciser" }, 400, cors);
    return await affinerGarde(cle, vinGarde, degustations, cors, compteur);
  }

  if (mode === "propale") {
    if (pdf) return await extrairePropale(cle, { type: "document", media_type: "application/pdf", data: pdf }, cors, compteur);
    if (image) return await extrairePropale(cle, { type: "image", ...image }, cors, compteur);
    if (texteTableau.trim()) return await extrairePropale(cle, { type: "texte", data: texteTableau }, cors, compteur);
    return reponse({ erreur: "Ajoutez une photo, un PDF ou un tableau" }, 400, cors);
  }

  if (mode === "inventaire") {
    if (pdf) return await lireInventaire(cle, { type: "document", media_type: "application/pdf", data: pdf }, cors, compteur);
    if (image) return await lireInventaire(cle, { type: "image", ...image }, cors, compteur);
    if (texteTableau.trim()) return await lireInventaire(cle, { type: "texte", data: texteTableau }, cors, compteur);
    return reponse({ erreur: "Ajoutez un tableau, un PDF ou une image de votre liste" }, 400, cors);
  }

  if (mode === "detecter") {
    if (!image) return reponse({ erreur: "Photo manquante" }, 400, cors);
    return await detecter(cle, image, cors, compteur);
  }

  if (!image && requete.length < 3) return reponse({ erreur: "Décrivez le vin (domaine, appellation, millésime…) ou prenez l'étiquette en photo" }, 400, cors);
  if (requete.length > 300) requete = requete.slice(0, 300);

  const contenu: unknown[] = [];
  if (image) {
    contenu.push({ type: "image", source: { type: "base64", ...image } });
    contenu.push({
      type: "text",
      text: "Voici la photo de l'étiquette. Lis d'abord tout ce qui y figure (domaine, cuvée, appellation, millésime, mentions), puis identifie ce vin précisément avec tes recherches."
        + (requete ? `\nPrécisions de l'utilisateur : ${requete}` : "")
        + "\nSi l'étiquette est illisible ou ne montre pas de vin, renvoie trouve: false avec une explication.",
    });
  } else {
    contenu.push({ type: "text", text: `Bouteille à identifier : ${requete}` });
  }
  const messages: unknown[] = [{ role: "user", content: contenu }];

  try {
    // La recherche web peut demander plusieurs tours (stop_reason "pause_turn")
    for (let tour = 0; tour < 3; tour++) {
      const { ok, data } = await appelerClaude(cle, {
          model: MODELE,
          max_tokens: 6000,
          system: CONSIGNE,
          messages,
          tools: [{
            type: OUTIL_RECHERCHE,
            name: "web_search",
            max_uses: RECHERCHES_MAX,
            user_location: { type: "approximate", country: "FR", timezone: "Europe/Paris" },
          }],
        }, compteur);
      if (!ok) {
        console.error("Erreur API Anthropic", data);
        const msg = data?.error?.message ?? "Erreur du service d'IA";
        return reponse({ erreur: msg }, 502, cors);
      }

      if (data.stop_reason === "pause_turn") {
        messages.push({ role: "assistant", content: data.content });
        continue;
      }

      const texte = (data.content ?? [])
        .filter((b: { type: string }) => b.type === "text")
        .map((b: { text: string }) => b.text)
        .join("\n");

      const fiche = extraireJSON(texte);
      if (fiche.couleur && !COULEURS.includes(fiche.couleur)) fiche.couleur = "";
      return reponse(fiche, 200, cors);
    }
    return reponse({ erreur: "La recherche a pris trop de temps, réessayez." }, 504, cors);
  } catch (e) {
    console.error(e);
    return reponse({ erreur: "Impossible de lire la réponse, réessayez." }, 500, cors);
  }
  };

  const resultat = await traiter();
  await noterRecherche(req, mode === "rechercher" ? (image ? "photo" : "texte") : mode, compteur.cout);
  return resultat;
});
