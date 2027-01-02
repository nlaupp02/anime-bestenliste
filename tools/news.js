// Läuft einmal am Tag bei GitHub (siehe .github/workflows/news.yml) und schreibt news.json für den News-Reiter der App.
// Fragt bei AniList (frei zugänglich, kein Schlüssel nötig) für alle Titel der Liste nach:
//   - läuft gerade eine Staffel, und wann kommt die nächste Folge?
//   - ist eine neue Staffel angekündigt, und wann startet sie?
// Aufbau von news.json:
//   t: Zeitpunkt des Laufs (Sekunden)
//   w: je Titel (Name wie in der Liste) die AniList-Nummern der laufenden oder angekündigten Staffeln (negativ = der Titel selbst)
//   m: je AniList-Nummer [Status 1 läuft / 2 angekündigt, Zeitpunkt nächste Folge, Folge, Startjahr, -monat, -tag, Folgen gesamt]
//   l: je Titel eine berichtigte Längenangabe („12 Folgen“ statt „12 Folgen, läuft gerade“) – siehe Abgleich unten
//   e: Ereignisse für die Glocke (V581): [Zeit, Titel, AniList-Nummer, Art, Text] – siehe tools/news-ev.js
//   n, ns: Reihe „Neue Anime“ (V629) – ganz neue Serien und Filme, die noch nicht in der Liste stehen; ns = Name der Season („Winter 2027“).
//      Je Eintrag: [AniList-Nummer, Titel, Jahr, Monat, Tag (0 = offen), Plattform cr/nf/pv, Genres „A|B“, Cover (Pfad wie COVER0), YouTube-Nummer des Trailers,
//      Beliebtheit bei AniList, Wertung der AniList-Community (0–100, 0 = noch keine), gelaufene Folgen, Folgen gesamt (0 = offen), Art S/F,
//      Zeitpunkt der nächsten Folge (Sekunden, 0 = offen), Link zur Serienseite oder "", 1 = gehört zu den meisterwarteten,
//      deutscher Text aus tools/neu.json oder "" (V632)]
//      Regeln und Handpflege: siehe neuAnime() unten und tools/neu.json
// Daneben covers.json: je Titel die Adresse des Covers bei AniList (für die Momentaufnahme COVER0 in der App, siehe tools/seed.js)
//
// Abgleich (seit V381): Stimmen „Staffeln · Folgen“ in der Liste noch?
//   tools/len-base.json hält je Serie fest, welcher Text in der Liste steht und wie die Staffeln bei AniList an dem Tag standen
//   (F = fertig, R = läuft, N = angekündigt, dahinter die Folgenzahl). Jeden Tag wird damit verglichen:
//   - eindeutige Fälle (Staffel zu Ende, neue Staffel gestartet) bekommen sofort einen neuen Text in news.json (l), die App zeigt ihn an
//   - alles andere kommt nur in die Prüfliste check.json (pruefen) – dort steht auch, was noch von Hand zu klären ist
//     (z. B. ob die neue Staffel wirklich auf Crunchyroll Deutschland läuft; das lässt sich nicht automatisch abfragen)
//   Wird der Text in der Liste von Hand geändert, gilt ab dem nächsten Lauf der neue Stand. Soll ein Titel ohne Textänderung
//   als „geprüft“ gelten: seinen Eintrag aus tools/len-base.json löschen.
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function gql(query) {
  for (let k = 0; k < 12; k++) {
    let r;
    try { r = await fetch("https://graphql.anilist.co", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ query }) }); }
    catch (e) { await sleep(15000); continue; }
    if (r.status === 429) { await sleep(((+r.headers.get("retry-after") || 60) + 2) * 1000); continue; }
    const js = await r.json().catch(() => null);
    await sleep(2500); // höchstens etwa 24 Anfragen pro Minute
    if (js && js.data) return js;
    if (r.status >= 500) { await sleep(20000); continue; }
    throw new Error("AniList " + r.status + ": " + JSON.stringify(js && js.errors).slice(0, 300));
  }
  throw new Error("AniList antwortet nicht");
}

// MyAnimeList-Nummern: ältere Titel aus tools/news-ids.json, alle neueren stehen in der App selbst (ID_MAL)
function loadIds() {
  const ids = JSON.parse(fs.readFileSync(path.join(__dirname, "news-ids.json"), "utf8"));
  const src = fs.readFileSync(path.join(ROOT, "src", "index.html"), "utf8");
  const m = src.match(/const ID_MAL = (\{[\s\S]*?\n\});/);
  if (m) Object.assign(ids, Function("return " + m[1])());
  return ids;
}

// Wertungsprüfung: unsere Wertung (Feld 4 in DATA/EXTRA) neben der Wertung der AniList-Community (Durchschnitt der beendeten
// Staffeln, sonst aller Staffeln). Auffällig ist ein Titel bei
//   - großer Abweichung (ab 1,5 Punkten),
//   - schwacher Community-Wertung (unter 6,6 bei AniList – AniList wertet etwa 0,3 bis 0,5 niedriger als MyAnimeList; bei 7,0 wären
//     es rund 100 Titel gewesen, fast alle mit gut begründeter Wertung),
//   - einer Staffel, die in den letzten 75 Tagen zu Ende ging (Wertungen entstehen oft, während eine Staffel noch läuft).
// Was die Montagsprüfung schon angesehen hat, steht in wertung-ok.json ({ Titel: { w: Wertung, c: Community, d: Datum } }) und kommt
// erst wieder, wenn sich unsere Wertung ändert, die Community um 0,3 oder mehr abweicht oder danach eine Staffel endet.
function wertCheck(keys, ids, byMal, chain, M, rows, ok, nowMs) {
  const day = d => d && d.year ? Date.UTC(d.year, (d.month || 1) - 1, d.day || 1) : 0, iso = ms => new Date(ms).toISOString().slice(0, 10);
  const num = x => (x > 0 ? "+" : "") + x.toFixed(1).replace(".", ","), liste = [];
  for (const k of keys) {
    const w = rows[k] && rows[k].mine; if (typeof w !== "number") continue;
    const root = byMal[ids[k]]; if (!root || !M[root]) continue;
    const ss = (chain[k] || [root]).map(id => M[id]).filter(Boolean);
    const rated = ss.filter(x => x.averageScore), done = rated.filter(x => x.status === "FINISHED"), use = done.length ? done : rated;
    if (!use.length) continue;
    const c = Math.round(use.reduce((a, x) => a + x.averageScore, 0) / use.length) / 10;
    const o = ok[k], same = !!o && o.w === w && Math.abs(o.c - c) < 0.3, grund = [];
    if (!same && Math.abs(w - c) >= 1.5) grund.push(`Abweichung ${num(w - c)} zur AniList-Community`);
    if (!same && done.length && c < 6.6) grund.push("AniList-Community schwach (unter 6,6)");
    const ends = ss.filter(x => x.status === "FINISHED").map(x => day(x.endDate)).filter(e => e && e <= nowMs && nowMs - e < 75 * 864e5);
    const end = ends.length ? iso(Math.max(...ends)) : "";
    if (end && !(o && o.d >= end)) grund.push(`Staffel am ${end.split("-").reverse().join(".")} zu Ende gegangen`);
    if (grund.length) liste.push({ k, w, c, grund: grund.join("; ") });
  }
  const rank = x => (x.grund.includes("schwach") ? 0 : x.grund.includes("Abweichung") ? 1 : 2);
  return liste.sort((a, b) => rank(a) - rank(b) || Math.abs(b.w - b.c) - Math.abs(a.w - a.c) || a.k.localeCompare(b.k));
}

// Art und Längenangabe je Titel, wie sie in der App stehen (DATA und EXTRA)
function loadRows() {
  const src = fs.readFileSync(path.join(ROOT, "src", "index.html"), "utf8"), out = {};
  for (const name of ["DATA", "EXTRA"]) {
    const a = src.indexOf("const " + name + " = ["); if (a < 0) continue;
    const b = src.indexOf("\n];", a); if (b < 0) continue;
    Function("return " + src.slice(src.indexOf("[", a), b + 2))().forEach(d => { if (Array.isArray(d) && typeof d[0] === "string") out[d[0]] = { type: d[1], len: String(d[7] || ""), mine: d[3] }; });
  }
  return out;
}

// Abgleich der Längenangaben (Beschreibung oben). Gibt { l, auto, pruefen } zurück und ergänzt base.
function lenCheck(keys, rows, chain, M, base, nowMs) {
  const code = x => ({ FINISHED: "F", RELEASING: "R", NOT_YET_RELEASED: "N", CANCELLED: "C", HIATUS: "H" }[x.status] || "?") + (x.episodes || 0);
  const ep = id => M[id].episodes || 0, tv = id => M[id].format === "TV";
  const recent = id => { const s = M[id].startDate || {}; return !!s.year && nowMs - Date.UTC(s.year, (s.month || 1) - 1, s.day || 1) < 420 * 864e5; };
  const l = {}, auto = [], pruefen = [];
  for (const k of keys.slice().sort()) {
    const row = rows[k], ch = chain[k]; if (!row || !ch || row.type !== "S") continue;
    const now = {}; ch.forEach(id => { now[id] = code(M[id]); });
    const b = base[k];
    if (!b || b.len !== row.len || !b.st) { base[k] = { len: row.len, st: now }; continue; } // neu in der Liste oder Text geändert: ab jetzt gilt dieser Stand
    const fin = [], start = [], both = [], eps = [];
    for (const id of ch) {
      const was = b.st[id] || "N0", is = now[id], w0 = was[0], i0 = is[0];
      if (w0 === "R" && i0 === "F") fin.push(id);
      else if ((w0 === "N" || w0 === "?") && i0 === "R") start.push(id);
      else if ((w0 === "N" || w0 === "?") && i0 === "F") both.push(id);
      else if (w0 === "F" && i0 === "F" && +was.slice(1) && +is.slice(1) && was !== is) eps.push(id);
    }
    const n = fin.length + start.length + both.length + eps.length; if (!n) continue;
    const T = row.len; let m, S = 0, E = 0, kind = "";
    if ((m = T.match(/^(\d+) Folgen$/))) { S = 1; E = +m[1]; kind = "a"; }
    else if ((m = T.match(/^(\d+) Staffeln · (\d+) Folgen$/))) { S = +m[1]; E = +m[2]; kind = "b"; }
    else if ((m = T.match(/^(\d+) Folgen, läuft gerade$/))) { S = 1; E = +m[1]; kind = "c"; }
    else if (T === "läuft gerade") { S = 1; kind = "d"; }
    else if ((m = T.match(/^(\d+) Staffeln, Staffel \d+ läuft gerade$/))) { S = +m[1]; kind = "e"; }
    let neu = "", grund = "", frage = "";
    if (n === 1 && fin.length && kind === "c") { neu = `${ep(fin[0]) || E} Folgen`; grund = "Staffel ist zu Ende"; }
    else if (n === 1 && fin.length && kind === "d" && ep(fin[0])) { neu = `${ep(fin[0])} Folgen`; grund = "Staffel ist zu Ende"; }
    else if (n === 1 && fin.length && kind === "e") {
      const sum = ch.filter(id => now[id][0] === "F" && tv(id)).reduce((a, id) => a + ep(id), 0);
      if (sum) { neu = `${S} Staffeln · ${sum} Folgen`; grund = "Staffel ist zu Ende"; frage = "Folgenzahl ist von AniList zusammengezählt – mit Crunchyroll vergleichen"; }
    }
    else if (n === 1 && start.length && (kind === "a" || kind === "b") && tv(start[0]) && (!ep(start[0]) || ep(start[0]) >= 6)) {
      neu = `${S + 1} Staffeln, Staffel ${S + 1} läuft gerade`; grund = "neue Staffel ist gestartet"; frage = "Läuft die neue Staffel auf Crunchyroll Deutschland? Auf Deutsch?";
    }
    else if (n === 1 && both.length && (kind === "a" || kind === "b") && tv(both[0]) && ep(both[0]) >= 6 && recent(both[0])) {
      neu = `${S + 1} Staffeln · ${E + ep(both[0])} Folgen`; grund = "neue Staffel ist gelaufen"; frage = "Ist die neue Staffel auf Crunchyroll Deutschland? Auf Deutsch?";
    }
    if (neu && neu !== T) { l[k] = neu; auto.push({ k, alt: T, neu, grund }); if (frage) pruefen.push({ k, text: T, neu, grund: frage }); continue; }
    const what = [];
    fin.forEach(id => what.push(`Staffel bei AniList beendet (${ep(id) || "?"} Folgen)`));
    start.forEach(id => what.push(`neue Staffel gestartet (${M[id].format || "?"}${ep(id) ? ", " + ep(id) + " Folgen" : ""})`));
    both.forEach(id => what.push(`neuer Eintrag bei AniList, schon beendet (${M[id].format || "?"}, ${ep(id) || "?"} Folgen)`));
    eps.forEach(id => what.push(`Folgenzahl bei AniList geändert: ${b.st[id].slice(1)} → ${ep(id)}`));
    pruefen.push({ k, text: T, grund: what.join("; ") });
  }
  return { l, auto, pruefen };
}

// V629: Reihe „Neue Anime“ im News-Reiter. Gesucht wird bei AniList nach allem, was in der laufenden Season gestartet ist (Season = Quartal;
// dazu zählt, was bis zu 24 Tage vor Quartalsbeginn anlief, z. B. Ende Dezember für den Winter) oder in den nächsten 35 Tagen startet.
// Was aus der vorigen Season noch läuft oder gerade zu Ende ging, gehört nicht dazu – darüber hat die große Prüfung schon entschieden.
// Übrig bleibt, was
//   - noch läuft oder noch nicht gestartet ist (Fertiges bleibt noch 21 Tage, dann entscheidet die große Prüfung über die Liste),
//   - ein festes Startdatum mit Monat hat,
//   - keine Fortsetzung ist (kein Vorgänger bei AniList) – neue Staffeln von Listentiteln stehen schon als „Neue Staffel“ in den News,
//   - noch nicht in der Liste steht,
//   - kein BL/GL ist, nicht Steins;Gate, kein Kurzformat und nichts für Kleinkinder,
//   - auf Crunchyroll, Netflix oder Prime Video läuft: laut tools/neu.json (von Hand für Deutschland geprüft) oder laut dem Streaming-Link bei AniList
//     (der gilt nicht sicher für Deutschland – die App nennt die Plattform deshalb nur als Angabe, geprüft wird bei der Aufnahme in die Liste).
//   - eine Chance auf die Liste hat (V632): Ist die Vorlage (Manga, Roman) bei AniList schwach bewertet (unter 6,5), bleibt der Titel draußen –
//     außer er läuft schon und hält sich bei 7,0 oder mehr. Wer nach drei Folgen unter 6,5 liegt, fliegt wieder raus.
// Gezeigt werden die 15 beliebtesten (Merkliste bei AniList = „meisterwartet“) und zusätzlich alle Romanzen (für den Priscilla-Modus).
// tools/neu.json: { "pf": { "Titel oder AniList-Nummer": "cr" | "nf" | "pv" | "" }, "aus": ["Titel oder AniList-Nummer", …],
//   "rom": { "Titel oder Nummer": true | false }, "name": { "Titel oder Nummer": "Anzeigename" }, "text": { "Titel oder Nummer": "deutsche Beschreibung" } }
//   – "" bei pf und alles in aus blendet aus. text steht auf der Seite „Bald neu“ (AniList hat nur englische Beschreibungen).
//   rom legt fest, ob ein Titel als Romanze zählt (AniList führt „Romance“ auch bei Serien, in denen sie nur am Rand vorkommt); ohne Eintrag gilt AniList.
const G_DE = { Action: "Action", Adventure: "Abenteuer", Comedy: "Comedy", Drama: "Drama", Fantasy: "Fantasy", Horror: "Horror", Mystery: "Mystery", Romance: "Romance", "Sci-Fi": "Sci-Fi", "Slice of Life": "Slice of Life", Sports: "Sport", Thriller: "Thriller", Supernatural: "Fantasy", Mecha: "Sci-Fi", "Mahou Shoujo": "Fantasy", Psychological: "Thriller" };
const nNorm = s => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
function neuPick(media, inList, ov, nowMs, all) {
  const day = d => d && d.year && d.month ? Date.UTC(d.year, d.month - 1, d.day || 1) : 0;
  const pfOv = {}, romOv = {}, nameOv = {}, aus = new Set((ov.aus || []).map(x => nNorm(x)));
  Object.entries(ov.pf || {}).forEach(([k, v]) => { pfOv[nNorm(k)] = v; });
  Object.entries(ov.rom || {}).forEach(([k, v]) => { romOv[nNorm(k)] = v === true; });
  Object.entries(ov.name || {}).forEach(([k, v]) => { if (typeof v === "string" && v.trim()) nameOv[nNorm(k)] = v.trim(); });
  const textOv = {}; Object.entries(ov.text || {}).forEach(([k, v]) => { if (typeof v === "string" && v.trim()) textOv[nNorm(k)] = v.trim().slice(0, 700); });
  const nd = new Date(nowMs), q0 = Date.UTC(nd.getUTCFullYear(), Math.floor(nd.getUTCMonth() / 3) * 3, 1) - 24 * 864e5; // Beginn der Season (24 Tage vor dem Quartal)
  const pick = (map, x, names) => { if (map[String(x.id)] !== undefined) return map[String(x.id)]; const k = names.find(n => map[n] !== undefined); return k === undefined ? undefined : map[k]; };
  const out = [];
  for (const x of media) {
    if (!x || !x.id || !x.title) continue;
    const names = [x.title.english, x.title.romaji, ...(x.synonyms || [])].filter(Boolean).map(nNorm).filter(Boolean), title = x.title.english || x.title.romaji;
    if (!title || inList(x)) continue;
    const s = x.startDate || {}, st = day(s); if (!st || st < q0 || st > nowMs + 35 * 864e5) continue;
    const film = x.format === "MOVIE";
    if (!["TV", "ONA", "MOVIE"].includes(x.format)) continue;
    if (!film && x.duration && x.duration < 15) continue;
    if (x.status === "FINISHED") { const e = day(x.endDate) || st; if (nowMs - e > 21 * 864e5) continue; }
    else if (x.status !== "RELEASING" && x.status !== "NOT_YET_RELEASED") continue;
    if (((x.relations && x.relations.edges) || []).some(e => e.relationType === "PREQUEL" && e.node && e.node.type === "ANIME")) continue;
    const tag = n => ((x.tags || []).find(t => t.name === n) || {}).rank || 0;
    if (tag("Boys' Love") >= 30 || tag("Yuri") >= 30 || tag("Kids") >= 70 || /steins.?gate/i.test(title + " " + (x.title.romaji || ""))) continue;
    if (aus.has(String(x.id)) || names.some(n => aus.has(n))) continue;
    // Plattform: erst die Handpflege (AniList-Nummer oder Titel), dann der Streaming-Link bei AniList
    const links = (x.externalLinks || []).filter(l => l && l.url && (!l.type || l.type === "STREAMING"));
    const lk = re => links.find(l => re.test(l.site || ""));
    let pf = pick(pfOv, x, names);
    if (pf === undefined) pf = lk(/crunchyroll/i) ? "cr" : lk(/netflix/i) ? "nf" : lk(/amazon|prime video/i) ? "pv" : "";
    if (!["cr", "nf", "pv"].includes(pf)) { if (!all) continue; pf = pf || "--"; }
    // Link nur zur Serienseite (nie eine Suche)
    let link = "";
    const l = lk(pf === "cr" ? /crunchyroll/i : pf === "nf" ? /netflix/i : /^$/), u = l ? String(l.url) : "";
    let m;
    if (pf === "cr" && (m = u.match(/crunchyroll\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?series\/([A-Z0-9]{6,12})(?:\/([a-z0-9-]+))?/i))) link = `https://www.crunchyroll.com/de/series/${m[1]}${m[2] ? "/" + m[2] : ""}`;
    else if (pf === "nf" && (m = u.match(/netflix\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?title\/(\d{6,10})/i))) link = `https://www.netflix.com/title/${m[1]}`;
    const g = []; (x.genres || []).forEach(n => { const d = G_DE[n]; if (d && !g.includes(d)) g.push(d); });
    if (tag("Isekai") >= 60 && !g.includes("Isekai")) g.unshift("Isekai");
    if (tag("Historical") >= 70 && !g.includes("Historie")) g.push("Historie");
    // Romanze: Handpflege vor AniList. Zählt der Titel als Romanze, steht „Romance“ vorn (gezeigt und gespeichert werden nur 3 Genres).
    const ro = pick(romOv, x, names), rom = ro === undefined ? g.includes("Romance") : ro;
    const gs = g.filter(n => n !== "Romance"); if (rom) gs.unshift("Romance");
    const cv = x.coverImage && (x.coverImage.large || x.coverImage.medium) || "", PRE = "https://s4.anilist.co/file/anilistcdn/media/anime/cover/";
    const yt = x.trailer && x.trailer.site === "youtube" && /^[\w-]{6,15}$/.test(x.trailer.id || "") ? x.trailer.id : "";
    const nx = x.nextAiringEpisode, aired = x.status === "NOT_YET_RELEASED" ? 0 : nx ? Math.max(0, nx.episode - 1) : x.status === "FINISHED" ? (x.episodes || (film ? 1 : 0)) : 0;
    // V632: Chance auf die Liste. Wertung der Vorlage bei AniList (beste, 0 = unbekannt) und die eigene Wertung, sobald Folgen gelaufen sind.
    const vor = Math.max(0, ...((x.relations && x.relations.edges) || []).filter(e => (e.relationType === "SOURCE" || e.relationType === "ADAPTATION") && e.node && e.node.type === "MANGA").map(e => e.node.averageScore || 0));
    const sc = x.averageScore || 0;
    if (!all) {
      if (vor > 0 && vor < 65 && !(aired >= 2 && sc >= 70)) continue; // schwache Vorlage
      if (aired >= 3 && sc > 0 && sc < 65) continue;                  // läuft und fällt durch
    }
    out.push({ pop: x.popularity || 0, rom, row: [x.id, pick(nameOv, x, names) || title, s.year, s.month, s.day || 0, pf, gs.slice(0, 3).join("|"), cv.startsWith(PRE) ? cv.slice(PRE.length) : "", yt,
      x.popularity || 0, x.averageScore || 0, aired, x.episodes || 0, film ? "F" : "S", nx ? nx.airingAt : 0, link, 0, pick(textOv, x, names) || ""] });
  }
  out.sort((a, b) => b.pop - a.pop || a.row[0] - b.row[0]);
  out.forEach((o, i) => { o.row[16] = i < 15 ? 1 : 0; });
  if (all) return out.map(o => o.row);
  return out.filter((o, i) => i < 15 || o.rom).slice(0, 40).map(o => o.row);
}
function seasonName(nowMs) { const d = new Date(nowMs); return ["Winter", "Frühling", "Sommer", "Herbst"][Math.floor(d.getUTCMonth() / 3)] + " " + d.getUTCFullYear(); }
async function neuAnime(inList, nowMs) {
  const fz = ms => { const d = new Date(ms); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); };
  const F = "id idMal title{english romaji} synonyms format status episodes duration startDate{year month day} endDate{year month day} nextAiringEpisode{airingAt episode} averageScore popularity genres tags{name rank} coverImage{large medium} trailer{id site} externalLinks{site type url} relations{edges{relationType(version:2) node{id type format title{english romaji} averageScore popularity}}} description(asHtml:false) source favourites studios(isMain:true){nodes{name}}";
  const media = [];
  for (let p = 1; p <= 5; p++) {
    const js = await gql(`query{Page(page:${p},perPage:50){pageInfo{hasNextPage} media(type:ANIME,isAdult:false,format_in:[TV,ONA,MOVIE],startDate_greater:${fz(nowMs - 120 * 864e5)},startDate_lesser:${fz(nowMs + 36 * 864e5)},sort:POPULARITY_DESC){${F}}}}`);
    media.push(...js.data.Page.media);
    if (!js.data.Page.pageInfo.hasNextPage) break;
  }
  let ov = {}; try { ov = JSON.parse(fs.readFileSync(path.join(__dirname, "neu.json"), "utf8")); } catch (e) {}
  const rows = neuPick(media, inList, ov, nowMs);
  // Prüfliste (nur bei einem von Hand gestarteten Lauf): alle Kandidaten der Season – auch die, die es nicht in die Auswahl schaffen –
  // mit Beschreibung, Vorlage und deren Wertung. Daraus entstehen die Einschätzung und die deutschen Texte in tools/neu.json.
  if (process.env.GITHUB_EVENT_NAME === "workflow_dispatch") {
    const all = neuPick(media, inList, ov, nowMs, true), by = {}; media.forEach(x => { by[x.id] = x; });
    const shown = new Set(rows.map(r => r[0]));
    for (const r of all) { const x = by[r[0]] || {}, src = ((x.relations && x.relations.edges) || []).filter(e => (e.relationType === "SOURCE" || e.relationType === "ADAPTATION") && e.node && e.node.type === "MANGA").map(e => `${e.node.format}:${e.node.averageScore || 0}:${e.node.popularity || 0}`);
      console.log("NEU-ROH " + JSON.stringify({ id: r[0], t: r[1], ro: x.title && x.title.romaji, d: `${r[2]}-${r[3]}-${r[4]}`, pf: r[5], g: r[6], pop: r[9], fav: x.favourites || 0, sc: r[10], ep: r[12], src: x.source || "", vor: src, st: ((x.studios && x.studios.nodes) || []).map(s => s.name).join("/"), in: shown.has(r[0]) ? 1 : 0, text: String(x.description || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 900) })); }
  }
  return rows;
}
if (typeof module !== "undefined") module.exports = { neuPick, seasonName };
if (require.main !== module) return;

(async () => {
  const ids = loadIds(), keys = Object.keys(ids);
  const F = "id idMal status format episodes averageScore endDate{year month day} coverImage{large} nextAiringEpisode{airingAt episode} startDate{year month day} relations{edges{relationType(version:2) node{id type format status}}}";
  const M = {};
  const page = async (arg, list) => {
    for (let i = 0; i < list.length; i += 40) {
      const js = await gql(`query{Page(perPage:50){media(${arg}:[${list.slice(i, i + 40)}],type:ANIME){${F}}}}`);
      js.data.Page.media.forEach(x => { M[x.id] = x; });
    }
  };
  await page("idMal_in", [...new Set(Object.values(ids))]);
  const byMal = {}; Object.values(M).forEach(x => { if (x.idMal) byMal[x.idMal] = x.id; });
  const found = keys.filter(k => byMal[ids[k]]).length;
  if (found < keys.length * 0.9) throw new Error(`Nur ${found} von ${keys.length} Titeln gefunden – news.json bleibt, wie sie ist`);

  // Cover-Adressen je Titel (covers.json). Daraus wird beim Bauen der App die Momentaufnahme COVER0 (tools/seed.js):
  // Die App muss AniList dann nicht mehr selbst nach Covern fragen (dort sind nur noch 30 Abfragen pro Minute erlaubt).
  const cov = {};
  for (const k of keys.slice().sort()) { const x = M[byMal[ids[k]]], u = x && x.coverImage && x.coverImage.large; if (typeof u === "string" && u.startsWith("https://")) cov[k] = u; }
  if (Object.keys(cov).length >= keys.length * 0.9) fs.writeFileSync(path.join(ROOT, "covers.json"), JSON.stringify(cov).replace(/","/g, '",\n"') + "\n");

  // Fortsetzungen verfolgen (nur Serien, keine Filme)
  // V499: auch nicht bei Specials (Art F in der Liste). „Monsters: 103 Mercies Dragon Damnation“ zeigte sonst die nächste Folge von
  // One Piece, weil AniList One Piece dort als Fortsetzung einträgt.
  const OKF = ["TV", "TV_SHORT", "ONA"], chain = {}, rows = loadRows();
  const follow = k => !(rows[k] && rows[k].type === "F");
  for (const k of keys) { const root = byMal[ids[k]]; if (root && M[root].format !== "MOVIE") chain[k] = [root]; }
  for (let hop = 0; hop < 10; hop++) {
    const want = new Set();
    for (const [k, ch] of Object.entries(chain)) {
      if (!follow(k)) continue;
      for (let p = 0; p < ch.length; p++) {
        const x = M[ch[p]]; if (!x) continue;
        for (const e of (x.relations && x.relations.edges) || []) if (e.relationType === "SEQUEL" && e.node.type === "ANIME" && OKF.includes(e.node.format) && !ch.includes(e.node.id)) ch.push(e.node.id);
      }
      ch.forEach(id => { if (!M[id]) want.add(id); });
    }
    if (!want.size) break;
    await page("id_in", [...want]);
    want.forEach(id => { if (!M[id]) M[id] = { id, status: "?", relations: { edges: [] } }; });
  }

  const w = {}, m = {};
  for (const k of keys.sort()) {
    const ch = chain[k]; if (!ch) continue;
    const act = ch.filter(id => M[id].status === "RELEASING" || M[id].status === "NOT_YET_RELEASED");
    if (!act.length) continue;
    w[k] = act.map(id => id === ch[0] ? -id : id);
    for (const id of act) {
      const x = M[id], n = x.nextAiringEpisode, s = x.startDate || {};
      m[id] = [x.status === "RELEASING" ? 1 : 2, n ? n.airingAt : 0, n ? n.episode : 0, s.year || 0, s.month || 0, s.day || 0, x.episodes || 0];
    }
  }
  // Abgleich der Längenangaben
  const basePath = path.join(__dirname, "len-base.json"), t = Math.floor(Date.now() / 1000);
  let base = {}; try { base = JSON.parse(fs.readFileSync(basePath, "utf8")); } catch (e) {}
  const had = Object.keys(base).length;
  const chk = lenCheck(keys, rows, chain, M, base, Date.now());
  Object.keys(base).forEach(k => { if (!rows[k]) delete base[k]; });
  const ord = {}; Object.keys(base).sort().forEach(k => { ord[k] = base[k]; });
  fs.writeFileSync(basePath, JSON.stringify(ord).replace(/\},"/g, '},\n"') + "\n");
  fs.writeFileSync(path.join(ROOT, "check.json"), JSON.stringify({ t, serien: Object.keys(ord).length, auto: chk.auto, pruefen: chk.pruefen }, null, 1) + "\n");
  // V581: Ereignisse für die Glocke (neue Staffel angekündigt, Starttermin, Start) – Vergleich mit dem vorigen Stand, siehe tools/news-ev.js
  let prevNews = null; try { prevNews = JSON.parse(fs.readFileSync(path.join(ROOT, "news.json"), "utf8")); } catch (e) {}
  const e = require("./news-ev.js").evDiff(prevNews, w, m, t);
  // V629: Reihe „Neue Anime“. Ein Fehler hier hält die News nie auf: dann bleibt der Stand vom letzten Lauf stehen.
  let n = prevNews && Array.isArray(prevNews.n) ? prevNews.n : [], nf = "";
  try {
    const listMal = new Set(Object.values(ids).map(Number)), listAl = new Set(Object.keys(M).map(Number));
    n = await neuAnime(x => listAl.has(x.id) || (x.idMal && listMal.has(x.idMal)), Date.now());
  } catch (er) { nf = String(er && er.message || er); }
  fs.writeFileSync(path.join(ROOT, "news.json"), JSON.stringify({ t, w, m, l: chk.l, e, n, ns: seasonName(Date.now()) }) + "\n");
  // Wertungsprüfung (eigene Datei wertung.json, die Montagsprüfung arbeitet sie ab). Fehler hier halten die News nie auf.
  let wl = [], wf = "";
  try {
    let ok = {}; try { ok = JSON.parse(fs.readFileSync(path.join(ROOT, "wertung-ok.json"), "utf8")); } catch (e) {}
    wl = wertCheck(keys, ids, byMal, chain, M, rows, ok, Date.now());
  } catch (e) { wf = String(e && e.message || e); }
  fs.writeFileSync(path.join(ROOT, "wertung.json"), JSON.stringify({ t, liste: wl, fehler: wf }, null, 1) + "\n");
  console.log(`${keys.length} Titel, ${found} gefunden, ${Object.keys(M).length} Staffeln geprüft, ${Object.keys(w).length} Titel mit Neuigkeiten, ${Object.keys(cov).length} Cover`);
  console.log(`Wertungen: ${wl.length} auffällig${wf ? " – Fehler: " + wf : ""}`);
  console.log(`Neue Anime: ${n.length}${nf ? " – Fehler: " + nf : ""}` + (n.length ? " · " + n.map(x => `${x[1]} [${x[5]}${x[16] ? "" : ", nur Romanze"}]`).join(" | ") : ""));
  console.log(`Abgleich: ${Object.keys(ord).length} Serien (${Object.keys(ord).length - had} neu festgehalten), ${chk.auto.length} automatisch angepasst, ${chk.pruefen.length} zu prüfen`);
})().catch(e => { console.error(e.message || e); process.exit(1); });
