// Monatliche Prüfung (GitHub, ohne KI): Laufen die Titel der Liste noch auf ihrer Plattform in Deutschland?
// Fragt JustWatch Deutschland, ob es für jeden Titel noch ein Abo-Angebot bei Crunchyroll, Netflix bzw. Prime Video gibt,
// und schreibt das Ergebnis nach verfuegbar.json. Es ändert nichts an der App: Die Montagsprüfung (Claude) prüft die
// Funde mit einer zweiten Quelle nach und nimmt bestätigte Titel aus der Liste.
//
// Zuordnung: Ein JustWatch-Eintrag gehört sicher zu einem Titel, wenn eines seiner Angebote genau unseren Link enthält
// (Crunchyroll-Serien-ID, Netflix-Nummer oder Prime-Video-gti). Diese Zuordnung wird in tools/jw-ids.json gemerkt, damit
// ein Titel auch dann noch gefunden wird, wenn er von allen Plattformen verschwunden ist.
//
// Aufruf im Repo-Ordner: node tools/verfuegbar.js           (alle Titel)
//                        node tools/verfuegbar.js 20        (nur die ersten 20, zum Testen)
//                        node tools/verfuegbar.js offline   (nur zählen, ohne Internet)
// Nur Node 20, keine Pakete nötig.
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "src", "index.html"), "utf8");
const IDS_FILE = path.join(__dirname, "jw-ids.json"), OUT = path.join(ROOT, "verfuegbar.json");

const cut = (start, end) => {
  const a = src.indexOf(start); if (a < 0) throw new Error("nicht gefunden: " + start);
  const b = src.indexOf(end, a + start.length); if (b < 0) throw new Error("Ende nicht gefunden: " + start);
  return src.slice(a, b + end.length);
};
const val = (start, end, name) => new Function(cut(start, end) + ";return " + name)();
const DATA = val("const DATA = [", "\n];", "DATA"), EXTRA = val("const EXTRA = [", "\n];", "EXTRA");
const CR = val("const CR = {", "\n};", "CR"), DE_TITLE = val("const DE_TITLE = {", "};", "DE_TITLE");
const NF = JSON.parse(src.match(/const NF = (\{.*\});/)[1]), PV = JSON.parse(src.match(/const PV = (\{.*\});/)[1]);
const NF_ONLY = new Set(JSON.parse(src.match(/const NF_ONLY = new Set\((\[[\s\S]*?\])\);/)[1]));
const PV_ONLY = new Set(JSON.parse(src.match(/const PV_ONLY = new Set\((\[[\s\S]*?\])\);/)[1]));
const NAME = { cr: "Crunchyroll", nf: "Netflix", pv: "Prime Video" };

// Titel der Liste mit den Plattformen, auf denen die App sie anbietet, und unserem Link je Plattform
const titles = [...DATA, ...EXTRA].map(d => {
  const key = d[0], p = {};
  if (!NF_ONLY.has(key) && !PV_ONLY.has(key)) { const m = String(CR[key] || d[13] || "").match(/\b(G[A-Z0-9]{5,})\b/); p.cr = m ? m[1] : ""; }
  if (NF[key]) p.nf = String(NF[key]);
  if (PV[key]) p.pv = String(PV[key]).toLowerCase();
  const names = [key, d[12], DE_TITLE[key], ...key.split(" – ")].filter(Boolean);
  return { key, cr: d[12] || key, names, film: d[1] === "F", p };
});

// Welche Plattform ein Angebot ist und ob es im Abo läuft (kein Kauf, keine Leihe, keine Amazon-Zusatzkanäle)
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
const linkHit = (pl, o, id) => {
  if (!id) return false;
  const u = String(o.standardWebURL || "");
  if (pl === "cr") return false; // JustWatch verlinkt bei Crunchyroll nur einzelne Folgen (/watch/…), nie die Serie
  if (pl === "nf") { const m = u.match(/netflix\.com\/(?:[a-z-]+\/)?title\/(\d+)/i); return !!m && m[1] === id; }
  if (pl === "pv") return u.toLowerCase().includes(id);
  return false;
};
const norm = s => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();

// JustWatch: öffentliche GraphQL-Schnittstelle, die auch justwatch.com selbst benutzt. Ehrliche Kennung, ruhiges Tempo.
const API = process.env.JW_API || "https://apis.justwatch.com/graphql";
const UA = "anime-bestenliste-verfuegbarkeit/1.0 (+https://github.com/nlaupp02/anime-bestenliste)";
const F = `id objectType content(country: $c, language: $l) { title originalTitle originalReleaseYear } offers(country: $c, platform: WEB) { monetizationType standardWebURL package { packageId clearName } }`;
const FRAG = `fragment M on Movie { ${F} } fragment S on Show { ${F} }`, V = { c: "DE", l: "de" };
const sleep = ms => process.env.SCHNELL ? Promise.resolve() : new Promise(r => setTimeout(r, ms));
let calls = 0, fails = 0, lastErr = "";
async function gql(query, variables) {
  for (let i = 0; i < 4; i++) {
    calls++;
    try {
      // Höchstens 20 Sekunden pro Anfrage: Ohne Grenze kann eine hängende Antwort den ganzen Lauf blockieren
      const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json", "user-agent": UA }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(20000) });
      if (r.status === 429 || r.status >= 500) { lastErr = "HTTP " + r.status; await sleep(4000 * (i + 1)); continue; }
      const j = await r.json();
      if (!r.ok || (j.errors && !j.data)) { lastErr = "HTTP " + r.status + " " + JSON.stringify(j.errors || j).slice(0, 300); break; }
      return j.data;
    } catch (e) { lastErr = String(e && e.message || e); await sleep(3000 * (i + 1)); }
  }
  fails++; return null;
}
const search = async q => {
  const d = await gql(`query($q: String!, $c: Country!, $l: Language!) { popularTitles(country: $c, first: 6, filter: { searchQuery: $q }) { edges { node { ...M ...S } } } } ${FRAG}`, { q, ...V });
  return d && d.popularTitles ? d.popularTitles.edges.map(e => e.node).filter(n => n && n.id) : null;
};
const byIds = async ids => {
  const d = await gql(`query($c: Country!, $l: Language!) { ${ids.map((id, i) => `n${i}: node(id: ${JSON.stringify(id)}) { ...M ...S }`).join(" ")} } ${FRAG}`, V);
  if (!d) return null;
  const out = {}; ids.forEach((id, i) => { if (d["n" + i]) out[id] = d["n" + i]; }); return out;
};

(async () => {
  const arg = process.argv[2] || "", limit = /^\d+$/.test(arg) ? +arg : 0;
  const list = limit ? titles.slice(0, limit) : titles;
  const want = { cr: 0, nf: 0, pv: 0, crOhneId: 0 };
  for (const t of list) for (const [pl, id] of Object.entries(t.p)) { want[pl]++; if (!id) want.crOhneId++; }
  if (arg === "offline") { console.log(list.length + " Titel, Plattformen:", want); return; }

  let ids = {}; try { ids = JSON.parse(fs.readFileSync(IDS_FILE, "utf8")); } catch (e) {}
  const node = {}; // Titel → JustWatch-Eintrag
  // Zeitgrenze für den ganzen Lauf: Antwortet JustWatch sehr langsam, wird nach 30 Minuten nicht weiter gefragt, damit
  // das Ergebnis und die gemerkten Zuordnungen trotzdem gespeichert werden (die übrigen Titel kommen beim nächsten Lauf dran).
  const T0 = Date.now(), BUDGET = (process.env.BUDGET_MIN !== undefined ? +process.env.BUDGET_MIN : 30) * 60e3, offen = [];
  const late = () => Date.now() - T0 > BUDGET;
  let done = 0;

  // 1. Bekannte Zuordnungen in Gruppen zu 25 abfragen
  const known = list.filter(t => ids[t.key]);
  for (let i = 0; i < known.length; i += 25) {
    if (late()) break;
    const part = known.slice(i, i + 25), res = await byIds(part.map(t => ids[t.key]));
    if (res) for (const t of part) if (res[ids[t.key]]) node[t.key] = { n: res[ids[t.key]], how: "id" };
    await sleep(700);
  }
  // 2. Übrige Titel suchen (deutscher und englischer Name); sicher zugeordnet nur über unseren Link
  for (const t of list) {
    if (node[t.key]) continue;
    if (late()) { offen.push(t.key); continue; }
    if (++done % 100 === 0) console.log(`… ${done} Titel gesucht, ${calls} Anfragen, ${fails} ohne Antwort`);
    const cands = [];
    for (const q of [...new Set([t.key, t.cr])]) { const r = await search(q); if (r) cands.push(...r); await sleep(450); }
    const sure = cands.find(n => (n.offers || []).some(o => { const pl = platOf(o); return pl && t.p[pl] !== undefined && linkHit(pl, o, t.p[pl]); }));
    if (sure) { node[t.key] = { n: sure, how: "link" }; ids[t.key] = sure.id; continue; }
    // Sonst über den Namen: gleicher Name (deutsch, englisch oder Originaltitel) und gleiche Art (Serie/Film).
    // Kommt dabei kein gleicher Name vor, zählt ein Name, der so anfängt (z. B. „Code Geass“ → „Code Geass: Lelouch …“),
    // aber nur mit einem Angebot auf einer unserer Plattformen.
    const ns = t.names.map(norm).filter(x => x.length > 1), type = t.film ? "MOVIE" : "SHOW";
    const tn = n => n.content ? [norm(n.content.title), norm(n.content.originalTitle)] : [];
    const onOurs = n => (n.offers || []).some(o => { const pl = platOf(o); return pl && t.p[pl] !== undefined; });
    const uniq = [...new Map(cands.filter(n => n.objectType === type).map(n => [n.id, n])).values()];
    const exact = uniq.filter(n => tn(n).some(x => ns.includes(x)));
    const pre = uniq.filter(n => onOurs(n) && tn(n).some(x => ns.some(v => x.startsWith(v + " "))));
    const hit = exact.find(onOurs) || (exact.length === 1 ? exact[0] : null) || pre[0];
    if (hit) { node[t.key] = { n: hit, how: exact.includes(hit) ? "titel" : "anfang" }; if (onOurs(hit)) ids[t.key] = hit.id; }
  }

  // 3. Auswerten
  const weg = [], link = [], ohne = [];
  for (const t of list) {
    const x = node[t.key];
    if (offen.includes(t.key)) continue;
    if (!x) { ohne.push(t.key); continue; }
    const offers = (x.n.offers || []).map(o => ({ o, pl: platOf(o) })).filter(y => y.pl);
    for (const [pl, id] of Object.entries(t.p)) {
      const on = offers.filter(y => y.pl === pl);
      if (!on.length) {
        // Nur über den Namen gefunden und gar keine Plattform passt: zu unsicher, nicht melden
        if (x.how === "anfang" && !Object.keys(t.p).some(q => offers.some(y => y.pl === q))) { ohne.push(t.key); break; }
        weg.push({ k: t.key, p: pl, grund: `bei JustWatch kein ${NAME[pl]}-Angebot im Abo mehr` + (x.how === "titel" && !ids[t.key] ? " (nur über den Namen zugeordnet)" : "") });
      } else if (id && pl !== "cr" && !on.some(y => linkHit(pl, y.o, id))) {
        link.push({ k: t.key, p: pl, grund: `${NAME[pl]} hat den Titel, aber unter einem anderen Link: ${on[0].o.standardWebURL}` });
      }
    }
  }

  const tooMany = (calls && fails / calls > 0.2) || offen.length > list.length * 0.2;
  const out = {
    stand: new Date().toISOString().slice(0, 10),
    geprueft: list.length - offen.length, zugeordnet: list.length - offen.length - ohne.length,
    weg, link, ohne, offen: offen.length,
    fehler: !tooMany ? "" : offen.length > list.length * 0.2 ? `JustWatch hat zu langsam geantwortet: ${offen.length} Titel nicht geprüft (${fails} von ${calls} Anfragen ohne Antwort${lastErr ? ", zuletzt: " + lastErr : ""})` : `JustWatch hat ${fails} von ${calls} Anfragen nicht beantwortet (zuletzt: ${lastErr})`
  };
  if (!limit) fs.writeFileSync(IDS_FILE, JSON.stringify(Object.fromEntries(Object.entries(ids).sort((a, b) => a[0].localeCompare(b[0]))), null, 0).replace(/,"/g, ',\n"') + "\n");
  // Ein abgebrochener Lauf überschreibt das letzte gute Ergebnis nicht, nur den Fehler
  if (tooMany) { let old = {}; try { old = JSON.parse(fs.readFileSync(OUT, "utf8")); } catch (e) {} out.weg = old.weg || []; out.link = old.link || []; out.ohne = old.ohne || []; out.stand = old.stand || out.stand; }
  if (!limit) fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + "\n");
  console.log(`Nicht geprüft (Zeitgrenze): ${offen.length}`);
  console.log(`Geprüft: ${out.geprueft}, zugeordnet: ${out.zugeordnet}, weg: ${weg.length}, anderer Link: ${link.length}, ohne Zuordnung: ${ohne.length}, Anfragen: ${calls}, Fehler: ${fails}`);
  for (const w of weg) console.log("WEG  ", w.k, "–", w.grund);
  for (const w of link) console.log("LINK ", w.k, "–", w.grund);
  if (process.env.ZEIGE_OHNE) console.log("OHNE ", ohne.join(" | "));
  if (out.fehler) { console.log("FEHLER", out.fehler); process.exitCode = 1; }
})();
