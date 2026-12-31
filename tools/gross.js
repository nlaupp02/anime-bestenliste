// Große Prüfung (nur auf Anfrage, GitHub-Lauf „Große Prüfung“, ohne KI). Sammelt die Daten, mit denen Claude danach prüft:
//   1. Ton: Welche Tonsprachen haben die Abo-Angebote bei Crunchyroll, Netflix und Prime Video in Deutschland (JustWatch)?
//      Für alle Titel, die tools/verfuegbar.js schon zugeordnet hat (tools/jw-ids.json). Abweichungen zur Angabe in der App
//      („de“ = deutscher Ton, „teil“ = teilweise, „sub“ = nur Untertitel) landen in gross.json unter „ton“.
//   2. Neue Titel: alle Animes, die in Deutschland im Abo bei Crunchyroll, Netflix oder Prime Video laufen und noch nicht in
//      der Liste stehen, mit Wertungen (IMDb über JustWatch, AniList) und AniList-Angaben (Genres, BL/GL-Tags, Vorgänger).
// Ergebnis: gross.json. Ändert nichts an der App.
// Aufruf: node tools/gross.js   (Umgebung: SCHNELL=1 ohne Pausen zum Testen)
//   node tools/gross.js rest  → nur Teil 2, in umgekehrter Reihenfolge: zuerst die Titel OHNE IMDb-Wertung, dann aufsteigend ab 6,8.
//   Der normale Lauf arbeitet von der höchsten IMDb-Wertung abwärts und hört nach 35 Minuten auf; die Titel ohne Wertung (neu, wenig
//   bekannt) stehen dort ganz hinten und wurden deshalb nie nachgeschlagen („offen“). Ergebnis: gross-rest.json, zusätzlich mit
//   „ohneImdb“ (alle gefundenen Animes ohne IMDb-Wertung, auch ohne oder mit niedriger AniList-Wertung – zum Durchsehen von Hand).
//   node tools/gross.js tief  → nur Teil 2 und nur die Titel mit IMDb UNTER 6,8, die sonst ganz übersprungen werden (von 6,7 abwärts,
//   bis zu 65 Minuten). Behalten wird, was bei AniList mindestens 70 hat. Ergebnis: gross-tief.json.
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "src", "index.html"), "utf8");
const cut = (start, end) => { const a = src.indexOf(start), b = src.indexOf(end, a + start.length); if (a < 0 || b < 0) throw new Error("nicht gefunden: " + start); return src.slice(a, b + end.length); };
const val = (start, end, name) => new Function(cut(start, end) + ";return " + name)();
const DATA = val("const DATA = [", "\n];", "DATA"), EXTRA = val("const EXTRA = [", "\n];", "EXTRA"), GONE = val("const GONE = [", "\n];", "GONE");
const CR = val("const CR = {", "\n};", "CR"), DE_TITLE = val("const DE_TITLE = {", "};", "DE_TITLE");
const NF = JSON.parse(src.match(/const NF = (\{.*\});/)[1]), PV = JSON.parse(src.match(/const PV = (\{.*\});/)[1]);
const NF_ONLY = new Set(JSON.parse(src.match(/const NF_ONLY = new Set\((\[[\s\S]*?\])\);/)[1]));
const PV_ONLY = new Set(JSON.parse(src.match(/const PV_ONLY = new Set\((\[[\s\S]*?\])\);/)[1]));
const norm = s => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const sleep = ms => process.env.SCHNELL ? Promise.resolve() : new Promise(r => setTimeout(r, ms));

const list = [...DATA, ...EXTRA].map(d => {
  const key = d[0], p = [];
  if (!NF_ONLY.has(key) && !PV_ONLY.has(key)) p.push("cr");
  if (NF[key]) p.push("nf");
  if (PV[key]) p.push("pv");
  return { key, ton: d[6], p, names: [key, d[12], DE_TITLE[key], ...key.split(" – ")].filter(Boolean) };
});
const known = new Set(), gone = new Set();
for (const t of list) for (const n of t.names) known.add(norm(n));
for (const d of GONE) { gone.add(norm(d[0])); if (d[12]) gone.add(norm(d[12])); }

// Welche Plattform ein Angebot ist (nur Abo; keine Amazon-Zusatzkanäle, kein Kauf, keine Leihe)
const ABO = new Set(["FLATRATE", "FLATRATE_AND_BUY", "ADS", "FREE"]);
const platOf = o => {
  if (!o || !ABO.has(o.monetizationType)) return "";
  const u = String(o.standardWebURL || "").toLowerCase(), n = String((o.package && o.package.clearName) || "");
  if (/channel/i.test(n)) return "";
  if (u.includes("crunchyroll.com")) return "cr";
  if (u.includes("netflix.com")) return "nf";
  if (/^amazon prime video/i.test(n)) return "pv";
  return "";
};

// JustWatch und AniList (öffentliche GraphQL-Schnittstellen), höchstens 20 Sekunden pro Anfrage
const UA = "anime-bestenliste-pruefung/1.0 (+https://github.com/nlaupp02/anime-bestenliste)";
let calls = 0, fails = 0, lastErr = "";
async function post(url, query, variables) {
  for (let i = 0; i < 4; i++) {
    calls++;
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", "user-agent": UA }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(20000) });
      if (r.status === 429 || r.status >= 500) { lastErr = url + " HTTP " + r.status; await sleep(r.status === 429 ? 61000 : 4000 * (i + 1)); continue; }
      const j = await r.json();
      if (j.errors && !j.data) { lastErr = JSON.stringify(j.errors).slice(0, 300); return { err: lastErr }; }
      if (!r.ok) { lastErr = url + " HTTP " + r.status; break; }
      return j;
    } catch (e) { lastErr = String(e && e.message || e); await sleep(3000 * (i + 1)); }
  }
  fails++; return null;
}
const JW = process.env.JW_API || "https://apis.justwatch.com/graphql", AL = "https://graphql.anilist.co", V = { c: "DE", l: "de" };
const OFF = "offers(country: $c, platform: WEB) { monetizationType standardWebURL package { packageId clearName } audioLanguages subtitleLanguages }";
const CONT_FULL = "content(country: $c, language: $l) { title originalTitle originalReleaseYear scoring { imdbScore imdbVotes } }";
const CONT_MIN = "content(country: $c, language: $l) { title originalTitle originalReleaseYear }";
let CONT = CONT_FULL;
const frag = () => `fragment M on Movie { id objectType ${CONT} ${OFF} } fragment S on Show { id objectType ${CONT} ${OFF} }`;

async function jwNodes(ids) {
  const q = () => `query($c: Country!, $l: Language!) { ${ids.map((id, i) => `n${i}: node(id: ${JSON.stringify(id)}) { ...M ...S }`).join(" ")} } ${frag()}`;
  let j = await post(JW, q(), V);
  if (j && j.err && CONT === CONT_FULL) { CONT = CONT_MIN; console.log("JustWatch kennt die Wertungsfelder nicht – ohne IMDb-Wertung weiter:", j.err); j = await post(JW, q(), V); }
  if (!j || j.err) return null;
  const out = {}; ids.forEach((id, i) => { if (j.data["n" + i]) out[id] = j.data["n" + i]; }); return out;
}

async function jwPackages() {
  const j = await post(JW, `query { packages(country: DE, platform: WEB, includeAddons: false) { packageId shortName clearName } }`, {});
  const want = { cr: /^crunchyroll$/i, nf: /^netflix$/i, pv: /^amazon prime video$/i }, sn = {};
  if (j && j.data && j.data.packages) for (const [k, re] of Object.entries(want)) { const p = j.data.packages.find(x => re.test(x.clearName)); if (p) sn[k] = p.shortName; }
  else console.log("Paketliste nicht erhalten:", j && j.err || lastErr);
  return { cr: sn.cr || "cru", nf: sn.nf || "nfx", pv: sn.pv || "amp" };
}

async function jwAll(pkg, type) {
  const nodes = []; let after = null, total = null;
  for (let page = 0; page < 30; page++) {
    const j = await post(JW, `query($after: String, $c: Country!, $l: Language!) { popularTitles(country: $c, first: 100, after: $after, filter: { packages: [${JSON.stringify(pkg)}], genres: ["ani"], objectTypes: [${type}], monetizationTypes: [FLATRATE, ADS, FREE] }) { totalCount pageInfo { endCursor hasNextPage } edges { node { ...M ...S } } } } ${frag()}`, { after, ...V });
    if (!j || j.err) { console.log("Abfrage fehlgeschlagen", pkg, type, j && j.err || lastErr); break; }
    const pt = j.data.popularTitles; total = pt.totalCount;
    nodes.push(...pt.edges.map(e => e.node).filter(Boolean));
    if (!pt.pageInfo.hasNextPage) break;
    after = pt.pageInfo.endCursor; await sleep(600);
  }
  console.log(`JustWatch ${pkg} ${type}: ${nodes.length} von ${total}`);
  return nodes;
}

const ALQ = `query($q: String) { Page(perPage: 6) { media(search: $q, type: ANIME, sort: SEARCH_MATCH) { id idMal title { romaji english native } format episodes duration averageScore popularity genres isAdult countryOfOrigin status startDate { year } tags { name rank } relations { edges { relationType node { id idMal type format title { romaji english } } } } } } }`;
async function anilist(c) {
  const year = c.year, movie = c.objectType === "MOVIE";
  for (const q of [...new Set([c.original, c.title].filter(Boolean))]) {
    const j = await post(AL, ALQ, { q }); await sleep(800);
    if (!j || j.err || !j.data) continue;
    const ms = j.data.Page.media.filter(m => (movie ? m.format === "MOVIE" : m.format !== "MOVIE") && (!year || !m.startDate.year || Math.abs(m.startDate.year - year) <= 1));
    if (ms.length) return ms[0];
  }
  return null;
}
const al2 = m => m && {
  id: m.id, mal: m.idMal, t: m.title.english || m.title.romaji, romaji: m.title.romaji, f: m.format, eps: m.episodes, min: m.duration, s: m.averageScore, pop: m.popularity,
  g: m.genres, land: m.countryOfOrigin, st: m.status, jahr: m.startDate.year, adult: m.isAdult,
  bl: m.tags.some(x => /boys' love/i.test(x.name) && x.rank >= 50), gl: m.tags.some(x => /^(girls' love|yuri)$/i.test(x.name) && x.rank >= 50),
  vor: m.relations.edges.filter(e => e.relationType === "PREQUEL" && e.node.type === "ANIME").map(e => e.node.title.english || e.node.title.romaji)
};

// Einzelabfrage für die ausgewählten Titel (Untertitel, Tonsprachen, Links, Cover, Starttermin), Ergebnis gross-details.json
async function details() {
  const sp = k => String(process.env[k] || "").split("|").map(x => x.trim()).filter(Boolean);
  const out = { jw: {}, al: {}, suche: {} };
  const jwIds = sp("DETAILS_JW");
  for (let i = 0; i < jwIds.length; i += 20) {
    const res = await jwNodes(jwIds.slice(i, i + 20)) || {};
    for (const [id, n] of Object.entries(res)) out.jw[id] = { t: n.content && n.content.title, y: n.content && n.content.originalReleaseYear,
      offers: (n.offers || []).map(o => ({ pl: platOf(o), m: o.monetizationType, pk: o.package && o.package.clearName, url: o.standardWebURL, ton: o.audioLanguages, ut: o.subtitleLanguages })).filter(o => o.pl) };
    await sleep(600);
  }
  for (const q of sp("DETAILS_SUCHE")) {
    const j = await post(JW, `query($q: String!, $c: Country!, $l: Language!) { popularTitles(country: $c, first: 5, filter: { searchQuery: $q }) { edges { node { ...M ...S } } } } ${frag()}`, { q, ...V });
    out.suche[q] = j && j.data ? j.data.popularTitles.edges.map(e => e.node).map(n => ({ id: n.id, typ: n.objectType, t: n.content.title, y: n.content.originalReleaseYear,
      offers: (n.offers || []).map(o => ({ pl: platOf(o), m: o.monetizationType, pk: o.package && o.package.clearName, ton: o.audioLanguages, ut: o.subtitleLanguages })).filter(o => o.pl || /crunchyroll|netflix|prime/i.test(o.pk || "")) })) : (j && j.err || lastErr);
    await sleep(500);
  }
  const alIds = sp("DETAILS_AL").map(Number);
  for (let i = 0; i < alIds.length; i += 25) {
    const j = await post(AL, `query($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids) { id idMal title { romaji english native } format episodes duration averageScore genres status startDate { year month day } endDate { year month } coverImage { medium large } trailer { id site } synonyms relations { edges { relationType node { id idMal type format title { romaji english } } } } } } }`, { ids: alIds.slice(i, i + 25) });
    if (j && j.data) for (const m of j.data.Page.media) out.al[m.id] = m;
    await sleep(800);
  }
  fs.writeFileSync(path.join(ROOT, "gross-details.json"), JSON.stringify(out, null, 1) + "\n");
  console.log(`Details: ${Object.keys(out.jw).length} JustWatch, ${Object.keys(out.suche).length} Suchen, ${Object.keys(out.al).length} AniList`);
}

const REST = process.argv[2] === "rest", TIEF = process.argv[2] === "tief";
if (process.argv[2] === "details") details();
else (async () => {
  const T0 = Date.now(), out = { stand: new Date().toISOString().slice(0, 10), ton: [], kandidaten: [], fehler: "" };
  // 1. Ton der bekannten Titel
  let ids = {}; try { ids = JSON.parse(fs.readFileSync(path.join(__dirname, "jw-ids.json"), "utf8")); } catch (e) {}
  const withId = list.filter(t => ids[t.key]), inList = new Set(Object.values(ids));
  for (let i = 0; i < (REST || TIEF ? 0 : withId.length); i += 25) {
    const part = withId.slice(i, i + 25), res = await jwNodes(part.map(t => ids[t.key]));
    if (res) for (const t of part) {
      const n = res[ids[t.key]]; if (!n) continue;
      const langs = {};
      for (const o of n.offers || []) { const pl = platOf(o); if (pl && t.p.includes(pl)) (langs[pl] = langs[pl] || new Set()), (o.audioLanguages || []).forEach(l => langs[pl].add(l)); }
      const any = Object.values(langs).some(s => s.size);
      if (!any) continue; // JustWatch nennt keine Tonsprachen: nichts zu vergleichen
      const de = Object.values(langs).some(s => s.has("de"));
      const want = de ? ["de", "teil"] : ["sub", "kein"]; // „kein“ = auch keine deutschen Untertitel
      if (!want.includes(t.ton)) out.ton.push({ k: t.key, app: t.ton, jw: Object.fromEntries(Object.entries(langs).map(([k, s]) => [k, [...s]])) });
    }
    await sleep(700);
  }
  console.log(`Ton: ${withId.length} Titel mit Zuordnung, ${out.ton.length} Abweichungen`);

  // 2. Alle Animes im Abo der drei Plattformen, die noch nicht in der Liste sind
  const pk = await jwPackages(); console.log("Pakete:", pk);
  const seen = new Map();
  for (const [pl, sn] of Object.entries(pk)) for (const type of ["SHOW", "MOVIE"]) {
    for (const n of await jwAll(sn, type)) { const x = seen.get(n.id) || { n, p: new Set() }; x.p.add(pl); seen.set(n.id, x); }
  }
  let cands = [];
  for (const { n, p } of seen.values()) {
    if (inList.has(n.id)) continue;
    const c = n.content || {}, names = [c.title, c.originalTitle].map(norm);
    if (names.some(x => x && known.has(x))) continue;
    const ton = {}, ut = {};
    for (const o of n.offers || []) { const pl = platOf(o); if (pl) { (ton[pl] = ton[pl] || new Set()), (o.audioLanguages || []).forEach(l => ton[pl].add(l)); (ut[pl] = ut[pl] || new Set()), (o.subtitleLanguages || []).forEach(l => ut[pl].add(l)); } }
    cands.push({ jw: n.id, objectType: n.objectType, title: c.title, original: c.originalTitle, year: c.originalReleaseYear,
      p: [...p], ton: Object.fromEntries(Object.entries(ton).map(([k, s]) => [k, [...s]])), ut: Object.fromEntries(Object.entries(ut).map(([k, s]) => [k, [...s]])), imdb: c.scoring && c.scoring.imdbScore, votes: c.scoring && c.scoring.imdbVotes,
      warGone: names.some(x => x && gone.has(x)) });
  }
  console.log(`Kandidaten vor AniList: ${cands.length}`);
  // AniList nur für Titel mit Aussicht (IMDb ab 6,8 oder ohne IMDb-Wertung), Zeitgrenze 35 Minuten insgesamt
  cands.sort((a, b) => REST ? (a.imdb || 0) - (b.imdb || 0) : (b.imdb || 0) - (a.imdb || 0));
  let done = 0;
  for (const c of cands) {
    const low = !!(c.imdb && c.imdb < 6.8);
    if (TIEF ? !low : low) continue;
    if (Date.now() - T0 > (TIEF ? 65 : REST ? 45 : 35) * 60e3) { c.offen = true; continue; }
    c.al = al2(await anilist(c));
    if (++done % 50 === 0) console.log(`… AniList ${done}`);
  }
  // Behalten: Anime aus Japan, China oder Korea mit guter Wertung (AniList ab 70 oder IMDb ab 7,2), nicht für Erwachsene
  out.kandidaten = cands.filter(c => c.al && !c.al.adult && ["JP", "CN", "KR"].includes(c.al.land) && ((c.al.s || 0) >= 70 || (c.imdb || 0) >= 7.2))
    .sort((a, b) => (b.al.s || 0) - (a.al.s || 0) || (b.imdb || 0) - (a.imdb || 0));
  out.offen = cands.filter(c => c.offen).length;
  out.ohneAniList = cands.filter(c => !c.al && !c.offen && (TIEF ? (c.imdb && c.imdb < 6.8) : !(c.imdb && c.imdb < 6.8))).map(c => ({ title: c.title, original: c.original, year: c.year, p: c.p, imdb: c.imdb }));
  if (fails / Math.max(1, calls) > 0.2) out.fehler = `${fails} von ${calls} Anfragen ohne Antwort (zuletzt: ${lastErr})`;
  if (REST) out.ohneImdb = cands.filter(c => !c.imdb && c.al && !c.al.adult && ["JP", "CN", "KR"].includes(c.al.land))
    .map(c => ({ jw: c.jw, title: c.title, original: c.original, year: c.year, objectType: c.objectType, p: c.p, ton: c.ton, ut: c.ut, warGone: c.warGone, al: c.al }))
    .sort((a, b) => (b.al.s || 0) - (a.al.s || 0) || (b.al.pop || 0) - (a.al.pop || 0));
  if (TIEF) { const off = cands.filter(c => c.offen); out.offenAb = off.length ? Math.max(...off.map(c => c.imdb || 0)) : null; out.geprueft = cands.filter(c => c.imdb && c.imdb < 6.8 && !c.offen).length; }
  fs.writeFileSync(path.join(ROOT, TIEF ? "gross-tief.json" : REST ? "gross-rest.json" : "gross.json"), JSON.stringify(out, null, 1) + "\n");
  console.log(`Fertig: ${out.ton.length} Tonabweichungen, ${out.kandidaten.length} Kandidaten, ${out.ohneAniList.length} ohne AniList, ${out.offen} offen, Anfragen ${calls}, Fehler ${fails}${out.fehler ? " – " + out.fehler : ""}`);
})();
