// Cover-Prüfung (V602), ohne KI: lädt für jeden Titel der Liste das Cover so, wie die App es zeigt – die normale Fassung und, wo es sie gibt,
// die große (die nimmt jedes Handy) – und meldet, was auffällt:
//   fehlt   der Titel hat gar keine Cover-Adresse
//   tot     die normale Fassung lädt nicht (kein Bild, Fehler vom Server)
//   gross   nur die große Fassung lädt nicht (die App fällt dann auf die normale zurück – unscharf auf dem iPhone)
//   klein   das beste ladbare Bild ist schmaler als 300 Pixel (auf dem iPhone unscharf)
//   form    kein Hochformat wie ein Plakat (breiter als 0,8 : 1 oder schmaler als 0,55 : 1) – wird in der App stark beschnitten
//   weg     Titel, die nicht mehr in der Liste sind, aber im Profil unter „Gesehen“ stehen bleiben (GONE): Cover fehlt oder lädt nicht
// Die Adressen kommen aus src/index.html, in derselben Reihenfolge wie in der App (coverOf): COVER_URL, sonst COVER0 (AniList), sonst COVER_MAL.
// Was ein einzelnes Gerät sich früher gemerkt hat (Speicher „cr-top100-covers-v2“), kann die Prüfung nicht sehen.
// Aufruf: node tools/cover-check.js   → cover-check.json   (läuft bei GitHub über .github/workflows/cover.yml; nur auf Anfrage)
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, ".."), s = fs.readFileSync(path.join(ROOT, "src", "index.html"), "utf8");
const grab = (name, re) => { const m = s.match(re); if (!m) throw new Error(name + " nicht gefunden"); return Function("return " + m[1])(); };
const titles = [];
for (const name of ["DATA", "EXTRA"]) {
  const a = s.indexOf("const " + name + " = ["), b = s.indexOf("\n];", a); if (a < 0 || b < 0) throw new Error(name + " nicht gefunden");
  Function("return " + s.slice(s.indexOf("[", a), b + 2))().forEach(d => { if (Array.isArray(d) && typeof d[0] === "string") titles.push(d[0]); });
}
const gone = []; { const a = s.indexOf("const GONE = ["), b = s.indexOf("\n];", a); if (a >= 0 && b >= 0) Function("return " + s.slice(s.indexOf("[", a), b + 2))().forEach(d => { if (Array.isArray(d) && typeof d[0] === "string") gone.push(d[0]); }); }
const GONE_COV = (() => { try { return grab("GONE_COV", /const GONE_COV = (\{.*?\});/s); } catch (e) { return {}; } })();
const COV_PRE = "https://s4.anilist.co/file/anilistcdn/media/anime/cover/";
const COVER0 = grab("COVER0", /const COVER0 = (\{.*?\});/s), COVER_URL = grab("COVER_URL", /const COVER_URL = (\{[\s\S]*?\n\});/), COVER_MAL = grab("COVER_MAL", /const COVER_MAL = (\{.*?\});/s);
const ID_MAL = (() => { try { return grab("ID_MAL", /const ID_MAL = (\{.*?\});/s); } catch (e) { return {}; } })();
const COVER_Q = (() => { try { return grab("COVER_Q", /const COVER_Q = (\{[\s\S]*?\n\});/); } catch (e) { return {}; } })();
const coverOf = k => { const u = COVER_URL[k] || (COVER0[k] ? COV_PRE + COVER0[k] : "") || COVER_MAL[k]; return u && u.startsWith("https://") ? u : ""; };
// wie bigOf in der App
const bigOf = u => /\/cover\/medium\/[bn]x\d/.test(u) ? u.replace("/cover/medium/", "/cover/large/")
  : /^https:\/\/cdn\.myanimelist\.net\/images\/anime\/\d+\/\d+\.jpg$/.test(u) ? u.replace(/\.jpg$/, "l.jpg") : "";

// Breite und Höhe aus den ersten Bytes (JPEG, PNG, WebP, GIF)
function size(b) {
  try {
    if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), t: "png" };
    if (b.length > 10 && b.slice(0, 3).toString() === "GIF") return { w: b.readUInt16LE(6), h: b.readUInt16LE(8), t: "gif" };
    if (b.length > 30 && b.slice(0, 4).toString() === "RIFF" && b.slice(8, 12).toString() === "WEBP") {
      const f = b.slice(12, 16).toString();
      if (f === "VP8 ") return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff, t: "webp" };
      if (f === "VP8L") { const n = b.readUInt32LE(21); return { w: (n & 0x3fff) + 1, h: ((n >> 14) & 0x3fff) + 1, t: "webp" }; }
      if (f === "VP8X") return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3), t: "webp" };
    }
    if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1];
        if (m === 0xff) { i++; continue; }
        if (m >= 0xd0 && m <= 0xd9) { i += 2; continue; }
        const len = b.readUInt16BE(i + 2);
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5), t: "jpg" };
        i += 2 + len;
      }
    }
  } catch (e) {}
  return null;
}
const wait = ms => new Promise(r => setTimeout(r, ms));
async function get(u) {
  let last = { st: 0, why: "Netz" };
  for (let k = 0; k < 4; k++) {
    if (k) await wait(1500 * k + Math.random() * 500);
    try {
      const ac = new AbortController(), t = setTimeout(() => ac.abort(), 25000);
      const r = await fetch(u, { signal: ac.signal, redirect: "follow", headers: { accept: "image/avif,image/webp,image/*,*/*;q=0.8" } });
      const ty = r.headers.get("content-type") || "";
      if (r.status !== 200) { clearTimeout(t); last = { st: r.status, why: "Status " + r.status }; try { await r.arrayBuffer(); } catch (e) {} if (r.status === 404 || r.status === 403 || r.status === 410) { if (k >= 1) return last; } continue; }
      const b = Buffer.from(await r.arrayBuffer()); clearTimeout(t);
      const d = size(b);
      if (!/^image\//.test(ty) && !d) { last = { st: 200, why: "kein Bild (" + (ty || "ohne Typ") + ")" }; continue; }
      if (!d) return { st: 200, bytes: b.length, why: "Größe nicht lesbar" };
      return { st: 200, bytes: b.length, w: d.w, h: d.h, ty: d.t };
    } catch (e) { last = { st: 0, why: e && e.name === "AbortError" ? "Zeit abgelaufen" : "Netz" }; }
  }
  return last;
}
// Vorschläge: für Titel ohne Cover, mit totem oder zu kleinem Cover nach einem besseren suchen – bei AniList (über die MyAnimeList-Nummer oder
// den Namen) und bei MyAnimeList (über Jikan). Jedes gefundene Bild wird geladen und gemessen. Eingetragen wird davon nichts von selbst.
async function api(u, body) {
  for (let k = 0; k < 3; k++) {
    if (k) await wait(2500 * k);
    try {
      const ac = new AbortController(), t = setTimeout(() => ac.abort(), 20000);
      const r = await fetch(u, body ? { method: "POST", signal: ac.signal, headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) } : { signal: ac.signal, headers: { accept: "application/vnd.api+json, application/json", "user-agent": "anime-bestenliste-cover-check (github.com/nlaupp02/anime-bestenliste)" } });
      clearTimeout(t);
      if (r.status === 200) return await r.json();
      console.log(`  Abfrage ${new URL(u).host}: Status ${r.status}`);
      if (r.status === 404) return null;
    } catch (e) { console.log(`  Abfrage ${new URL(u).host}: ${e && e.name === "AbortError" ? "Zeit abgelaufen" : "Netz"}`); }
  }
  return null;
}
async function suggest(k) {
  const out = [], mal = ID_MAL[k], q = COVER_Q[k] || k, F = "id idMal title{romaji english} coverImage{extraLarge large medium}";
  const ani = await api("https://graphql.anilist.co", mal
    ? { query: `query($m:Int){Media(idMal:$m,type:ANIME){${F}}}`, variables: { m: mal } }
    : { query: `query($q:String){Page(perPage:3){media(search:$q,type:ANIME){${F}}}}`, variables: { q } });
  const ms = ani && ani.data ? (ani.data.Media ? [ani.data.Media] : (ani.data.Page && ani.data.Page.media) || []) : [];
  for (const m of ms) for (const f of ["medium", "large", "extraLarge"]) {
    const u = m.coverImage && m.coverImage[f]; if (!u) continue;
    const r = await get(u); out.push({ quelle: "AniList " + f, titel: (m.title && (m.title.english || m.title.romaji)) || "", anilist: m.id, mal: m.idMal || null, u, w: r.w || 0, h: r.h || 0 }); await wait(60);
  }
  const malId = mal || (ms[0] && ms[0].idMal);
  if (malId) {
    await wait(800);
    const j = await api("https://api.jikan.moe/v4/anime/" + malId), im = j && j.data && j.data.images && j.data.images.jpg;
    if (im) for (const [f, u] of [["normal", im.image_url], ["groß", im.large_image_url]]) {
      if (!u) continue;
      const r = await get(u); out.push({ quelle: "MyAnimeList " + f, titel: j.data.title || "", mal: malId, u, w: r.w || 0, h: r.h || 0 }); await wait(300);
    }
  }
  // Kitsu (dritte Quelle, große Plakate): Suche nach dem Namen; nur Treffer, deren Name passt
  const names = [q, ...(ms[0] && ms[0].title ? [ms[0].title.english, ms[0].title.romaji] : [])].filter(Boolean), norm = x => String(x || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  await wait(400);
  const kj = await api("https://kitsu.io/api/edge/anime?page[limit]=5&filter[text]=" + encodeURIComponent(names[names.length - 1] || q));
  for (const a of (kj && kj.data) || []) {
    const at = a.attributes || {}, all = [at.canonicalTitle, ...Object.values(at.titles || {}), ...(at.abbreviatedTitles || [])].map(norm);
    if (!names.some(n => all.includes(norm(n)))) continue;
    const pi = at.posterImage || {};
    for (const f of ["medium", "large", "original"]) { const u = pi[f]; if (!u) continue; const r = await get(u); out.push({ quelle: "Kitsu " + f, titel: at.canonicalTitle || "", kitsu: a.id, u, w: r.w || 0, h: r.h || 0 }); await wait(200); }
    break;
  }
  return out;
}
(async () => {
  const jobs = [], res = {};
  titles.forEach(k => { const u = coverOf(k), b = u && bigOf(u); res[k] = { u, b }; if (u) jobs.push([k, "n", u]); if (b) jobs.push([k, "g", b]); });
  const gres = {}; gone.forEach(k => { const u = GONE_COV[k] || ""; gres[k] = { u }; if (u) jobs.push(["\u0000" + k, "n", u]); });
  // je Server nur wenige gleichzeitig (höflich bleiben)
  const byHost = {}; jobs.forEach(j => { const h = new URL(j[2]).host; (byHost[h] = byHost[h] || []).push(j); });
  let done = 0;
  await Promise.all(Object.keys(byHost).map(async h => {
    const q = byHost[h], n = /anilist/.test(h) ? 6 : 3; let i = 0;
    await Promise.all(Array.from({ length: n }, async () => { while (i < q.length) { const [k, w, u] = q[i++]; (k[0] === "\u0000" ? gres[k.slice(1)] : res[k])[w === "n" ? "rn" : "rg"] = await get(u); if (++done % 200 === 0) console.log(`${done} von ${jobs.length} …`); await wait(/anilist/.test(h) ? 40 : 250); } }));
  }));
  const out = { t: Math.floor(Date.now() / 1000), titel: titles.length, bilder: jobs.length, server: Object.fromEntries(Object.keys(byHost).map(h => [h, byHost[h].length])), fehlt: [], tot: [], gross: [], klein: [], form: [], weg: [], wegTitel: gone.length, ok: 0 };
  for (const k of titles) {
    const r = res[k];
    if (!r.u) { out.fehlt.push(k); continue; }
    const n = r.rn || {}, g = r.rg || null, okN = n.st === 200 && n.w, okG = g && g.st === 200 && g.w;
    if (!okN) { out.tot.push({ k, u: r.u, was: n.why || "Status " + n.st, gross: okG ? "die große Fassung lädt" : "" }); continue; }
    if (r.b && !okG) out.gross.push({ k, u: r.b, was: (g && (g.why || "Status " + g.st)) || "?" });
    const best = okG && g.w > n.w ? g : n, ar = best.w / best.h;
    if (best.w < 300) out.klein.push({ k, u: okG && g.w > n.w ? r.b : r.u, w: best.w, h: best.h });
    if (ar > 0.8 || ar < 0.55) out.form.push({ k, u: r.u, w: best.w, h: best.h, v: Math.round(ar * 100) / 100 });
    if (!(r.b && !okG) && best.w >= 300 && ar <= 0.8 && ar >= 0.55) out.ok++;
  }
  for (const k of gone) { const r = gres[k], n = r.rn || {}; if (!r.u) out.weg.push({ k, was: "kein Cover eingetragen" }); else if (!(n.st === 200 && n.w)) out.weg.push({ k, u: r.u, was: n.why || "Status " + n.st }); }
  // Kandidaten: Adressen aus tools/cover-kandidaten.json ({ "Titel": ["Adresse", …] }) laden und messen (auch die große Fassung, wie die App sie
  // bilden würde), bevor sie in die App kommen. Die Datei ist nur ein Merkzettel für die Prüfung, die App liest sie nicht.
  try {
    const kf = path.join(__dirname, "cover-kandidaten.json");
    if (fs.existsSync(kf)) {
      out.kandidaten = {};
      for (const [k, L] of Object.entries(JSON.parse(fs.readFileSync(kf, "utf8")))) {
        out.kandidaten[k] = [];
        for (const u of L) for (const v of [u, bigOf(u)].filter(Boolean)) { const r = await get(v); out.kandidaten[k].push({ u: v, w: r.w || 0, h: r.h || 0, was: r.w ? "" : r.why || "Status " + r.st }); await wait(300); }
      }
    }
  } catch (e) { console.log("Kandidaten: " + e.message); }
  out.vorschlag = {};
  for (const k of [...out.fehlt, ...out.tot.map(x => x.k), ...out.klein.map(x => x.k)].slice(0, 30)) { try { out.vorschlag[k] = await suggest(k); } catch (e) { out.vorschlag[k] = []; } }
  fs.writeFileSync(path.join(ROOT, "cover-check.json"), JSON.stringify(out, null, 1) + "\n");
  console.log(`Cover: ${out.titel} Titel, ${out.bilder} Bilder geladen – in Ordnung ${out.ok} · fehlt ${out.fehlt.length} · tot ${out.tot.length} · große Fassung fehlt ${out.gross.length} · klein ${out.klein.length} · Format ${out.form.length} · nicht mehr in der Liste: ${out.weg.length} von ${out.wegTitel} auffällig`);
  [["fehlt", out.fehlt.map(k => ({ k }))], ["tot", out.tot], ["gross", out.gross], ["klein", out.klein], ["form", out.form], ["weg", out.weg]].forEach(([n, L]) => L.slice(0, 40).forEach(x => console.log(`  ${n}: ${x.k}${x.u ? " · " + x.u : ""}${x.was ? " · " + x.was : ""}${x.w ? ` · ${x.w}×${x.h}` : ""}`)));
})().catch(e => { console.error(e); process.exit(1); });
