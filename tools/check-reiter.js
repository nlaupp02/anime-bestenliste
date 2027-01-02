// Prüfung „jeder Reiter zeigt nur, was zu ihm gehört – und überall stimmt, was gesehen und gemerkt ist“ (V602).
// Anlass: Wer im Profil bei „Gesehen“ stand und direkt zu Chats, News oder den Genre-Kacheln wechselte, hatte unten die Cover
// „Nicht mehr in der Liste“ aus dem Profil stehen. Ähnliches gab es früher schon (V548 Gemerkt-Cover über Gesehen, V580 Genre-Reihe in Chats).
// Zwei Dinge werden an jeder Stelle geprüft:
//   BEREICHE     Profil-Karte, Umschalter, Gemerkt-/Gesehen-Cover, „Nicht mehr in der Liste“, Genre-Reihe, Kacheln, Tipp des Tages, News,
//                Chats, Liste – sichtbar sein darf nur, was zum offenen Reiter gehört.
//   MARKIERUNGEN Karte, Knöpfe „Gesehen“/„Gemerkt“, Glocke, Haken in der Genre-Reihe, Tipp des Tages, Trailer-Fenster, die Listen im Profil
//                und ihre Zahlen – alles passt zum gespeicherten Stand.
// Und zwar: frisch geöffnet · von jeder Stelle direkt in jeden Reiter · nach allem, was in einem Reiter passieren kann (Titel-Fenster,
// merken, sehen, Haken weg, Änderung vom anderen Gerät, Trailer, Würfel, App im Hintergrund) · schnelles Tippen auf mehrere Reiter ·
// App wird im Hintergrund neu geladen · Suche. 4 Größen, als App und in Safari, dazu der Priscilla-Modus.
// Aufruf: NODE_PATH=/opt/npm-tools/node_modules node tools/check-reiter.js     (NUR=393-app für eine einzelne Kombination, KURZ=1 für den schnellen Lauf)
const { chromium, devices } = require(process.env.PLAYWRIGHT || "playwright");
const http = require("http"), fs = require("fs"), path = require("path"), zlib = require("zlib");
const ROOT = process.env.APP_ROOT || path.join(__dirname, ".."); // APP_ROOT: ein anderer Stand der App (z. B. zum Gegenprüfen mit der alten Fassung)
const png = (() => {
  const W = 46, H = 65, raw = Buffer.alloc((W * 3 + 1) * H, 90);
  for (let y = 0; y < H; y++) raw[y * (W * 3 + 1)] = 0;
  const tab = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tab[n] = c >>> 0; }
  const crc = b => { let c = 0xffffffff; for (const x of b) c = tab[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const ch = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch("IHDR", ih), ch("IDAT", zlib.deflateSync(raw)), ch("IEND", Buffer.alloc(0))]);
})();
const up = p => p.waitForFunction(() => window.__appUp === true && !document.getElementById("boot"), null, { timeout: 30000 });
// ---- BEREICHE: was ist sichtbar, was dürfte es sein ----
const SECT = () => {
  const names = ["prog", "pfSw", "pfSaved", "pfSeenH", "favg", "gbar", "gNew", "tiles", "dayTip", "baldBtn", "bald", "baldBar", "news", "newsSeg", "chats", "chatsBar", "tipRow", "list", "shelf", "goneBox", "cmp", "empty"]; // V632: Knopf, Seite und Leiste „Bald neu“
  const vis = id => { const c = document.getElementById(id); if (!c) return false; for (let x = c; x && x.nodeType === 1; x = x.parentElement) { if (x.hidden) return false; const cs = getComputedStyle(x); if (cs.display === "none" || cs.visibility === "hidden") return false; } return c.getBoundingClientRect().height > 0; };
  const v = state.view === "genres" ? (state.g2 ? "genre" : "tiles") : state.view === "seen" ? (pfAll ? "seenAll" : "pf") : state.view === "all" && baldView ? "bald" : state.view;
  const allow = { all: ["dayTip", "baldBtn", "list", "empty"], bald: ["bald", "baldBar"], tiles: ["tiles", "empty"], genre: ["gbar", "gNew", "list", "empty"], news: ["news", "newsSeg"], chats: ["chats", "chatsBar"], pf: ["prog", "pfSw", "pfSaved", "shelf", "goneBox", "tipRow", "empty"], seenAll: ["shelf", "goneBox", "list", "empty"], saved: ["cmp", "tipRow", "empty", "list"] }[v] || [];
  const on = names.filter(vis), bad = on.filter(n => !allow.includes(n));
  if (v === "pf") { const t = pfTabNow(); if (t === "sv" && (on.includes("shelf") || on.includes("goneBox"))) bad.push("Gesehen-Cover unter Gemerkt"); if (t === "seen" && on.includes("pfSaved")) bad.push("Gemerkt-Cover unter Gesehen"); }
  // Karten der Liste, die im Bild stehen, obwohl der Reiter keine Liste zeigt
  if (!on.includes("list")) { const n = [...document.querySelectorAll("#list > .card")].filter(c => c.offsetParent && c.getBoundingClientRect().height > 0).length; if (n) bad.push(n + " Karten der Liste sichtbar"); }
  return { v, on: on.join(" "), bad };
};
// ---- MARKIERUNGEN: stimmt jede Anzeige mit dem Stand überein ----
const AUDIT = () => {
  const bad = [], S = id => seen.has(id), V = id => saved.has(id), $1 = s => document.querySelector(s);
  const shown = e => { if (!e) return false; for (let x = e; x && x.nodeType === 1; x = x.parentElement) { if (x.hidden) return false; const cs = getComputedStyle(x); if (cs.display === "none" || cs.visibility === "hidden") return false; } return true; };
  const T = id => { const it = withGone.find(x => x.id === id); return "„" + (it ? it.title : id).slice(0, 34) + "“"; };
  const txt = b => (b.querySelector(".bt") || b).textContent.trim();
  // A: jede gefüllte Karte (Liste, Titel-Fenster, Würfel) – auch geparkte: sie werden beim Hinscrollen nicht neu gebaut
  document.querySelectorAll(".card").forEach(c => {
    const vb = c.querySelector(".foot .btn.seen[data-id]"); if (!vb) return;
    const id = vb.dataset.id, s = S(id), v = V(id), sb = c.querySelector(".foot .btn.save[data-id]"), wo = (c.closest("#shelfOne") ? "Titel-Fenster " : c.closest("#list") ? "Karte " : "Karte? ") + T(id);
    if (c.classList.contains("is-seen") !== s) bad.push(`${wo}: ${s ? "nicht als gesehen gezeichnet" : "als gesehen gezeichnet, ist es aber nicht"}`);
    if (vb.getAttribute("aria-pressed") !== String(s) || txt(vb) !== (s ? "Gesehen" : "Schon gesehen")) bad.push(`${wo}: Gesehen-Knopf zeigt „${txt(vb)}“ (${vb.getAttribute("aria-pressed")}), Stand: ${s ? "gesehen" : "nicht gesehen"}`);
    if (sb) { if (sb.hidden !== s) bad.push(`${wo}: Merken-Knopf ${sb.hidden ? "fehlt" : "steht da, obwohl gesehen"}`); if (!s && (sb.getAttribute("aria-pressed") !== String(v) || txt(sb) !== (v ? "Gemerkt" : "Merken"))) bad.push(`${wo}: Merken-Knopf zeigt „${txt(sb)}“ (${sb.getAttribute("aria-pressed")}), Stand: ${v ? "gemerkt" : "nicht gemerkt"}`); }
    const bl = c.querySelector(".foot .btn.bell"); if (bl && bl.hidden !== !s) bad.push(`${wo}: Glocke ${bl.hidden ? "fehlt, obwohl gesehen" : "steht da, obwohl nicht gesehen"}`);
  });
  const rom = it => !prisc || isRom(it), ids = (root, sel) => [...root.querySelectorAll(sel)].filter(li => !li.hidden).map(li => li.dataset.id || li.dataset.gone || li.dataset.open);
  const same = (a, b) => a.length === b.length && a.every(x => b.includes(x)), diff = (a, b) => a.filter(x => !b.includes(x)).map(T).slice(0, 4).join(", ");
  const noFilter = !state.q && activeKeys().every(k => state[k] === DEFAULTS[k]);
  // B: Listen, die nach der Markierung zusammengestellt sind
  if (state.view === "saved" && shown($1("#cmp"))) { const have = ids($1("#cmp"), "li[data-id]"), want = byMine.filter(it => V(it.id) && rom(it)).map(it => it.id); if (noFilter && !same(have, want)) bad.push(`Gemerkt (ganze Liste): zu viel [${diff(have, want)}], fehlt [${diff(want, have)}]`); have.forEach(id => { if (!V(id)) bad.push(`Gemerkt (ganze Liste): ${T(id)} steht da, ist aber nicht gemerkt`); }); }
  if (state.view === "seen") {
    const nSv = byMine.filter(it => V(it.id) && rom(it)).length, nSn = withGone.filter(it => S(it.id) && rom(it)).length;
    if (shown($1("#pfSw"))) { if ($1("#pfSwSv").textContent.trim() !== String(nSv)) bad.push(`Profil: Zahl bei Gemerkt ${$1("#pfSwSv").textContent} statt ${nSv}`); if ($1("#pfSwSeen").textContent.trim() !== String(nSn)) bad.push(`Profil: Zahl bei Gesehen ${$1("#pfSwSeen").textContent} statt ${nSn}`); }
    if (shown($1("#pfSeen")) && $1("#pfSeen").textContent.trim() !== String(seenCount())) bad.push(`Profil-Karte: Gesehen ${$1("#pfSeen").textContent} statt ${seenCount()}`);
    if (shown($1("#pfSvRow"))) { const have = ids($1("#pfSvRow"), "li[data-id]"), want = byMine.filter(it => V(it.id) && rom(it)).map(it => it.id); if (!same(have, want)) bad.push(`Profil, Reihe Gemerkt: zu viel [${diff(have, want)}], fehlt [${diff(want, have)}]`); }
    if (shown($1("#shelf"))) { const have = ids($1("#shelf"), "li[data-id]"), want = byMine.filter(it => S(it.id) && rom(it)).map(it => it.id); have.forEach(id => { if (!S(id)) bad.push(`Profil, Gesehen: ${T(id)} steht da, ist aber nicht gesehen`); }); if (noFilter && !same(have, want)) bad.push(`Profil, Gesehen: zu viel [${diff(have, want)}], fehlt [${diff(want, have)}]`); }
    if (shown($1("#goneBox"))) ids($1("#goneBox"), "li[data-gone]").forEach(id => { if (!S(id)) bad.push(`Profil, nicht mehr in der Liste: ${T(id)} steht da, ist aber nicht gesehen`); });
  }
  if ((state.view === "all" || (state.view === "genres" && state.g2)) && state.hideSeen) document.querySelectorAll("#list > .card:not([hidden])").forEach(c => { const b = c.querySelector(".btn.seen[data-id]") || {}; const id = (b.dataset || {}).id; if (id && S(id)) bad.push(`Liste (Gesehene ausgeblendet): ${T(id)} steht noch da`); });
  // C: Reihe „Neu dazugekommen“ im geöffneten Genre – Haken auf dem Cover
  if (shown($1("#gNew"))) $1("#gNewRow").querySelectorAll("li[data-id]").forEach(li => { if (li.classList.contains("sn") !== S(li.dataset.id)) bad.push(`Genre, Reihe „Neu dazugekommen“: ${T(li.dataset.id)} ${S(li.dataset.id) ? "ohne Haken, obwohl gesehen" : "mit Haken, obwohl nicht gesehen"}`); });
  // D: Tipp des Tages
  const dt = $1("#dayTip"); if (shown(dt) && dt.dataset.open) { const id = dt.dataset.open, sb = dt.querySelector(".btn.save"); if (S(id)) { if (sb) bad.push(`Tipp des Tages ${T(id)}: Merken-Knopf, obwohl gesehen`); } else if (!sb) bad.push(`Tipp des Tages ${T(id)}: Merken-Knopf fehlt`); else if (sb.getAttribute("aria-pressed") !== String(V(id)) || txt(sb) !== (V(id) ? "Gemerkt" : "Merken")) bad.push(`Tipp des Tages ${T(id)}: zeigt „${txt(sb)}“, Stand: ${V(id) ? "gemerkt" : "nicht gemerkt"}`); }
  // E: Trailer-Fenster
  if (typeof trOv !== "undefined" && trOv && !trOv.hidden) { const b = $1("#trAct .btn.seen, #trAct .btn.save"); if (b) { const id = b.dataset.id; if (S(id) !== b.classList.contains("seen")) bad.push(`Trailer-Fenster ${T(id)}: zeigt ${b.classList.contains("seen") ? "Gesehen" : "Merken"}, Stand: ${S(id) ? "gesehen" : "nicht gesehen"}`); else if (!S(id) && (b.getAttribute("aria-pressed") !== String(V(id)) || txt(b) !== (V(id) ? "Gemerkt" : "Merken"))) bad.push(`Trailer-Fenster ${T(id)}: zeigt „${txt(b)}“, Stand: ${V(id) ? "gemerkt" : "nicht gemerkt"}`); } }
  // F: News im Modus „Meine“ – nur eigene Titel (gemerkt, gesehen)
  if (state.view === "news" && shown($1("#news"))) { const mode = newsMode === "mine" || newsMode === "all" ? newsMode : airItems(newsOwn).length ? "mine" : "all"; if (mode === "mine") ids($1("#news"), ".nw-it[data-open], .nw-big[data-open]").forEach(id => { if (!S(id) && !V(id)) bad.push(`News (Meine): ${T(id)} steht da, ist aber weder gemerkt noch gesehen`); }); }
  return bad;
};
let fails = 0, total = 0;
async function run(w, h, mode) {
  const tag = `${w}-${mode}`, f0 = fails; let checks = 0;
  const KURZ = !!process.env.KURZ || (mode !== "app" && !process.env.VOLL) || (w !== 393 && !process.env.VOLL);
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0]).replace(/^\/+/, "") || "index.html"); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { "content-type": f.endsWith(".html") ? "text/html; charset=utf-8" : f.endsWith(".json") ? "application/json" : "application/octet-stream" }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const b = await chromium.launch(), errs = [];
  const bad = msg => { fails++; console.log(`  ✗ ${tag} · ${msg}`); };
  try {
    const ctx = await b.newContext({ ...devices["iPhone 13"], viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: "Europe/Berlin", locale: "de-DE" });
    await ctx.addInitScript(([app, pr]) => { Object.defineProperty(navigator, "standalone", { get: () => app }); if (pr) localStorage.setItem("cr-top100-priscilla", "true"); ["install-closed", "ach-info", "ach-re2", "chat-asked"].forEach(k => { try { localStorage.setItem("cr-top100-" + k, "true"); } catch (e) {} }); }, [mode !== "safari", mode === "P"]);
    const p = await ctx.newPage(); p.on("pageerror", e => errs.push(e.message));
    await p.route(/s4\.anilist\.co|cdn\.myanimelist\.net|media\.kitsu\.app|static\.tvmaze\.com|ytimg\.com/, r => r.fulfill({ status: 200, contentType: "image/png", body: png }));
    await p.route(/googleapis|gstatic|firebase|workers\.dev|klipy|youtube\.com|graphql|githubusercontent/, r => r.abort());
    await p.goto(`http://127.0.0.1:${srv.address().port}/index.html`); await up(p);
    // Ausgangslage: 18 gesehen (darunter 3, die nicht mehr in der Liste sind), 10 gemerkt – dann neu starten
    await p.evaluate(() => { const ok = it => !prisc || isRom(it), L = byMine.filter(ok), sn = [...L.slice(0, 6), ...L.slice(40, 46), ...L.slice(200, 203)].map(it => it.id).concat(goneItems.filter(ok).slice(0, 3).map(it => it.id)), sv = [...L.slice(8, 13), ...L.slice(60, 65)].map(it => it.id); localStorage.setItem("cr-top100-seen", JSON.stringify(sn)); localStorage.setItem("cr-top100-saved", JSON.stringify(sv)); try { sessionStorage.clear(); } catch (e) {} });
    await p.reload(); await up(p);
    await p.addStyleTag({ content: ".ach-ban{display:none!important}" });
    const settle = ms => p.waitForTimeout(ms || 300);
    const popups = () => p.evaluate(() => { const b = document.querySelector("#ruOk"); if (b && b.offsetParent) b.click(); });
    const chk = async wo => {
      await settle(); await popups(); await settle(90); checks++;
      const r = await p.evaluate(SECT), m = await p.evaluate(AUDIT);
      if (r.bad.length) bad(`${wo} [${r.v}]: gehört nicht hierher: ${r.bad.join(", ")} (sichtbar: ${r.on})`);
      if (m.length) { bad(`${wo}: ${m.length} Markierung${m.length > 1 ? "en" : ""} falsch`); [...new Set(m)].slice(0, 5).forEach(x => console.log("        " + x)); }
      if (process.env.V && !r.bad.length && !m.length) console.log(`  ✓ ${tag} · ${wo} [${r.v}]: ${r.on}`);
    };
    const tab = v => p.evaluate(v => document.querySelector(`.tabs button[data-view="${v}"]`).click(), v);
    const click = s => p.evaluate(s => { const e = document.querySelector(s); if (!e) return false; e.click(); return true; }, s);
    const G = await p.evaluate(() => { const L = prisc ? THEME_KEYS : GENRES; return L.find(g => { try { return !prisc && byAddedOf(inG(g).filter(isRecent)).length >= 3; } catch (e) { return false; } }) || L[0]; });
    const places = [
      ["Alle", async () => { await tab("all"); await settle(120); await p.evaluate(() => { if (baldView) baldSet(false); }); }],
      ["Bald neu", async () => { await tab("all"); await settle(160); await p.evaluate(() => { if (!baldView && !document.getElementById("baldBtn").hidden) document.getElementById("baldBtn").click(); }); }], // V632: ohne neue Anime bleibt es bei „Alle“
      ["Genres (Kacheln)", async () => { await tab("genres"); await settle(160); await click("#gback"); }],
      ["Genre geöffnet", async () => { await tab("genres"); await settle(160); await click("#gback"); await settle(160); if (!(await click(`#tiles .tile[data-g="${G}"]`))) await click("#tiles .tile"); }],
      ["News", async () => { await tab("news"); }],
      ["Chats", async () => { await tab("chats"); }],
      ["Profil · Gemerkt", async () => { await tab("seen"); await settle(160); await click("#vBack"); await settle(120); await click('#pfSw [data-pft="sv"]'); }],
      ["Profil · Gesehen", async () => { await tab("seen"); await settle(160); await click("#vBack"); await settle(120); await click('#pfSw [data-pft="seen"]'); }],
      ["Gesehen, ganze Liste", async () => { await tab("seen"); await settle(160); await click("#vBack"); await settle(120); await click('#pfSw [data-pft="seen"]'); await settle(120); await click("#pfSeenAll"); }],
      ["Gemerkt, ganze Liste", async () => { await tab("seen"); await settle(160); await click("#vBack"); await settle(120); await click('#pfSw [data-pft="sv"]'); await settle(120); await click("#pfSvAll"); }],
    ];
    const views = ["all", "genres", "news", "chats", "seen"], vName = { all: "Alle", genres: "Genres", news: "News", chats: "Chats", seen: "Profil" };
    const ids = f => p.evaluate(f => byMine.filter(it => (f === "free" ? !seen.has(it.id) && !saved.has(it.id) : f === "seen" ? seen.has(it.id) : saved.has(it.id)) && (!prisc || isRom(it))).slice(2, 4).map(it => it.id), f);
    const acts = [
      ["Titel-Fenster auf und zu", async () => { const [id] = await ids("free"); await p.evaluate(id => openShelf(id), id); await settle(250); await p.evaluate(() => closeShelf()); }],
      ["Titel-Fenster: merken, zu", async () => { const [id] = await ids("free"); await p.evaluate(id => openShelf(id), id); await settle(250); await click("#shelfOne .foot .btn.save"); await chk("Titel-Fenster offen, gemerkt"); await p.evaluate(() => { if (shelfEl) closeShelf(); }); }],
      ["Titel-Fenster: gesehen, zu", async () => { const [id] = await ids("free"); await p.evaluate(id => openShelf(id), id); await settle(250); await click("#shelfOne .foot .btn.seen"); await chk("Titel-Fenster offen, gesehen"); await p.evaluate(() => { if (shelfEl) closeShelf(); }); }],
      ["Titel-Fenster eines gemerkten: entmerken, zu", async () => { const [id] = await ids("saved"); if (!id) return; await p.evaluate(id => openShelf(id), id); await settle(250); await click("#shelfOne .foot .btn.save"); await settle(250); await p.evaluate(() => { if (shelfEl) closeShelf(); }); }],
      ["Titel-Fenster eines gesehenen: Haken weg", async () => { const [id] = await ids("seen"); if (!id) return; await p.evaluate(id => openShelf(id), id); await settle(250); await click("#shelfOne .foot .btn.seen"); await settle(250); await click("#seenAskOk"); await settle(200); await p.evaluate(() => { if (shelfEl) closeShelf(); }); }],
      ["Titel aus der Reihe geöffnet: gesehen, zu", async () => { const id = await p.evaluate(() => { const li = [...document.querySelectorAll("#gNewRow li[data-id], #pfSvRow li[data-id], #cmp li[data-id], #news .nw-it[data-open]")].find(e => e.offsetParent && !seen.has(e.dataset.id || e.dataset.open)); return li ? li.dataset.id || li.dataset.open : ""; }); if (!id) return; await p.evaluate(id => openShelf(id), id); await settle(250); await click("#shelfOne .foot .btn.seen"); await chk("Titel aus der Reihe: gesehen getippt"); await p.evaluate(() => { if (shelfEl) closeShelf(); }); }],
      ["merken von woanders (wie Tipp-Karte im Chat)", async () => { const [id] = await ids("free"); await p.evaluate(id => setMark(id, "save", true), id); }],
      ["gesehen von woanders", async () => { const [, id] = await ids("free"); await p.evaluate(id => setMark(id, "seen", true), id); }],
      ["Änderung vom anderen Gerät", async () => { const [a, b] = await ids("free"), [c] = await ids("seen"), [d] = await ids("saved"); await p.evaluate(([a, b, c, d]) => { const ns = new Set(seen), nv = new Set(saved); ns.add(a); nv.add(b); ns.delete(c); nv.delete(d); applyMarks(ns, nv); }, [a, b, c, d]); }],
      ["Trailer-Fenster: merken, anderes Gerät sieht, zu", async () => { const key = await p.evaluate(() => (byMine.find(x => TRAILER[x.key] && !seen.has(x.id) && !saved.has(x.id) && (!prisc || isRom(x))) || {}).key); if (!key) return; await p.evaluate(k => trOpen(k), key); await settle(250); await click("#trAct .btn.save"); await chk("Trailer-Fenster offen, gemerkt"); await p.evaluate(k => { const ns = new Set(seen); ns.add(items.find(x => x.key === k).id); applyMarks(ns, new Set(saved)); }, key); await chk("Trailer-Fenster offen, anderes Gerät markiert gesehen"); await p.evaluate(() => trClose()); }],
      ["Cover kommen nach, Freunde-Zeilen, App kurz im Hintergrund", async () => { await p.evaluate(() => { try { applyCovers(); } catch (e) {} try { frCardSig = ""; frCards(); tipRow(true); } catch (e) {} document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("pageshow")); window.dispatchEvent(new Event("resize")); }); }],
      ["Würfel, zu", async () => { if (!(await p.evaluate(() => { const b = document.getElementById("pick"); return !!(b && b.offsetParent); }))) return; await click("#pick"); await settle(2500); await p.evaluate(() => { if (shelfEl) closeShelf(); }); }],
    ];
    // 1. frisch geöffnet
    for (const [n, go] of places) { await go(); await chk(`frisch geöffnet: ${n}`); }
    // 2. von jeder Stelle direkt in jeden Reiter (und zurück)
    for (const [n, go] of places) for (const v of views) { await go(); await settle(200); await tab(v); await chk(`von „${n}“ direkt zu ${vName[v]}`); }
    // 3. was in einem Reiter passieren kann
    for (const [n, go] of places) for (const [an, act] of (KURZ ? acts.filter((a, i) => [0, 2, 4, 8].includes(i)) : acts)) { await go(); await settle(220); await act(); await chk(`${n} · ${an}`); }
    // 4. schnelles Tippen auf mehrere Reiter (auch im selben Bild), teils mit Merken dazwischen
    let seed = 7 + w; const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    for (let k = 0; k < (KURZ ? 25 : 80); k++) {
      const seq = [views[rnd(5)], views[rnd(5)], views[rnd(5)]], gaps = [rnd(3) === 0 ? 0 : rnd(90), rnd(3) === 0 ? 0 : rnd(90)], from = rnd(2) ? places[rnd(places.length)] : null;
      if (from) { await from[1](); await settle(rnd(2) ? 50 : 260); }
      await tab(seq[0]); if (gaps[0]) await p.waitForTimeout(gaps[0]); await tab(seq[1]); if (gaps[1]) await p.waitForTimeout(gaps[1]); await tab(seq[2]);
      if (rnd(3) === 0) await p.evaluate(() => { const it = byMine.find(it => !seen.has(it.id) && !saved.has(it.id) && (!prisc || isRom(it))); if (it) setMark(it.id, "save", true); });
      await chk(`schnell getippt${from ? " ab „" + from[0] + "“" : ""}: ${seq.map(v => vName[v]).join(" → ")} (${gaps.join("/")} ms)`);
    }
    // 5. App wird im Hintergrund neu geladen, während die Stelle offen ist
    for (const [n, go] of places) { await go(); await settle(260); await p.evaluate(() => saveSession()); await p.reload(); await up(p); await p.addStyleTag({ content: ".ach-ban{display:none!important}" }); await chk(`neu geladen in: ${n}`); await settle(1800); await chk(`neu geladen in: ${n}, 2 s später`); await tab("chats"); await chk(`neu geladen in: ${n}, dann Chats`); await tab("all"); await chk(`neu geladen in: ${n}, dann Alle`); }
    // 6. Suche
    for (const [n, go] of places) { await go(); await settle(220); await p.evaluate(() => { const q = document.getElementById("q"); if (q && q.offsetParent) { q.value = "na"; q.dispatchEvent(new Event("input", { bubbles: true })); } }); await chk(`Suche „na“ in: ${n}`); await tab("chats"); await chk(`Suche in „${n}“, dann Chats`); await tab("news"); await chk(`Suche in „${n}“, dann News`); await p.evaluate(() => { const q = document.getElementById("q"); q.value = ""; q.dispatchEvent(new Event("input", { bubbles: true })); }); }
    if (errs.length) bad("Skriptfehler – " + errs.slice(0, 3).join("; "));
  } catch (e) { bad("Abbruch – " + e.message.split("\n")[0]); }
  await b.close(); srv.close(); total += checks;
  console.log(`${tag}: ${checks} Stellen ${fails === f0 ? "ok" : "– FEHLER"}`);
}
(async () => {
  const only = process.env.NUR || "";
  const runs = [[393, 852, "app"], [320, 568, "app"], [375, 667, "app"], [430, 932, "app"], [320, 568, "safari"], [375, 667, "safari"], [393, 852, "safari"], [430, 932, "safari"], [393, 852, "P"]];
  for (const [w, h, m] of runs) { if (only && !only.split(",").includes(`${w}-${m}`)) continue; await run(w, h, m); }
  console.log(fails ? `\n${fails} FEHLER` : `\nALLES OK · ${total} Stellen · 4 Größen · App, Safari und Priscilla-Modus`);
  process.exit(fails ? 1 : 0);
})();
