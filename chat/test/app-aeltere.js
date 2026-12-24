// V588: Ältere Nachrichten im Chat ohne Halt (Platzhalter statt Knopf, siehe chatOlder in src/index.html).
// Echte App mit einem langen Probe-Chat (3000 Nachrichten), in 4 Größen, als App und in Safari:
// Öffnen ganz unten · Vorlauf im Leerlauf · beim Hochrollen wird nachgeladen, ohne scrollTop anzufassen und ohne dass etwas springt ·
// nie leere Fläche · neue Nachricht unten verschiebt oben nichts · weiter Sprung · ganz oben alles da · Sprung zu alter Nachricht ·
// Senden (seit V594: das Fenster bleibt stehen, nichts wird abgebaut und neu geladen) · mittlerer und kleiner Chat · Öffnen mit ungelesenen Nachrichten.
// Aufruf: node chat/test/app-aeltere.js   (V=1 zeigt jeden Schritt; Playwright: Pfad in PLAYWRIGHT, sonst /opt/npm-tools/node_modules/playwright)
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
    // ---------- langer Chat (3000) ----------
    let { p, errs, close } = await start(w, h, 3000, { safari, wait: 150 });
    // scrollTop-Schreiben der App mitzählen
    await p.evaluate(() => { const d = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop"); window.__sw = 0; Object.defineProperty(Element.prototype, "scrollTop", { get() { return d.get.call(this); }, set(v) { if (this.id === "chatMs" && !window.__mine) window.__sw++; d.set.call(this, v); }, configurable: true }); });
    const S = () => p.evaluate(() => { const ms = document.getElementById("chatMs"), sp = ms.firstElementChild.dataset.k === "older" ? ms.firstElementChild : null; return { win: chatWin, sp: sp ? sp.getBoundingClientRect().height : -1, spH: chatSpH, spN: chatSpN, st: ms.scrollTop, sh: ms.scrollHeight, ch: ms.clientHeight, gap: ms.scrollHeight - ms.scrollTop - ms.clientHeight, rows: ms.querySelectorAll(".ch-m").length, btn: !!ms.querySelector("button[data-older]") }; });
    let s = await S();
    ok(s.sp > 100000 && Math.abs(s.sp - s.spH) < 1 && !s.btn, `${tag} Platzhalter steht für die älteren (kein Knopf) ` + JSON.stringify(s));
    ok(s.gap < 2 && s.win === 40, `${tag} nach dem Öffnen ganz unten, erst 40 gezeichnet ` + JSON.stringify(s));
    await p.waitForTimeout(900); s = await S();
    ok((s.win >= 190 || s.st - s.spH >= 3000) && s.gap < 2, `${tag} im Leerlauf Vorlauf da, weiter ganz unten ` + JSON.stringify(s));
    ok(Math.abs(s.sh - 3000 * 88) < 3000 * 30, `${tag} Länge passt etwa zum ganzen Verlauf (${s.sh})`);
    // Hochrollen mit echtem Rad (kein Stillstand dazwischen): App darf scrollTop nicht anfassen, sichtbare Zeile bleibt, wo sie ist
    await p.evaluate(() => { window.__sw = 0; window.__jump = 0; window.__loads = 0; const ms = document.getElementById("chatMs"), o = chatOlder;
      window.chatOlder = function (f) { const w0 = chatWin, r = [...ms.querySelectorAll(".ch-m")].find(e => e.getBoundingClientRect().top > 200), y0 = r ? r.getBoundingClientRect().top : 0, s0 = ms.scrollTop; o(f);
        if (chatWin !== w0) { window.__loads++; const d = r ? Math.abs(r.getBoundingClientRect().top - y0) : 0; window.__jump = Math.max(window.__jump, d, Math.abs(ms.scrollTop - s0)); } }; });
    await p.mouse.move(w / 2, h / 2);
    let blank = 0, minRun = 1e9;
    for (let i = 0; i < 260; i++) { await p.mouse.wheel(0, -230); await p.waitForTimeout(16);
      if (i % 5 === 0) { const r = await p.evaluate(() => { const ms = document.getElementById("chatMs"), sp = ms.firstElementChild; return { row: sp.dataset.k !== "older" || sp.getBoundingClientRect().bottom < ms.getBoundingClientRect().top, run: ms.scrollTop - chatSpH }; }); if (!r.row) blank++; minRun = Math.min(minRun, r.run); } }
    const m1 = await p.evaluate(() => ({ sw: window.__sw, jump: window.__jump, loads: window.__loads })); s = await S();
    ok(m1.loads >= 3, `${tag} beim Rollen nachgeladen (${m1.loads} mal, Fenster ${s.win})`);
    ok(m1.sw === 0, `${tag} scrollTop beim Rollen nicht angefasst (${m1.sw})`);
    ok(m1.jump < 0.6, `${tag} nichts springt beim Nachladen (${m1.jump.toFixed(2)} px)`);
    ok(blank === 0 && minRun > 0, `${tag} nie leere Fläche beim Rollen (leer ${blank}, kleinster Vorlauf ${Math.round(minRun)} px)`);
    // Stillstand: Schätzung wird aufgefrischt, sichtbare Zeile bleibt
    const v0 = await p.evaluate(() => { const ms = document.getElementById("chatMs"), r = [...ms.querySelectorAll(".ch-m")].find(e => e.getBoundingClientRect().top > 200); window.__r = r; return r.getBoundingClientRect().top; });
    await p.waitForTimeout(500);
    const v1 = await p.evaluate(() => window.__r.getBoundingClientRect().top);
    ok(Math.abs(v1 - v0) < 1, `${tag} im Stillstand bleibt das Bild stehen (${(v1 - v0).toFixed(2)} px)`);
    // neue Nachricht kommt an, während man oben liest: nichts rutscht
    const n0 = await p.evaluate(() => { const c = chatConv("d-pia"), w0 = chatWin, y0 = window.__r.getBoundingClientRect().top; c.m.push({ k: "neu1", from: "d-pia", at: chatNow(), t: "txt", x: "Neu von unten" }); chatRender(); return { d: window.__r.getBoundingClientRect().top - y0, w0, w1: chatWin, first: document.querySelector("#chatMs .ch-m").dataset.k === chatTopK }; });
    ok(Math.abs(n0.d) < 0.6 && n0.w1 === n0.w0 + 1 && n0.first, `${tag} neue Nachricht unten verschiebt oben nichts ` + JSON.stringify(n0));
    // weit springen (Rollbalken ziehen): mitten in den Platzhalter → wird aufgefüllt
    await p.evaluate(() => { window.__mine = 1; const ms = document.getElementById("chatMs"); ms.scrollTop = Math.round(chatSpH * .5); window.__mine = 0; });
    await p.waitForTimeout(1500);
    const j1 = await p.evaluate(() => { const ms = document.getElementById("chatMs"), sp = ms.firstElementChild; return { row: sp.dataset.k !== "older" || sp.getBoundingClientRect().bottom < ms.getBoundingClientRect().top, run: ms.scrollTop - chatSpH, win: chatWin }; });
    ok(j1.row && j1.run > 0, `${tag} weiter Sprung: Stelle wird aufgefüllt ` + JSON.stringify(j1));
    // ganz nach oben: alles da, erste Nachricht oben, kein leerer Rest
    for (let k = 0; k < 40; k++) { const d = await p.evaluate(() => { window.__mine = 1; const ms = document.getElementById("chatMs"); ms.scrollTop = 0; window.__mine = 0; return chatSpN; }); await p.waitForTimeout(260); if (d < 0) break; }
    await p.waitForTimeout(400);
    const t1 = await p.evaluate(() => { const ms = document.getElementById("chatMs"); window.__mine = 1; ms.scrollTop = 0; window.__mine = 0; const f = ms.querySelector(".ch-m"), c = chatConv("d-pia"); return { all: ms.querySelectorAll(".ch-m").length, n: c.m.length, sp: chatSpN, first: f.textContent.slice(0, 4), top: Math.round(f.getBoundingClientRect().top), older: !!ms.querySelector(".ch-older") }; });
    ok(t1.all === t1.n && t1.sp === -1 && !t1.older && /^#0 /.test(t1.first), `${tag} ganz oben: alle ${t1.n} da, Platzhalter weg ` + JSON.stringify(t1));
    // angeheftete/gesuchte Nachricht weit hinten nach dem Zurücksetzen: chatGo
    await p.evaluate(() => { chatClose(true); }); await p.waitForTimeout(300);
    await p.evaluate(() => chatOpen("d-pia")); await p.waitForTimeout(900);
    const g1 = await p.evaluate(async () => { chatGo("t001500"); await new Promise(r => setTimeout(r, 2600)); const ms = document.getElementById("chatMs"), el = [...ms.children].find(x => x.dataset.k === "t001500"), r = el && el.getBoundingClientRect(); return { da: !!el, vis: !!r && r.top > 0 && r.bottom < innerHeight, spN: chatSpN, spOk: Math.abs(ms.firstElementChild.getBoundingClientRect().height - chatSpH) < 1 }; });
    ok(g1.da && g1.vis && g1.spOk, `${tag} Sprung zu einer alten Nachricht ` + JSON.stringify(g1));
    ok(!errs.length, `${tag} keine Fehler (langer Chat) ` + JSON.stringify(errs.slice(0, 2)));
    await close();
    // ---------- Senden: Fenster bleibt (V594), ganz unten; mittlerer Chat (120): Vorlauf da; kleiner Chat (12): unten am Feld ----------
    ({ p, errs, close } = await start(w, h, 120, { safari }));
    await p.waitForTimeout(900);
    const a = await p.evaluate(() => { const ms = document.getElementById("chatMs"); return { rows: ms.querySelectorAll(".ch-m").length, sp: chatSpN, older: !!ms.querySelector(".ch-older"), run: Math.round(ms.scrollTop - chatSpH), gap: ms.scrollHeight - ms.scrollTop - ms.clientHeight }; });
    ok((a.rows === 120 && a.sp === -1 && !a.older || a.run >= 3000) && a.gap < 2, `${tag} mittlerer Chat: im Leerlauf Vorlauf da, ganz unten ` + JSON.stringify(a));
    await p.evaluate(() => { const i = document.getElementById("chatIn"); i.value = "Test senden"; chatSubmit(); }); await p.waitForTimeout(250);
    const b = await p.evaluate(() => { const ms = document.getElementById("chatMs"), sp = ms.firstElementChild; return { win: chatWin, rows: ms.querySelectorAll(".ch-m").length, sp: chatSpN, spH: Math.round(chatSpH), real: Math.round(sp.getBoundingClientRect().height), gap: ms.scrollHeight - ms.scrollTop - ms.clientHeight, last: ms.querySelector(".ch-m:last-of-type, .ch-m").parentNode.lastElementChild.textContent.slice(0, 11) }; });
    ok(b.rows >= a.rows + 1 && b.win === b.rows && (b.sp < 0 || b.real === b.spH) && b.gap < 2 && b.last === "Test senden", `${tag} nach dem Senden: Fenster bleibt (nichts abgebaut), ganz unten ` + JSON.stringify([a.rows, b]));
    await p.waitForTimeout(900);
    const b2 = await p.evaluate(() => { const ms = document.getElementById("chatMs"); return { rows: ms.querySelectorAll(".ch-m").length, sp: chatSpN, run: Math.round(ms.scrollTop - chatSpH), gap: ms.scrollHeight - ms.scrollTop - ms.clientHeight }; });
    ok((b2.rows === 121 && b2.sp === -1 || b2.run >= 3000) && b2.rows >= b.rows && b2.gap < 2, `${tag} danach im Leerlauf weiter Vorlauf, ganz unten ` + JSON.stringify(b2));
    ok(!errs.length, `${tag} keine Fehler (mittlerer Chat) ` + JSON.stringify(errs.slice(0, 2)));
    await close();
    ({ p, errs, close } = await start(w, h, 12, { safari }));
    const c2 = await p.evaluate(() => { const ms = document.getElementById("chatMs"), l = ms.lastElementChild.getBoundingClientRect(), f = ms.querySelector(".ch-m").getBoundingClientRect(), inp = document.querySelector(".ch-in").getBoundingClientRect(); return { rows: ms.querySelectorAll(".ch-m").length, sp: chatSpN, older: !!ms.querySelector(".ch-older"), unten: Math.round(inp.top - l.bottom), oben: Math.round(f.top) }; });
    ok(c2.rows === 12 && c2.sp === -1 && !c2.older && c2.unten >= 0 && c2.unten < 40, `${tag} kleiner Chat unverändert, steht unten am Feld ` + JSON.stringify(c2));
    ok(!errs.length, `${tag} keine Fehler (kleiner Chat)`);
    await close();
    ({ p, errs, close } = await start(w, h, 400, { safari, wait: 0, unread: 12 }));
    await p.waitForTimeout(200);
    const u0 = await p.evaluate(() => { const ms = document.getElementById("chatMs"), nw = ms.querySelector(".ch-new"); window.__nw = nw; return { y: nw ? nw.getBoundingClientRect().top : null, win: chatWin, st: ms.scrollTop }; });
    await p.waitForTimeout(1100);
    const u1 = await p.evaluate(() => ({ y: window.__nw.getBoundingClientRect().top, win: chatWin, run: Math.round(document.getElementById("chatMs").scrollTop - chatSpH) }));
    ok(u0.y != null && Math.abs(u1.y - u0.y) < 0.6 && (u1.win > u0.win || u1.run >= 3000), `${tag} ungelesene: Linie bleibt stehen, Vorlauf kommt im Leerlauf ` + JSON.stringify([u0, u1]));
    ok(!errs.length, `${tag} keine Fehler (ungelesene)`);
    await close();
    console.log(tag, fails ? "…" : "ok");
  }
  console.log(fails ? fails + " FEHLER" : "ALLES OK · 4 Größen · App und Safari");
  process.exit(fails ? 1 : 0);
})();
