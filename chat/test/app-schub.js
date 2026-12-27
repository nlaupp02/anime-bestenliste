// V613: Neue Nachrichten schieben den Verlauf weich nach oben (chatPushRows in src/index.html) – Randfälle. Echte App, langer Probe-Chat, als App und in Safari.
// Aufruf: node chat/test/app-schub.js
const { chromium, devices } = require(process.env.PLAYWRIGHT || "/opt/npm-tools/node_modules/playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.env.APP_ROOT || path.resolve(__dirname, "../.."), KB = 336;
let bad = 0; const ok = (name, cond, info) => { if (!cond) bad++; console.log((cond ? "ok   " : "FEHLER ") + name + (cond ? "" : " · " + JSON.stringify(info))); };
const start = async (opt = {}) => {
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0]).replace(/^\/+/, "") || "index.html"); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.end(fs.readFileSync(f)); });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const w = opt.w || 393, h = opt.h || 852, b = await chromium.launch(), errs = [];
  const ctx = await b.newContext({ ...devices["iPhone 13"], viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: "Europe/Berlin", locale: "de-DE", reducedMotion: opt.reduce ? "reduce" : "no-preference" });
  await ctx.addInitScript(([app, w, kb]) => { Object.defineProperty(navigator, "standalone", { get: () => app }); ["install-closed", "ach-info", "ach-re2", "chat-asked"].forEach(k => localStorage.setItem("cr-top100-" + k, "1")); localStorage.setItem("cr-top100-chatpin", JSON.stringify({ v: 1, a: 0, at: Date.now() })); localStorage.setItem("cr-top100-kbh", JSON.stringify({ w, k: kb })); }, [!opt.safari, w, KB]);
  const p = await ctx.newPage(); p.on("pageerror", e => errs.push(e.message));
  await p.route(/googleapis|gstatic|firebase|workers\.dev|klipy|youtube|tvmaze|kitsu|graphql|githubusercontent|anilist|myanimelist|ytimg/, r => r.abort());
  await p.goto(`http://127.0.0.1:${srv.address().port}/index.html`); await p.waitForFunction(() => window.__appUp === true && !document.getElementById("boot"), null, { timeout: 30000 });
  await p.addStyleTag({ content: ".ach-ban{display:none!important}" });
  await p.evaluate(n => { const c = chatConv("d-pia"), t0 = chatNow() - n * 7 * 60000; c.m = []; c.nt = []; const T = ["Hast du die neue Folge schon gesehen?", "Ja 😂", "Die war so gut, vor allem das Ende. Ich hab überhaupt nicht damit gerechnet, dass das so ausgeht – und dann noch die Musik dazu!", "ok", "Morgen schauen wir weiter?"];
    for (let i = 0; i < n; i++) c.m.push({ k: "t" + String(i).padStart(6, "0"), from: i % 3 ? "d-pia" : "me", at: t0 + i * 7 * 60000, t: "txt", x: `#${i} ` + T[i % T.length] }); c.rMe = chatNow(); chatSave();
    window.chatDemoReply = () => {}; // keine Probe-Antworten: der Test steuert selbst, was ankommt
  }, 400);
  return { p, errs, w, h, close: async () => { await ctx.close(); await b.close(); srv.close(); } };
};
const st = p => p.evaluate(() => { const box = document.getElementById("chatMs"), rows = [...box.children]; return { gap: Math.round(box.scrollHeight - box.scrollTop - box.clientHeight), top: Math.round(box.scrollTop), run: rows.filter(e => e.getAnimations().some(a => a.playState === "running")).length, pa: rows.filter(e => e._pa).length, gl: !!chatGl, mt: box.style.marginTop || "", kbd: chatOv.firstElementChild.classList.contains("kbd"), n: rows.filter(e => e.classList.contains("ch-m")).length }; });
const send = (p, txt) => p.evaluate(txt => { const t = document.getElementById("chatIn"); t.value = txt; t.dispatchEvent(new Event("input", { bubbles: true })); chatSubmit(); }, txt);
const recv = (p, txt) => p.evaluate(txt => { const c = chatConv("d-pia"); c.m.push({ k: "r" + Math.random().toString(36).slice(2), from: "d-pia", at: chatNow(), t: "txt", x: txt }); chatRender(); }, txt);
const tapIn = async p => { const box = await p.locator("#chatIn").boundingBox(); await p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2); };
(async () => {
  for (const mode of ["app", "safari"]) {
    const { p, errs, w, h, close } = await start({ safari: mode === "safari" }), T = mode + ": ";
    await p.evaluate(() => chatOpen("d-pia")); await p.waitForTimeout(60); const o0 = await st(p); await p.waitForTimeout(1500); const o1 = await st(p);
    ok(T + "Öffnen: nichts gleitet, steht unten", o0.pa === 0 && o1.pa === 0 && o1.gap === 0, { o0, o1 });
    await send(p, "Hallo"); await p.waitForTimeout(50); const a = await st(p); await p.waitForTimeout(450); const b = await st(p);
    ok(T + "Senden unten: Zeilen gleiten, danach Ruhe", a.pa >= 3 && a.run >= 3 && a.gap === 0 && b.pa === 0 && b.run === 0 && b.gap === 0 && b.n === o1.n + 1, { a, b });
    await recv(p, "Antwort"); await p.waitForTimeout(50); const c = await st(p); await p.waitForTimeout(450); const d = await st(p);
    ok(T + "Ankommen unten: Zeilen gleiten, danach Ruhe", c.pa >= 3 && c.gap === 0 && d.pa === 0 && d.gap === 0, { c, d });
    await send(p, "eins"); await p.waitForTimeout(90); await send(p, "zwei"); await p.waitForTimeout(90); await recv(p, "drei"); await p.waitForTimeout(60); const e = await st(p); await p.waitForTimeout(500); const f = await st(p);
    ok(T + "drei kurz hintereinander: am Ende Ruhe, unten", e.pa >= 3 && f.pa === 0 && f.run === 0 && f.gap === 0, { e, f });
    // hochgerollt: ankommende Nachricht bewegt nichts
    await p.evaluate(() => { document.getElementById("chatMs").scrollTop -= 800; }); await p.waitForTimeout(700); const g0 = await st(p);
    await recv(p, "kommt an, während ich oben lese"); await p.waitForTimeout(50); const g1 = await st(p); await p.waitForTimeout(400); const g2 = await st(p);
    ok(T + "hochgerollt + Ankommen: nichts gleitet, Stelle bleibt", g1.pa === 0 && g2.pa === 0 && Math.abs(g2.top - g0.top) < 2 && g2.gap > 700, { g0, g1, g2 });
    // weit oben und senden: Sprung nach unten ohne Gleiten
    await p.evaluate(() => { document.getElementById("chatMs").scrollTop -= 2500; }); await p.waitForTimeout(900);
    await send(p, "von oben gesendet"); await p.waitForTimeout(40); const h1 = await st(p); await p.waitForTimeout(400); const h2 = await st(p);
    ok(T + "weit oben + Senden: Sprung nach unten, kein Gleiten", h1.pa === 0 && h2.gap === 0 && h2.pa === 0, { h1, h2 });
    // ältere nachladen: kein Gleiten
    await p.evaluate(() => { window.__pmax = 0; window.__pi = setInterval(() => { const n = [...document.getElementById("chatMs").children].filter(e => e._pa).length; if (n > window.__pmax) window.__pmax = n; }, 8); });
    for (let i = 0; i < 6; i++) { await p.evaluate(() => { document.getElementById("chatMs").scrollTop -= 1400; }); await p.waitForTimeout(350); }
    const old = await p.evaluate(() => { clearInterval(window.__pi); return { max: window.__pmax, rows: document.querySelectorAll("#chatMs .ch-m").length }; });
    ok(T + "ältere nachladen: nichts gleitet (" + old.rows + " Zeilen)", old.max === 0 && old.rows > 60, old);
    await p.evaluate(() => chatDnJump()); await p.waitForTimeout(1300);
    // mit Tastatur
    await tapIn(p); await p.waitForTimeout(110); await p.setViewportSize({ width: w, height: h - KB }); await p.waitForTimeout(900);
    await send(p, "mit Tastatur"); await p.waitForTimeout(50); const k1 = await st(p); await p.waitForTimeout(450); const k2 = await st(p);
    ok(T + "Tastatur offen + Senden: gleitet, danach Ruhe", k1.pa >= 2 && k2.pa === 0 && k2.gap === 0 && k2.kbd && !k2.gl && !k2.mt, { k1, k2 });
    // Senden und gleich danach geht die Tastatur zu
    await send(p, "und zu"); await p.waitForTimeout(60); await p.evaluate(() => document.getElementById("chatIn").blur()); await p.waitForTimeout(30); await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(900); const z = await st(p);
    ok(T + "Senden, dann Tastatur zu: am Ende Ruhe, unten, ohne Tastatur", z.pa === 0 && z.run === 0 && z.gap === 0 && !z.kbd && !z.gl && !z.mt, z);
    // Senden und gleich danach kommt die Tastatur
    await send(p, "und auf"); await p.waitForTimeout(60); await tapIn(p); await p.waitForTimeout(110); await p.setViewportSize({ width: w, height: h - KB }); await p.waitForTimeout(900); const y = await st(p);
    ok(T + "Senden, dann Tastatur auf: am Ende Ruhe, unten, mit Tastatur", y.pa === 0 && y.run === 0 && y.gap === 0 && y.kbd && !y.gl && !y.mt, y);
    // Ankommen, während die Tastatur hochfährt
    await p.evaluate(() => document.getElementById("chatIn").blur()); await p.waitForTimeout(30); await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(900);
    await tapIn(p); await p.waitForTimeout(110); await p.setViewportSize({ width: w, height: h - KB }); await p.waitForTimeout(40); await recv(p, "mitten in der Fahrt"); await p.waitForTimeout(900); const x = await st(p);
    ok(T + "Ankommen in der Tastatur-Fahrt: am Ende Ruhe, unten", x.pa === 0 && x.run === 0 && x.gap === 0 && x.kbd && !x.gl && !x.mt, x);
    ok(T + "keine Fehler", !errs.length, errs.slice(0, 3));
    await close();
  }
  { const { p, errs, close } = await start({ reduce: true }); await p.evaluate(() => chatOpen("d-pia")); await p.waitForTimeout(1300);
    await send(p, "ruhig"); await p.waitForTimeout(50); const a = await st(p); await p.waitForTimeout(300); const b = await st(p);
    ok("weniger Bewegung (iPhone-Einstellung): kein Gleiten", a.pa === 0 && b.gap === 0 && !errs.length, { a, b, errs }); await close(); }
  console.log(bad ? "FEHLER " + bad : "ALLES OK");
})();
