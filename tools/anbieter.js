// Katalog-Abfrage (nur auf Anfrage, ohne KI): Welche Animes haben Disney+ und ADN (Animation Digital Network) in Deutschland?
// Fragt JustWatch Deutschland nach dem ganzen Angebot beider Anbieter und schreibt anbieter.json:
// je Titel Name, Jahr, Art, Genres, IMDb-Wertung, alle Abo-Angebote in Deutschland mit Link zur Titelseite und (wo JustWatch sie nennt) Tonsprachen.
// Es ändert nichts an der App. Claude sieht das Ergebnis durch, bevor Titel in die Liste kommen.
//
// Aufruf im Repo-Ordner: node tools/anbieter.js
// Nur Node 20, keine Pakete nötig.
const fs = require("fs"), path = require("path");
const OUT = path.join(__dirname, "..", "anbieter.json");
// JustWatch: öffentliche GraphQL-Schnittstelle, die auch justwatch.com selbst benutzt. Ehrliche Kennung, ruhiges Tempo.
const API = process.env.JW_API || "https://apis.justwatch.com/graphql";
const UA = "anime-bestenliste-anbieter/1.0 (+https://github.com/nlaupp02/anime-bestenliste)";
const V = { c: "DE", l: "de" };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let calls = 0; const errs = [];
async function gql(query, variables, quiet) {
  for (let i = 0; i < 4; i++) {
    calls++;
    try {
      const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json", "user-agent": UA }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(25000) });
      if (r.status === 429 || r.status >= 500) { await sleep(4000 * (i + 1)); continue; }
      const j = await r.json();
      if (!r.ok || j.errors) { if (!quiet) errs.push("HTTP " + r.status + " " + JSON.stringify(j.errors || j).slice(0, 400)); return { err: JSON.stringify(j.errors || j).slice(0, 400), data: j.data || null }; }
      return { data: j.data };
    } catch (e) { await sleep(3000 * (i + 1)); if (i === 3 && !quiet) errs.push(String(e && e.message || e)); }
  }
  return { err: "keine Antwort", data: null };
}

(async () => {
  // 1. Anbieter in Deutschland: Kürzel von Disney+ und ADN heraussuchen (ohne die Zusatzkanäle bei Amazon)
  // mit Zusatzkanälen fragen (sonst fehlen bei JustWatch manche Anbieter in der Liste), sonst ohne
  let pk = await gql(`query($c: Country!) { packages(country: $c, platform: WEB, includeAddons: true) { packageId clearName shortName technicalName } }`, { c: "DE" }, true);
  if (!pk.data || !pk.data.packages) pk = await gql(`query($c: Country!) { packages(country: $c, platform: WEB) { packageId clearName shortName technicalName } }`, { c: "DE" });
  if (!pk.data || !pk.data.packages) pk = await gql(`query($c: Country!) { packages(country: $c, platform: WEB) { packageId clearName shortName } }`, { c: "DE" });
  const all = (pk.data && pk.data.packages) || [];
  const pick = re => all.filter(p => re.test(p.clearName || "") && !/channel|kanal/i.test(p.clearName || ""));
  const P = { dp: pick(/^disney\s*(plus|\+)$/i), adn: pick(/anim\w* digital network|^adn$/i) };
  // Steht ADN nicht in der Anbieterliste, das Kürzel probieren, unter dem JustWatch ADN führt
  if (!P.adn.length) P.adn = [{ packageId: 0, clearName: "ADN (Kürzel direkt)", shortName: "adn" }];
  console.log("Anbieter gesamt:", all.length, "· Disney+:", JSON.stringify(P.dp), "· ADN:", JSON.stringify(P.adn));
  console.log("Anime-nahe Anbieter:", all.filter(p => /anim|adn|crunchyroll|aniverse|akiba|disney|netflix|prime video$/i.test(p.clearName || "")).map(p => p.clearName + "=" + p.shortName).join(" | "));

  // 2. Welche Zusatzfelder kennt die Schnittstelle? Einzeln probieren, damit ein unbekanntes Feld nicht die ganze Abfrage kippt.
  const probe = async (where, field) => {
    const q = where === "offer"
      ? `query($c: Country!, $l: Language!) { popularTitles(country: $c, first: 1) { edges { node { id offers(country: $c, platform: WEB) { ${field} } } } } }`
      : where === "content"
        ? `query($c: Country!, $l: Language!) { popularTitles(country: $c, first: 1) { edges { node { id content(country: $c, language: $l) { ${field} } } } } }`
        : `query($c: Country!, $l: Language!) { popularTitles(country: $c, first: 1) { edges { node { id ${field} } } } }`;
    const r = await gql(q, V, true); return !r.err;
  };
  const offerOpt = [], contentOpt = [], nodeOpt = [];
  for (const f of ["audioLanguages", "subtitleLanguages", "elementCount", "presentationType", "availableTo"]) if (await probe("offer", f)) offerOpt.push(f);
  for (const f of ["originalTitle", "originalReleaseYear", "runtime", "productionCountries", "genres { shortName }", "scoring { imdbScore imdbVotes }", "externalIds { imdbId }", "ageCertification"]) if (await probe("content", f)) contentOpt.push(f);
  for (const f of ["... on Show { totalSeasonCount }"]) if (await probe("node", f)) nodeOpt.push(f);
  console.log("Felder: Angebot", offerOpt.join(","), "· Inhalt", contentOpt.join(","), "· Titel", nodeOpt.join(","));

  const Q = `query($c: Country!, $l: Language!, $n: Int!, $after: String, $f: TitleFilter) {
    popularTitles(country: $c, first: $n, after: $after, filter: $f) { totalCount pageInfo { hasNextPage endCursor }
      edges { node { id objectType ${nodeOpt.join(" ")}
        content(country: $c, language: $l) { title ${contentOpt.join(" ")} }
        offers(country: $c, platform: WEB) { monetizationType standardWebURL ${offerOpt.join(" ")} package { packageId clearName shortName } }
      } } } }`;
  const list = async (name, filter) => {
    const out = []; let after = null, total = 0;
    for (let page = 0; page < 40; page++) {
      const r = await gql(Q, { ...V, n: 40, after, f: filter });
      const pt = r.data && r.data.popularTitles; if (!pt) { console.log(name, "Abbruch:", r.err); break; }
      total = pt.totalCount; pt.edges.forEach(e => e && e.node && out.push(e.node));
      if (!pt.pageInfo.hasNextPage) break; after = pt.pageInfo.endCursor; await sleep(700);
    }
    console.log(name, "· laut JustWatch", total, "· geholt", out.length);
    return out;
  };
  const slim = n => { const c = n.content || {}; return {
    id: n.id, typ: n.objectType === "MOVIE" ? "F" : "S", titel: c.title, original: c.originalTitle || "", jahr: c.originalReleaseYear || 0, staffeln: n.totalSeasonCount || 0, min: c.runtime || 0,
    genres: (c.genres || []).map(g => g.shortName), laender: c.productionCountries || [], imdb: c.scoring ? c.scoring.imdbScore : null, votes: c.scoring ? c.scoring.imdbVotes : null, imdbId: c.externalIds ? c.externalIds.imdbId : "", fsk: c.ageCertification || "",
    // nur Abo-Angebote (FLATRATE / mit Werbung), je Anbieter eines
    angebote: (n.offers || []).filter(o => /FLATRATE|ADS|FREE/.test(o.monetizationType || "")).map(o => ({ p: o.package ? o.package.clearName : "", k: o.package ? o.package.shortName : "", art: o.monetizationType, url: o.standardWebURL || "", audio: o.audioLanguages || undefined, ut: o.subtitleLanguages || undefined, n: o.elementCount || undefined, bis: o.availableTo || undefined }))
      .filter((o, i, a) => a.findIndex(x => x.p === o.p && x.url === o.url) === i)
  }; };

  const res = { stand: new Date().toISOString().slice(0, 10), quelle: "JustWatch Deutschland", pakete: { dp: P.dp, adn: P.adn }, dp: [], adn: [], fehler: [] };
  const sn = a => a.map(p => p.shortName).filter(Boolean);
  // Disney+: nur Animation aus Japan (sonst käme der ganze Disney-Katalog); zur Sicherheit zusätzlich alles, was JustWatch dort als Animation aus China oder Korea führt
  if (sn(P.dp).length) for (const land of ["JP", "CN", "KR"]) { const L = await list("Disney+ Animation " + land, { packages: sn(P.dp), genres: ["ani"], productionCountries: [land] }); L.map(slim).forEach(x => { if (!res.dp.some(y => y.id === x.id)) res.dp.push(x); }); }
  // ADN: der ganze Katalog (ADN zeigt fast nur Anime; französische Trickserien werden später über das Land aussortiert)
  if (sn(P.adn).length) (await list("ADN", { packages: sn(P.adn) })).map(slim).forEach(x => { if (x.angebote.some(a => /anim\w* digital network|^adn/i.test(a.p) || a.k === "adn")) res.adn.push(x); });
  res.fehler = errs.slice(0, 20);
  fs.writeFileSync(OUT, JSON.stringify(res));
  console.log("Disney+:", res.dp.length, "Titel · ADN:", res.adn.length, "Titel · Abfragen:", calls, "· Fehler:", errs.length);
  if (errs.length) console.log(errs.slice(0, 5).join("\n"));
})();
