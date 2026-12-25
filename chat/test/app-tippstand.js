// V598: Stand unten in der Tipp-Karte im Chat („Gemerkt“, „Gesehen“, „… hat’s gesehen“) zieht im offenen Chat nach (chatTipsUpd in src/index.html).
// Echte App mit einem Probe-Chat, in 4 Größen, als App und in Safari:
// Tipp antippen → Karte über dem Chat · Merken → „Gemerkt“ im Chat dahinter · Gesehen → „Gesehen“ · Haken wieder weg → Genres ·
// Lesezeichen von woanders · Abgleich mit dem Konto · Freund hat den eigenen Tipp gesehen · beim Nachziehen springt nichts (Stelle, Höhe, Cover bleiben).
// Aufruf: node chat/test/app-tippstand.js   (V=1 zeigt jeden Schritt; Playwright: Pfad in PLAYWRIGHT, sonst /opt/npm-tools/node_modules/playwright)
const { chromium, devices } = require(process.env.PLAYWRIGHT || "/opt/npm-tools/node_modules/playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, "../..");
const cover = '<svg xmlns="http://www.w3.org/2000/svg" width="460" height="650"><rect width="460" height="650" fill="#4a3f6a"/></svg>';
const start = async (w, h, n, opt = {}) => {
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0]).replace(/^\/+/, "") || "index.html"); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.end(fs.readFileSync(f)); });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const b = await chromium.launch(), errs = [];
  const ctx = await b.newContext({ ...devices["iPhone 13"], viewport: { width: w, height: h }, deviceScaleFactor: opt.dpr || 2, hasTouch: true, isMobile: true, timezoneId: "Europe/Berlin", locale: "de-DE" });
  await ctx.addInitScript(([app, pr]) => { if (pr) localStorage.setItem("cr-top100-priscilla", "true"); Object.defineProperty(navigator, "standalone", { get: () => app }); ["install-closed", "ach-info", "ach-re2", "chat-asked"].forEach(k => localStorage.setItem("cr-top100-" + k, "1")); localStorage.setItem("cr-top100-chatpin", JSON.stringify({ v: 1, a: 0, at: Date.now() })); }, [opt.safari ? false : true, !!opt.pr]);
  const p = await ctx.newPage(); p.on("pageerror", e => errs.push(w + ": " + e.message));
  await p.route(/s4\.anilist\.co|myanimelist\.net\/images|ytimg\.com/, r => r.fulfill({ status: 200, contentType: "image/svg+xml", body: cover }));
  await p.route(/googleapis|gstatic|firebase|workers\.dev|klipy|youtube|tvmaze|kitsu|graphql|githubusercontent/, r => r.abort());
  await p.goto(`http://127.0.0.1:${srv.address().port}/index.html`); await p.waitForFunction(() => window.__appUp === true && !document.getElementById("boot"), null, { timeout: 30000 });
  await p.addStyleTag({ content: ".ach-ban{display:none!important}" });
  if (opt.cpu) { const c = await ctx.newCDPSession(p); await c.send("Emulation.setCPUThrottlingRate", { rate: opt.cpu }); }
  await p.evaluate(([n, U]) => {
    const c = chatConv("d-pia"), t0 = chatNow() - n * 7 * 60000; c.m = []; c.nt = [];
    const T = ["Hast du die neue Folge schon gesehen?", "Ja 😂", "Die war so gut, vor allem das Ende. Ich hab überhaupt nicht damit gerechnet, dass das so ausgeht – und dann noch die Musik dazu!", "ok", "Morgen schauen wir weiter?", "Klar, ab 20 Uhr hab ich Zeit", "😭😭😭", "Schau mal hier: https://www.crunchyroll.com/de/series/GG5H5XQX4/frieren-beyond-journeys-end", "Ich muss noch arbeiten, melde mich später. Wird heute aber eher spät, wir haben gerade so viele Reklamationen auf dem Tisch, dass ich kaum hinterherkomme.", "Gute Nacht 🌙"];
    const ids = byMine.slice(0, 40).map(it => it.id);
    for (let i = 0; i < n; i++) {
      const from = (i * 7 + (i >> 3)) % 3 ? "d-pia" : "me", m = { k: "t" + String(i).padStart(6, "0"), from, at: t0 + i * 7 * 60000, t: "txt", x: `#${i} ` + T[i % T.length] };
      if (i % 23 === 11) { m.t = "tip"; m.id = ids[i % ids.length]; m.x = i % 2 ? "Musst du sehen" : ""; }
      c.m.push(m);
    }
    c.rMe = U ? c.m[c.m.length - U].at - 1000 : chatNow(); chatSave(); chatOpen("d-pia");
  }, [n, opt.unread || 0]);
  await p.waitForTimeout(opt.wait == null ? 900 : opt.wait);
  return { p, errs, close: async () => { await ctx.close(); await b.close(); srv.close(); } };
};
let fails = 0; const ok = (c, t) => { if (!c) { fails++; console.log("  ✗ " + t); } else if (process.env.V) console.log("  ✓ " + t); };
const SIZES = [[320, 568], [375, 667], [393, 852], [430, 932]];
(async () => {
  for (const safari of [false, true]) for (const [w, h] of SIZES) {
    const tag = `${w}${safari ? "-safari" : "-app"}`;
    const { p, errs, close } = await start(w, h, 4, { safari, wait: 300 });
    // Probe-Chat: oben ein erhaltener Tipp (E), dann Text, unten erhaltene Tipps A (mit Text) und B, eigene Tipps C (Freund hat ihn gesehen) und D (noch nicht)
    const T = await p.evaluate(() => {
      const f = friends.find(x => x.uid === "d-pia") || chatF(), fs = new Set(f.seen);
      const free = byMine.filter(it => !seen.has(it.id) && !saved.has(it.id) && !goneIds.has(it.id));
      const [A, B, E] = free.filter(it => !fs.has(it.id)).slice(0, 3).map(it => it.id), C = free.find(it => fs.has(it.id)).id, D = free.filter(it => !fs.has(it.id))[3].id;
      const c = chatConv("d-pia"), t0 = chatNow() - 60 * 60000; c.m = []; c.nt = []; let i = 0;
      const add = (from, o) => c.m.push(Object.assign({ k: "s" + String(i).padStart(4, "0"), from, at: t0 + (i++) * 60000, t: "txt", x: "" }, o));
      add("d-pia", { t: "tip", id: E });
      for (let k = 0; k < 24; k++) add(k % 3 ? "d-pia" : "me", { x: "Nachricht " + k + " – damit der Chat lang genug zum Rollen ist." });
      add("d-pia", { t: "tip", id: A, x: "Musst du sehen" }); add("d-pia", { t: "tip", id: B }); add("me", { t: "tip", id: C }); add("me", { t: "tip", id: D }); add("d-pia", { x: "Danke!" });
      c.rMe = chatNow(); chatSave(); chatOpen("d-pia");
      const g = id => items.find(x => x.id === id).genres.slice(0, 2).join(" · ");
      return { A, B, C, D, E, gA: g(A), gB: g(B), gD: g(D), gE: g(E), fn: f.name.trim().split(/\s+/)[0] };
    });
    await p.waitForTimeout(500);
    const st = id => p.evaluate(id => { const e = document.querySelector(`#chatMs .ch-tc[data-open="${id}"]`); if (!e) return null; const i = e.querySelector(".tx > i"); return { t: i.textContent, ok: i.classList.contains("ok"), h: Math.round(e.closest(".ch-m").getBoundingClientRect().height * 10) / 10 }; }, id);
    const frames = () => p.evaluate(() => new Promise(r => requestAnimationFrame(() => setTimeout(() => requestAnimationFrame(() => setTimeout(r, 30)), 0))));
    let a = await st(T.A), b = await st(T.B), c = await st(T.C), d = await st(T.D);
    ok(a && a.t === T.gA && !a.ok, `${tag}: erhaltener Tipp zeigt zuerst die Genres (${a && a.t})`);
    ok(c && c.t === `${T.fn} hat’s gesehen` && c.ok, `${tag}: eigener Tipp, den der Freund kennt: „${c && c.t}“`);
    ok(d && d.t === T.gD && !d.ok, `${tag}: eigener Tipp, den der Freund nicht kennt: Genres`);
    const hA = a.h;
    // Cover-Bild der Karte markieren: es muss beim Nachziehen dasselbe Bild bleiben (kein Neuladen, kein Flackern)
    await p.evaluate(id => { const im = document.querySelector(`#chatMs .ch-tc[data-open="${id}"] img.cv`); if (im) im.__keep = 1; }, T.A);
    // Tipp A antippen → Karte über dem Chat
    await p.evaluate(id => { const ms = document.getElementById("chatMs"), r = document.querySelector(`#chatMs .ch-tc[data-open="${id}"] .tx`).getBoundingClientRect(); ms.scrollTop += r.top + r.height / 2 - innerHeight / 2; }, T.A); await p.waitForTimeout(450);
    const bx = await p.locator(`#chatMs .ch-tc[data-open="${T.A}"] .tx`).boundingBox();
    await p.touchscreen.tap(bx.x + bx.width / 2, bx.y + bx.height / 2); await p.waitForTimeout(700);
    const card = () => p.evaluate(() => { const so = document.getElementById("shelfOv"), v = e => e && !e.hidden && e.getClientRects().length > 0; const B = {}; so.querySelectorAll('[data-act="save"], [data-act="seen"]').forEach(x => { if (!v(x)) return; const r = x.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); B[x.dataset.act] = { x: r.left + r.width / 2, y: r.top + r.height / 2, on: x.getAttribute("aria-pressed") === "true", frei: e === x || x.contains(e), inView: r.top >= 0 && r.bottom <= innerHeight }; }); return { open: !so.hidden, z: +getComputedStyle(so).zIndex, zChat: +getComputedStyle(document.getElementById("chatOv")).zIndex, B }; });
    let k = await card();
    ok(k.open && k.z > k.zChat, `${tag}: Karte liegt über dem Chat (z ${k.z} > ${k.zChat})`);
    ok(k.B.save && k.B.seen && k.B.save.frei && k.B.seen.frei && k.B.save.inView && k.B.seen.inView, `${tag}: Merken und Gesehen sind unten in der Karte zu sehen und frei antippbar`);
    await p.touchscreen.tap(k.B.save.x, k.B.save.y); await p.waitForTimeout(350); await frames();
    k = await card(); a = await st(T.A);
    ok(k.B.save && k.B.save.on, `${tag}: Lesezeichen in der Karte ist an`);
    ok(a.t === "Gemerkt" && a.ok, `${tag}: Chat dahinter zeigt sofort „Gemerkt“ (${a.t})`);
    ok(Math.abs(a.h - hA) < 0.6, `${tag}: Zeile bleibt gleich hoch (${hA} → ${a.h})`);
    ok(await p.evaluate(id => { const im = document.querySelector(`#chatMs .ch-tc[data-open="${id}"] img.cv`); return !im || im.__keep === 1; }, T.A), `${tag}: Cover der Tipp-Karte ist dasselbe Bild geblieben`);
    await p.touchscreen.tap(k.B.seen.x, k.B.seen.y); await p.waitForTimeout(350); await frames();
    k = await card(); a = await st(T.A);
    ok(k.B.seen && k.B.seen.on, `${tag}: Haken in der Karte ist an`);
    ok(a.t === "Gesehen" && a.ok, `${tag}: Chat dahinter zeigt sofort „Gesehen“ (${a.t})`);
    // der erste gesehene Titel bringt die Meldung „Neuer Rang“ – sie liegt über der Karte: erst mit OK schließen
    await p.waitForTimeout(700);
    if (await p.evaluate(() => { const r = document.getElementById("rankUp"); return !!r && !r.hidden; })) { await p.waitForFunction(() => { const o = document.getElementById("ruOk"); return o && !o.disabled; }, null, { timeout: 8000 }); await p.evaluate(() => document.getElementById("ruOk").click()); await p.waitForTimeout(400); }
    k = await card(); ok(k.B.seen && k.B.seen.frei, `${tag}: nach „Neuer Rang“ ist der Haken in der Karte wieder frei`);
    await p.touchscreen.tap(k.B.seen.x, k.B.seen.y); await p.waitForTimeout(450);
    ok(await p.evaluate(() => !document.getElementById("seenAsk").hidden), `${tag}: Haken wegnehmen fragt erst nach`);
    await p.evaluate(() => document.getElementById("seenAskOk").click()); await p.waitForTimeout(350); await frames();
    a = await st(T.A);
    ok(a.t === T.gA && !a.ok, `${tag}: Haken wieder weg → wieder die Genres (${a.t})`);
    await p.evaluate(() => { const x = document.querySelector("#shelfOv [data-close]"); x && x.click(); }); await p.waitForTimeout(500);
    ok(await p.evaluate(() => document.getElementById("shelfOv").hidden && !document.getElementById("chatOv").hidden), `${tag}: Karte zu, Chat noch offen`);
    // Lesezeichen von woanders (z. B. Titelkarte, Tipp-Fenster): Chat ist offen und zieht nach
    await p.evaluate(id => { setMark(id, "save", true); }, T.B); await frames(); b = await st(T.B);
    ok(b.t === "Gemerkt" && b.ok, `${tag}: gemerkt von woanders → „Gemerkt“ (${b.t})`);
    await p.evaluate(id => { setMark(id, "save", false); }, T.B); await frames(); b = await st(T.B);
    ok(b.t === T.gB && !b.ok, `${tag}: Lesezeichen weg → Genres (${b.t})`);
    // Abgleich mit dem Konto (anderes Gerät hat abgehakt)
    await p.evaluate(id => { applyMarks(new Set([...seen, id]), new Set(saved)); }, T.B); await frames(); b = await st(T.B);
    ok(b.t === "Gesehen" && b.ok, `${tag}: Abgleich mit dem Konto → „Gesehen“ (${b.t})`);
    // Freund hat den eigenen Tipp inzwischen gesehen (Freunde neu geladen)
    await p.evaluate(id => { const f = friends.find(x => x.uid === "d-pia") || chatF(); f.seen = f.seen.concat([id]); chatTipsUpd(); }, T.D); await frames(); d = await st(T.D);
    ok(d.t === `${T.fn} hat’s gesehen` && d.ok, `${tag}: Freund hat den eigenen Tipp gesehen → „${d.t}“`);
    // Nachziehen, während man oben liest: nichts springt
    const pos = () => p.evaluate(() => { const ms = document.getElementById("chatMs"), rows = [...ms.querySelectorAll(".ch-m")], r = rows.find(x => x.getBoundingClientRect().top > 140); return { st: ms.scrollTop, k: r && r.dataset.k, y: r && Math.round(r.getBoundingClientRect().top * 10) / 10 }; });
    await p.evaluate(() => { const ms = document.getElementById("chatMs"); ms.scrollTop = Math.max(0, Math.round((ms.scrollHeight - ms.clientHeight) * 0.35)); }); await p.waitForTimeout(450);
    const p0 = await pos();
    await p.evaluate(([e, a]) => { setMark(e, "save", true); setMark(a, "seen", true); }, [T.E, T.A]); await frames(); await p.waitForTimeout(200);
    const p1 = await pos(), e1 = await st(T.E); a = await st(T.A);
    ok(e1 && e1.t === "Gemerkt" && a.t === "Gesehen", `${tag}: beim Lesen weiter oben nachgezogen (oben „${e1 && e1.t}“, unten „${a.t}“)`);
    ok(p0.k === p1.k && Math.abs(p0.y - p1.y) < 1 && Math.abs(p0.st - p1.st) < 1, `${tag}: der Chat ist dabei nicht gesprungen (Stelle ${p0.st} → ${p1.st}, Zeile ${p0.y} → ${p1.y})`);
    // Chat zu und wieder auf: derselbe Stand
    await p.evaluate(() => { chatClose(); }); await p.waitForTimeout(400); await p.evaluate(() => chatOpen("d-pia")); await p.waitForTimeout(500);
    a = await st(T.A); b = await st(T.B); d = await st(T.D);
    ok(a.t === "Gesehen" && b.t === "Gesehen" && d.t === `${T.fn} hat’s gesehen`, `${tag}: nach dem Neuöffnen derselbe Stand`);
    ok(!errs.length, `${tag}: keine Skriptfehler${errs.length ? " – " + errs.join("; ") : ""}`);
    console.log(tag + (fails ? " …" : " ok"));
    await close();
  }
  console.log(fails ? `${fails} FEHLER` : "ALLES OK · 4 Größen · App und Safari"); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
