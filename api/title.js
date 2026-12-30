// Titre localisé d'un film, à la demande, pour l'affichage Swipe.
// Champion veut le titre DANS la langue choisie dans les Paramètres
// (espagnol -> titre espagnol, thaï -> titre thaï), pas le titre
// original. Source principale : les labels Wikidata du film
// (titres officiels localisés). Dernier recours : traduction
// automatique du titre, jamais présentée comme titre officiel
// (source: "translation"). Aucun titre inventé : si rien de fiable
// n'est trouvé, on renvoie title: null et le client garde son repli.

const LANGS = ["fr","en","es","de","it","pt","zh","ar","id","ja","ru","ko","tr","fa","nl","pl","vi","th","hi","bn","ur","ms","tl","uk","el","cs","ro","hu","sv","da","no","fi","sw","he"];
// Types Wikidata acceptés comme « film » (instance of, P31).
const FILM_TYPES = new Set([
  "Q11424",    // film
  "Q24862",    // short film
  "Q29168811", // animated film
  "Q20650540", // anime film
  "Q17474409", // 3D film
  "Q226730",   // silent film
  "Q477795",   // documentary film (via subclass sometimes direct)
  "Q93204",    // documentary film
  "Q202866",   // animated short film
  "Q13619485", // live-action animated film
  "Q15739437", // television film
  "Q1259759",  // TV movie
  "Q18011172", // feature film
  "Q1054574",  // feature film (alt)
  "Q229390",   // film sequel
  "Q153643",   // compilation film
  "Q18501625", // erotic film
  "Q1002697",  // period film
  "Q842256",   // independent film
  "Q163872",   // biographical film
  "Q188473",   // action film
  "Q182425",   // horror film
  "Q15637255", // comedy film
  "Q859369",   // drama film
  "Q471839",   // science fiction film
  "Q245394",   // thriller film
  "Q130232",   // drama film (alt)
  "Q28389",    // western film
  "Q161726",   // musical film
  "Q21460998", // fantasy film
  "Q132352",   // war film
  "Q645928",   // crime film
  "Q105394914" // film (recent)
]);

function norm(s) {
  return String(s || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

async function fetchJson(url, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms || 6000);
  try {
    const r = await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": "ToNight/1.0 (https://tonight-two-pi.vercel.app) title lookup" }
    });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function searchWikidata(query, searchLang) {
  if (!query) return [];
  const url = "https://www.wikidata.org/w/api.php?action=wbsearchentities" +
    "&search=" + encodeURIComponent(query) +
    "&language=" + encodeURIComponent(searchLang) +
    "&uselang=" + encodeURIComponent(searchLang) +
    "&type=item&limit=10&format=json";
  const data = await fetchJson(url);
  return (data && data.search) || [];
}

async function getEntities(ids, lang) {
  if (!ids.length) return {};
  const langs = [...new Set([lang, "en", "fr"])].join("|");
  const url = "https://www.wikidata.org/w/api.php?action=wbgetentities" +
    "&ids=" + ids.join("|") +
    "&props=labels|aliases|claims|sitelinks" +
    "&languages=" + encodeURIComponent(langs) +
    "&format=json";
  const data = await fetchJson(url, 8000);
  return (data && data.entities) || {};
}

function claimYears(entity) {
  const claims = (entity.claims && entity.claims.P577) || [];
  const years = [];
  for (const c of claims) {
    const v = c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value;
    if (v && v.time) {
      const m = String(v.time).match(/([+-]\d{4})/);
      if (m) years.push(parseInt(m[1], 10));
    }
  }
  return years;
}

function isFilm(entity, description) {
  const claims = (entity.claims && entity.claims.P31) || [];
  for (const c of claims) {
    const v = c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value;
    if (v && FILM_TYPES.has(v.id)) return true;
  }
  return /\bfilm\b|\bmovie\b/i.test(description || "");
}

function labelIn(entity, lang) {
  if (entity.labels && entity.labels[lang]) return entity.labels[lang].value;
  if (entity.aliases && entity.aliases[lang] && entity.aliases[lang][0])
    return entity.aliases[lang][0].value;
  const site = lang + "wiki";
  if (entity.sitelinks && entity.sitelinks[site]) {
    // Titre de l'article Wikipédia dans cette langue, sans le
    // désambiguïsateur « (film) » / « (película) » etc.
    return entity.sitelinks[site].title.replace(/\s*\([^)]*\)\s*$/, "").trim();
  }
  return "";
}

async function wikidataTitle(titleFr, titleOriginal, year, lang) {
  const searches = [];
  if (titleOriginal) searches.push([titleOriginal, "en"]);
  if (titleFr && norm(titleFr) !== norm(titleOriginal)) searches.push([titleFr, "fr"]);
  const seen = new Map(); // id -> {description, rank}
  for (const [q, sl] of searches) {
    const results = await searchWikidata(q, sl);
    results.forEach((r, i) => {
      if (!seen.has(r.id)) seen.set(r.id, { description: r.description || "", rank: i });
    });
    if (seen.size >= 10) break;
  }
  if (!seen.size) return null;
  const entities = await getEntities([...seen.keys()].slice(0, 20), lang);
  let best = null;
  for (const [id, meta] of seen) {
    const e = entities[id];
    if (!e || e.missing !== undefined) continue;
    const years = claimYears(e);
    const yearOk = !year || years.includes(year);
    const yearNear = year && years.some(y => Math.abs(y - year) <= 1);
    const film = isFilm(e, meta.description);
    if (!film) continue;
    if (year && years.length && !yearNear) continue; // homonyme d'une autre année
    const label = labelIn(e, lang);
    const enLabel = labelIn(e, "en");
    const frLabel = labelIn(e, "fr");
    let score = 100 - meta.rank * 4;
    if (yearOk && years.length) score += 60;
    else if (yearNear) score += 25;
    if (label) score += 40;
    const wanted = [norm(titleOriginal), norm(titleFr)].filter(Boolean);
    if (wanted.includes(norm(enLabel)) || wanted.includes(norm(frLabel))) score += 50;
    if (!best || score > best.score) best = { id, label, score, yearOk };
  }
  if (!best) return null;
  // Sans label dans la langue demandée, on ne renvoie rien ici :
  // la traduction de secours prendra le relais.
  if (!best.label) return null;
  return { title: best.label, source: "wikidata", qid: best.id };
}

// Traduction de secours (titre traduit, pas titre officiel).
// Plusieurs sources gratuites essayées dans l'ordre ; chacune peut
// être en quota, on prend la première qui répond quelque chose de
// plausible dans la langue demandée.
const SCRIPT_RE = {
  th: /[\u0E00-\u0E7F]/, ar: /[\u0600-\u06FF]/, fa: /[\u0600-\u06FF]/,
  ur: /[\u0600-\u06FF]/, he: /[\u0590-\u05FF]/, ru: /[\u0400-\u04FF]/,
  uk: /[\u0400-\u04FF]/, el: /[\u0370-\u03FF]/, zh: /[\u4E00-\u9FFF]/,
  ja: /[\u3040-\u30FF\u4E00-\u9FFF]/, ko: /[\uAC00-\uD7AF]/,
  hi: /[\u0900-\u097F]/, bn: /[\u0980-\u09FF]/
};

function plausible(text, lang, source) {
  if (!text || typeof text !== "string") return false;
  const t = text.trim();
  if (!t || t.length > 200) return false;
  if (norm(t) === norm(source)) return false;
  const re = SCRIPT_RE[lang];
  if (re && !re.test(t)) return false;
  return true;
}

async function translateTitle(source, lang) {
  if (!source || lang === "fr") return null;
  // 1) MyMemory (quota anonyme parfois épuisé)
  let data = await fetchJson(
    "https://api.mymemory.translated.net/get?q=" + encodeURIComponent(source) +
    "&langpair=fr|" + encodeURIComponent(lang), 5000);
  let t = data && data.responseData && data.responseData.translatedText;
  if (plausible(t, lang, source)) return { title: t.trim(), source: "translation" };
  // 2) Google translate_a (parfois bloqué)
  data = await fetchJson(
    "https://translate.googleapis.com/translate_a/single?client=gtx&sl=fr&tl=" +
    encodeURIComponent(lang) + "&dt=t&q=" + encodeURIComponent(source), 5000);
  if (Array.isArray(data) && Array.isArray(data[0]))
    t = data[0].map(seg => (seg && seg[0]) || "").join("");
  else t = "";
  if (plausible(t, lang, source)) return { title: t.trim(), source: "translation" };
  return null;
}

export default async function handler(req, res) {
  const q = req.query || {};
  const lang = String(q.lang || "").toLowerCase();
  const titleFr = String(q.title || "").slice(0, 200).trim();
  const titleOriginal = String(q.original || "").slice(0, 200).trim();
  const year = parseInt(q.year, 10) || 0;
  if (!LANGS.includes(lang) || (!titleFr && !titleOriginal)) {
    res.status(400).json({ title: null, source: "none" });
    return;
  }
  let result = null;
  try {
    result = await wikidataTitle(titleFr, titleOriginal, year, lang);
    if (!result) result = await translateTitle(titleFr || titleOriginal, lang);
  } catch (e) {
    result = null;
  }
  // Cache long côté CDN : un titre localisé ne change quasiment jamais.
  // Réponse vide cachée plus court, pour réessayer plus tard.
  res.setHeader("Cache-Control", result
    ? "public, s-maxage=2592000, stale-while-revalidate=86400"
    : "public, s-maxage=3600, stale-while-revalidate=86400");
  res.status(200).json(result || { title: null, source: "none" });
}
