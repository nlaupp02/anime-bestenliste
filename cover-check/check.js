// Einmalige Cover-Prüfung – läuft nur auf dem Zweig cover-check in GitHub Actions, ändert die App nicht.
// Stufe 1 (ohne pick.json): alle Cover laden, Größe/Schärfe messen, Übersichtsbögen mit Nummern.
// Stufe 2 (mit pick.json = Liste von Titeln): Alternativen von MyAnimeList (Jikan) und Kitsu nebeneinander zeigen.
const fs = require("fs"), path = require("path"), sharp = require("sharp");
const ROOT = path.join(__dirname, ".."), OUT = path.join(__dirname, "out");
fs.mkdirSync(OUT, { recursive: true });
const covers = JSON.parse(fs.readFileSync(path.join(ROOT, "covers.json"), "utf8"));
const src = fs.readFileSync(path.join(ROOT, "src/index.html"), "utf8");
const objAt = name => { const a = src.indexOf(`const ${name} = {`); const s = src.indexOf("{", a); const e = src.indexOf("};", s); return src.slice(s, e + 1); };
const over = {}; for (const m of objAt("COVER_URL").matchAll(/^\s*"((?:[^"\\]|\\.)+)":\s*"(https:[^"]+)"/gm)) over[JSON.parse('"' + m[1] + '"')] = m[2];
let mal = {}; try { mal = JSON.parse(objAt("COVER_MAL")); } catch (e) { console.log("COVER_MAL nicht lesbar:", e.message); }
const titles = [...new Set([...Object.keys(covers), ...Object.keys(over), ...Object.keys(mal)])].sort((a, b) => a.localeCompare(b, "de"));
const coverOf = t => over[t] || covers[t] || mal[t];
const bigOf = u => u.includes("/cover/medium/") ? u.replace("/cover/medium/", "/cover/large/")
  : /^https:\/\/cdn\.myanimelist\.net\/images\/anime\/\d+\/\d+\.jpg$/.test(u) ? u.replace(/\.jpg$/, "l.jpg") : "";
const aidOf = u => (u.match(/anilistcdn\/media\/anime\/cover\/\w+\/(?:[a-z]+)?(\d+)-/) || [])[1];
const UA = { "User-Agent": "anime-bestenliste cover-check (github.com/nlaupp02/anime-bestenliste)" };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const FETCH = global.TEST_FETCH || ((u, o = {}) => fetch(u, { ...o, signal: AbortSignal.timeout(20000) }));
async function get(u, tries = 4) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await FETCH(u, { headers: UA });
      if (r.status === 429) { last = new Error("HTTP 429"); await sleep(4000 * (i + 1)); continue; }
      if (!r.ok) throw new Error("HTTP " + r.status);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) { last = e; if (/HTTP 404/.test(e.message)) break; await sleep(1500); }
  }
  throw last;
}
const getJson = async u => JSON.parse((await get(u)).toString());
async function measure(buf) {
  const m = await sharp(buf).metadata();
  const g = sharp(buf).resize(300, 424, { fit: "cover" }).greyscale();
  const st = await g.clone().stats();
  const { data } = await g.clone().convolve({ width: 3, height: 3, kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0], scale: 1, offset: 128 }).raw().toBuffer({ resolveWithObject: true });
  let s = 0, s2 = 0; for (const v of data) { s += v; s2 += v * v; } const n = data.length;
  return { w: m.width, h: m.height, kb: Math.round(buf.length / 1024), sharp: Math.round(s2 / n - (s / n) ** 2), contrast: Math.round(st.channels[0].stdev) };
}
async function pool(list, n, fn) { let i = 0; const out = []; await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k], k); } })); return out; }
const xml = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const label = (lines, w, h, colors) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#0d0d12"/>${lines.map((l, i) => `<text x="4" y="${15 + i * 16}" font-family="DejaVu Sans" font-size="${i ? 12 : 13}" fill="${(colors && colors[i]) || (i ? "#aaa" : "#fff")}">${xml(l)}</text>`).join("")}</svg>`);
const thumb = (buf, w, h) => sharp(buf).resize(w, h, { fit: "cover" }).toBuffer();
const short = (t, n) => t.length > n ? t.slice(0, n - 1) + "…" : t;

// MyAnimeList-Bilder eines Titels: erst Jikan, sonst die Bilderseite von MyAnimeList selbst, sonst Shikimori
async function malPics(id, t) {
  const BR = { "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36", "Accept": "text/html,application/json", "Accept-Language": "en" };
  try {
    const r = await FETCH(`https://api.jikan.moe/v4/anime/${id}/pictures`, { headers: UA });
    if (r.ok) { const js = await r.json(); const out = (js.data || []).map(p => p.jpg && p.jpg.image_url).filter(Boolean); if (out.length) return out; }
    else console.log("Jikan", t, r.status);
  } catch (e) { console.log("Jikan", t, e.message, e.cause && (e.cause.code || e.cause.message)); }
  try {
    const r = await FETCH(`https://myanimelist.net/anime/${id}/_/pics`, { headers: BR });
    if (r.ok) { const h = await r.text(); const out = [...new Set([...h.matchAll(/https:\/\/cdn\.myanimelist\.net\/images\/anime\/\d+\/\d+l?\.jpg/g)].map(m => m[0].replace(/l\.jpg$/, ".jpg")))]; if (out.length) return out; console.log("MAL-Seite ohne Bilder", t, h.length); }
    else console.log("MAL-Seite", t, r.status);
  } catch (e) { console.log("MAL-Seite", t, e.message, e.cause && (e.cause.code || e.cause.message)); }
  try {
    const r = await FETCH(`https://shikimori.one/api/animes/${id}`, { headers: BR });
    if (r.ok) { const js = await r.json(); if (js.image && js.image.original) return ["SHIKI:https://shikimori.one" + js.image.original.split("?")[0]]; }
    else console.log("Shikimori", t, r.status);
  } catch (e) { console.log("Shikimori", t, e.message); }
  return [];
}

async function stage1() {
  const rep = await pool(titles, 6, async (t, k) => {
    const u = coverOf(t), r = { n: k + 1, t, u, big: bigOf(u) || u, from: over[t] ? "COVER_URL" : covers[t] ? "covers.json" : "COVER_MAL" };
    r.aid = aidOf(u) || null;
    try { const b = await get(r.big); Object.assign(r, await measure(b)); r.buf = b; }
    catch (e) { r.err = String(e.message || e); if (r.big !== u) { try { const b = await get(u); Object.assign(r, await measure(b), { fallback: true }); r.buf = b; } catch (e2) {} } }
    return r;
  });
  // AniList: MAL-Nummer je Titel (für Stufe 2)
  const ids = [...new Set(rep.map(r => r.aid).filter(Boolean))].map(Number), meta = {};
  for (let i = 0; i < ids.length; i += 50) {
    const q = `query{Page(perPage:50){media(id_in:[${ids.slice(i, i + 50)}],type:ANIME){id idMal coverImage{extraLarge}}}}`;
    try {
      const r = await FETCH("https://graphql.anilist.co", { method: "POST", headers: { ...UA, "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ query: q }) });
      const js = await r.json(); (js.data ? js.data.Page.media : []).forEach(x => { meta[x.id] = x; });
    } catch (e) { console.log("AniList:", e.message); }
    await sleep(2500);
  }
  rep.forEach(r => { const x = r.aid && meta[r.aid]; if (x) { r.idMal = x.idMal; r.xl = x.coverImage && x.coverImage.extraLarge; } });
  // Übersichtsbögen: 8 × 5 Cover je Bogen
  const TW = 150, TH = 212, LH = 36, C = 8, R = 5;
  for (let s = 0; s < rep.length; s += C * R) {
    const part = rep.slice(s, s + C * R), comp = [];
    for (let i = 0; i < part.length; i++) {
      const r = part[i], x = (i % C) * (TW + 6), y = Math.floor(i / C) * (TH + LH + 6);
      if (r.buf) comp.push({ input: await thumb(r.buf, TW, TH), left: x, top: y });
      const weak = r.err || r.w < 400;
      comp.push({ input: label([`#${r.n} ${r.w || "?"}px s${r.sharp ?? "-"}`, short(r.t, 22)], TW, LH, [weak ? "#ff6b6b" : "#fff"]), left: x, top: y + TH });
    }
    const W = C * (TW + 6), H = Math.ceil(part.length / C) * (TH + LH + 6);
    await sharp({ create: { width: W, height: H, channels: 3, background: "#000" } }).composite(comp).jpeg({ quality: 80 }).toFile(path.join(OUT, `alle-${String(s / (C * R) + 1).padStart(2, "0")}.jpg`));
  }
  fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(rep.map(({ buf, ...r }) => r), null, 1));
  const hist = {}; rep.forEach(r => { const k = r.err && !r.w ? "Fehler" : r.w >= 400 ? "≥400" : r.w >= 300 ? "300-399" : "<300"; hist[k] = (hist[k] || 0) + 1; });
  console.log("Titel:", rep.length, "Breiten:", JSON.stringify(hist));
}

async function stage2(pick) {
  const prev = JSON.parse(fs.readFileSync(path.join(OUT, "report.json"), "utf8")), byT = {}; prev.forEach(r => { byT[r.t] = r; });
  for (const f of fs.readdirSync(OUT)) if (/^alt-\d+\.jpg$/.test(f)) fs.unlinkSync(path.join(OUT, f));
  const res = [];
  for (const pk of pick) {
    const t = typeof pk === "string" ? pk : pk.t, r = byT[t]; if (!r) { console.log("Unbekannt:", t); continue; }
    const idMal = (pk && pk.mal) || r.idMal;
    const alts = [{ id: "A", src: "jetzt", url: r.big, small: r.u }];
    ((pk && pk.urls) || []).forEach((u, i) => alts.push({ id: "X" + (i + 1), src: "extra", url: u }));
    if (idMal) {
      const pics = await malPics(idMal, t);
      pics.slice(0, 9).forEach((u, i) => u.startsWith("SHIKI:") ? alts.push({ id: "S", src: "Shikimori", url: u.slice(6) }) : alts.push({ id: "M" + (i + 1), src: "MAL", url: u.replace(/l?\.jpg$/, "l.jpg"), base: u.replace(/l?\.jpg$/, ".jpg") }));
      await sleep(1500);
    }
    if (idMal || r.aid) {
      try {
        const js = await getJson(`https://kitsu.app/api/edge/mappings?filter[externalSite]=${idMal ? "myanimelist" : "anilist"}/anime&filter[externalId]=${idMal || r.aid}&include=item`);
        const it = (js.included || [])[0], p = it && it.attributes && it.attributes.posterImage;
        if (p) alts.push({ id: "K", src: "Kitsu", url: p.original || p.large, large: p.large, kitsu: it.id });
      } catch (e) { console.log("Kitsu", t, e.message); }
      await sleep(400);
    }
    for (const a of alts) { try { a.buf = await get(a.url); Object.assign(a, await measure(a.buf)); } catch (e) { a.err = e.message; if (a.small) { try { a.buf = await get(a.small); Object.assign(a, await measure(a.buf)); } catch (e2) {} } } }
    res.push({ t, n: r.n, alts });
  }
  const TW = 200, TH = 283, LH = 20, HEAD = 22;
  for (let s = 0; s < res.length; s += 4) {
    const part = res.slice(s, s + 4), comp = [];
    const cols = Math.max(...part.map(p => p.alts.length)), W = cols * (TW + 6), RH = HEAD + TH + LH + 10;
    for (let i = 0; i < part.length; i++) {
      const p = part[i], y = i * RH;
      comp.push({ input: label([`#${p.n} ${p.t}`], W, HEAD, ["#ffd36b"]), left: 0, top: y });
      for (let j = 0; j < p.alts.length; j++) {
        const a = p.alts[j], x = j * (TW + 6);
        if (a.buf) comp.push({ input: await thumb(a.buf, TW, TH), left: x, top: y + HEAD });
        comp.push({ input: label([`${a.id} ${a.w ? a.w + "×" + a.h + " s" + a.sharp : a.err || "?"}`], TW, LH, [a.id === "A" ? "#ff9b9b" : "#fff"]), left: x, top: y + HEAD + TH });
      }
    }
    await sharp({ create: { width: W, height: part.length * RH, channels: 3, background: "#000" } }).composite(comp).jpeg({ quality: 82 }).toFile(path.join(OUT, `alt-${String(s / 4 + 1).padStart(2, "0")}.jpg`));
  }
  fs.writeFileSync(path.join(OUT, "alt.json"), JSON.stringify(res.map(p => ({ ...p, alts: p.alts.map(({ buf, ...a }) => a) })), null, 1));
  console.log("Alternativen für", res.length, "Titel");
}

// Stufe 3 (final.json): die ausgewählten neuen Cover und die bisherigen laden, prüfen und als Dateien ablegen (für die Vorschau)
async function stage3(fin) {
  const crypto = require("crypto"), dir = path.join(OUT, "img"); fs.mkdirSync(dir, { recursive: true });
  const res = {};
  for (const [t, f] of Object.entries(fin)) {
    const urls = [...new Set([f.old, f.u, bigOf(f.u)].filter(Boolean))];
    res[t] = {};
    for (const u of urls) {
      try {
        const b = await get(u), m = await measure(b), name = crypto.createHash("md5").update(u).digest("hex").slice(0, 12) + ".jpg";
        await sharp(b).resize({ width: Math.min(m.w, 700), withoutEnlargement: true }).jpeg({ quality: 88 }).toFile(path.join(dir, name));
        res[t][u] = { ok: true, file: name, ...m };
      } catch (e) { res[t][u] = { ok: false, err: String(e.message || e) }; }
      await sleep(250);
    }
  }
  fs.writeFileSync(path.join(OUT, "final-check.json"), JSON.stringify(res, null, 1));
  const bad = Object.entries(res).flatMap(([t, m]) => Object.entries(m).filter(([, v]) => !v.ok).map(([u, v]) => t + " " + u + " " + v.err));
  console.log("Geprüft:", Object.keys(res).length, "Fehler:", bad.length); bad.forEach(b => console.log("  ", b));
}

// JSON-Objekt ab Position i (Klammern zählen, Zeichenketten beachten)
function objFrom(h, i) {
  let d = 0, inS = false, esc = false;
  for (let k = i; k < h.length; k++) {
    const c = h[k];
    if (inS) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inS = false; continue; }
    if (c === '"') inS = true; else if (c === "{") d++; else if (c === "}") { d--; if (d === 0) return h.slice(i, k + 1); }
  }
  throw new Error("Objekt nicht vollständig");
}
// Stufe TR (trailer.json): jeden Trailer bei YouTube prüfen (oEmbed: 200 = abspielbar eingebettet, 401 = privat/Einbetten aus, 404 = gelöscht);
// für kaputte: aktuellen AniList-Trailer und YouTube-Suche als Ersatz, jeweils wieder geprüft, mit Vorschaubild
async function stageTr(list) {
  const dir = path.join(OUT, "tr"); fs.mkdirSync(dir, { recursive: true });
  const BR = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36", "Accept-Language": "de-DE,de;q=0.9,en;q=0.8" };
  const oe = async id => { try { const r = await FETCH(`https://www.youtube.com/oembed?url=${encodeURIComponent("https://www.youtube.com/watch?v=" + id)}&format=json`, { headers: BR }); if (r.ok) { const j = await r.json(); return { s: 200, title: j.title, ch: j.author_name }; } return { s: r.status }; } catch (e) { return { s: 0, err: e.message }; } };
  // Wiedergabe-Prüfung wie im eingebetteten Spieler: Watch-Seite lesen (playabilityStatus, playableInEmbed, Altersgrenze, Länder).
  // oEmbed allein reicht nicht: Videos mit Altersgrenze oder Ländersperre melden dort 200, spielen eingebettet in Deutschland aber nicht.
  const COOK = { ...BR, Cookie: "CONSENT=YES+cb; SOCS=CAI" };
  const pl = async id => {
    for (let i = 0; i < 3; i++) {
      try {
        const r = await FETCH(`https://www.youtube.com/watch?v=${id}&hl=de&gl=DE&has_verified=0`, { headers: COOK });
        if (r.status === 429) { await sleep(5000 * (i + 1)); continue; }
        const h = await r.text(); const a = h.indexOf("var ytInitialPlayerResponse = ");
        if (a < 0) return { pe: "keine Daten (" + r.status + ")" };
        const j = JSON.parse(objFrom(h, a + 30));
        const ps = j.playabilityStatus || {}, mf = (j.microformat || {}).playerMicroformatRenderer || {};
        const age = ps.status === "LOGIN_REQUIRED" || /age|Alter/i.test(ps.reason || "") || mf.isFamilySafe === false;
        const ac = mf.availableCountries, de = Array.isArray(ac) && ac.length ? ac.includes("DE") : null;
        return { ps: ps.status, emb: ps.playableInEmbed, age, de, why: ps.reason || "", len: mf.lengthSeconds, ch2: mf.ownerChannelName };
      } catch (e) { await sleep(2000); if (i === 2) return { pe: e.message }; }
    }
    return { pe: "429" };
  };
  const okv = r => r.s === 200 && r.ps === "OK" && r.emb !== false && !r.age && r.de !== false;
  let done = 0; const t0 = Date.now(), prog = [];
  const res = await pool(list, 6, async x => { const o = await oe(x.yt); const q = o.s === 200 ? await pl(x.yt) : {}; await sleep(100);
    const rr = { ...x, ...o, ...q }; prog.push(rr);
    if (++done % 50 === 0) { console.log("geprüft:", done, "/", list.length, Math.round((Date.now() - t0) / 1000) + " s", "Watch-Seite ohne Daten:", prog.filter(r => r.pe).length);
      fs.writeFileSync(path.join(OUT, "tr-all.json"), JSON.stringify(prog.map(r => [r.t, r.yt, r.s, r.ps || "", r.emb, r.age ? 1 : 0, r.de, r.pe || "", r.ch2 || ""]))); }
    return rr; });
  const unk = res.filter(r => r.s === 200 && r.pe), bad = res.filter(r => !okv(r) && !(r.s === 200 && r.pe)).slice(0, 80);
  console.log("ohne Daten (nicht geprüft):", unk.length);
  fs.writeFileSync(path.join(OUT, "tr-all.json"), JSON.stringify(res.map(r => [r.t, r.yt, r.s, r.ps || "", r.emb, r.age ? 1 : 0, r.de, r.pe || "", r.ch2 || ""])));
  console.log("Trailer:", res.length, "kaputt:", bad.length, JSON.stringify(bad.reduce((a, r) => (a[r.s] = (a[r.s] || 0) + 1, a), {})));
  // AniList: Titel und aktueller Trailer
  const ids = [...new Set(bad.map(r => r.aid).filter(Boolean))].map(Number), meta = {};
  for (let i = 0; i < ids.length; i += 50) {
    const q = `query{Page(perPage:50){media(id_in:[${ids.slice(i, i + 50)}],type:ANIME){id title{english romaji} trailer{id site} format}}}`;
    try { const r = await FETCH("https://graphql.anilist.co", { method: "POST", headers: { ...UA, "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ query: q }) }); const js = await r.json(); (js.data ? js.data.Page.media : []).forEach(m => { meta[m.id] = m; }); } catch (e) { console.log("AniList", e.message); }
    await sleep(2500);
  }
  for (const r of bad) {
    const m = r.aid && meta[r.aid]; r.cands = [];
    if (m) { r.en = m.title.english; r.ro = m.title.romaji; if (m.trailer && m.trailer.site === "youtube" && m.trailer.id !== r.yt) r.cands.push({ id: m.trailer.id, src: "AniList" }); }
    const q = (r.q || r.en || r.ro || r.t) + " trailer";
    try {
      const h = await (await FETCH(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&hl=de&gl=DE`, { headers: BR })).text();
      const i = h.indexOf("var ytInitialData = "); const js = JSON.parse(h.slice(i + 20, h.indexOf(";</script>", i)));
      const vids = []; JSON.stringify(js, (k, v) => { if (k === "videoRenderer" && v && v.videoId) vids.push(v); return v; });
      vids.slice(0, 6).forEach(v => r.cands.push({ id: v.videoId, src: "Suche", st: (v.title && v.title.runs || []).map(x => x.text).join(""), sch: (v.ownerText && v.ownerText.runs || [{}])[0].text, len: v.lengthText && v.lengthText.simpleText, views: v.viewCountText && v.viewCountText.simpleText }));
    } catch (e) { r.searchErr = e.message; }
    r.q2 = q;
    for (const c of r.cands) {
      Object.assign(c, await oe(c.id)); if (c.s === 200) Object.assign(c, await pl(c.id)); c.ok = okv(c);
      try { const b = await get(`https://i.ytimg.com/vi/${c.id}/mqdefault.jpg`); fs.writeFileSync(path.join(dir, c.id + ".jpg"), b); c.img = c.id + ".jpg"; } catch (e) {}
      await sleep(150);
    }
    await sleep(800);
  }
  fs.writeFileSync(path.join(OUT, "tr-result.json"), JSON.stringify({ all: res.map(({ cands, ...r }) => r).filter(r => okv(r)).length, bad }, null, 1));
  bad.forEach(r => console.log("  ", r.s, r.ps, r.emb, r.age ? "Alter" : "", r.de === false ? "nicht DE" : "", r.t, "|", r.cands.filter(c => c.ok).length, "Ersatz"));
}

// Stufe MISC (misc.json): Firebase-Dateien bei Google mit der npm-Fassung vergleichen; prüfen, ob Domains schon vergeben sind (DNS)
async function stageMisc(m) {
  const crypto = require("crypto"), dns = require("dns").promises, out = { files: {}, domains: {} };
  for (const [n, want] of Object.entries(m.files || {})) {
    try { const b = await get(`https://www.gstatic.com/firebasejs/${m.ver}/firebase-${n}.js`); const h = crypto.createHash("sha256").update(b).digest("hex"); out.files[n] = { same: h === want, gstatic: h, bytes: b.length }; }
    catch (e) { out.files[n] = { err: e.message }; }
  }
  for (const d of m.domains || []) {
    const r = {};
    try { r.ns = await dns.resolveNs(d); } catch (e) { r.ns = e.code; }
    try { r.a = await dns.resolve4(d); } catch (e) { r.a = e.code; }
    out.domains[d] = r;
  }
  fs.writeFileSync(path.join(OUT, "misc.json"), JSON.stringify(out, null, 1)); console.log(JSON.stringify(out));
}

const trFile = path.join(__dirname, "trailer.json"), miscFile = path.join(__dirname, "misc.json");
const pickFile = path.join(__dirname, "pick.json"), finFile = path.join(__dirname, "final.json");
(fs.existsSync(miscFile) ? stageMisc(JSON.parse(fs.readFileSync(miscFile, "utf8"))) : fs.existsSync(trFile) ? stageTr(JSON.parse(fs.readFileSync(trFile, "utf8"))) : fs.existsSync(finFile) ? stage3(JSON.parse(fs.readFileSync(finFile, "utf8"))) : fs.existsSync(pickFile) ? stage2(JSON.parse(fs.readFileSync(pickFile, "utf8"))) : stage1()).catch(e => { console.error(e); process.exit(1); });
