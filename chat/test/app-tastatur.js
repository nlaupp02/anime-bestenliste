// V594: Tastatur und ältere Nachrichten kommen sich nicht mehr in die Quere (siehe chatKbBusy, chatSpRest, chatOlder in src/index.html).
// Echte App mit langem Probe-Chat, in 4 Größen, als App und in Safari. Die Tastatur wird nachgestellt: Tipp ins Feld, dann wird das Fenster
// um ihre Höhe kleiner (so meldet es auch das iPhone). Geprüft wird:
// kein Nachladen, während die Tastatur kommt oder geht · Vorlauf im Leerlauf nur in kleinen Stücken und nicht beim Tippen ·
// Senden baut nichts ab und lädt nichts neu · Stelle bleibt beim Öffnen/Schließen der Tastatur (unten und hochgerollt) ·
// sehr langes Fenster wird unten im Stillstand gekürzt, Hochrollen geht danach weiter.
// Aufruf: node chat/test/app-tastatur.js   (V=1 zeigt jeden Schritt)
const { chromium, devices } = require(process.env.PLAYWRIGHT || "/opt/npm-tools/node_modules/playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, "../..");
const cover = '<svg xmlns="http://www.w3.org/2000/svg" width="460" height="650"><rect width="460" height="650" fill="#4a3f6a"/></svg>';
const start = async (w, h, n, opt = {}) => {
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0]).replace(/^\/+/, "") || "index.html"); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.end(fs.readFileSync(f)); });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const b = await chromium.launch(), errs = [];
  const ctx = await b.newContext({ ...devices["iPhone 13"], viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: "Europe/Berlin", locale: "de-DE" });
  await ctx.addInitScript(([app, w, kb]) => { Object.defineProperty(navigator, "standalone", { get: () => app }); ["install-closed", "ach-info", "ach-re2", "chat-asked"].forEach(k => localStorage.setItem("cr-top100-" + k, "1")); localStorage.setItem("cr-top100-chatpin", JSON.stringify({ v: 1, a: 0, at: Date.now() })); localStorage.setItem("cr-top100-kbh", JSON.stringify({ w, k: kb })); }, [!opt.safari, w, KB]);
  const p = await ctx.newPage(); p.on("pageerror", e => errs.push(w + ": " + e.message));
  await p.route(/s4\.anilist\.co|myanimelist\.net\/images|ytimg\.com/, r => r.fulfill({ status: 200, contentType: "image/svg+xml", body: cover }));
  await p.route(/googleapis|gstatic|firebase|workers\.dev|klipy|youtube|tvmaze|kitsu|graphql|githubusercontent/, r => r.abort());
  await p.goto(`http://127.0.0.1:${srv.address().port}/index.html`); await p.waitForFunction(() => window.__appUp === true && !document.getElementById("boot"), null, { timeout: 30000 });
  await p.addStyleTag({ content: ".ach-ban{display:none!important}" });
  await p.evaluate(n => {
    const c = chatConv("d-pia"), t0 = chatNow() - n * 7 * 60000; c.m = []; c.nt = [];
    const T = ["Hast du die neue Folge schon gesehen?", "Ja 😂", "Die war so gut, vor allem das Ende. Ich hab überhaupt nicht damit gerechnet, dass das so ausgeht – und dann noch die Musik dazu!", "ok", "Morgen schauen wir weiter?", "Klar, ab 20 Uhr hab ich Zeit", "😭😭😭", "Ich muss noch arbeiten, aber danach gern. Sag einfach Bescheid, wenn du so weit bist."];
    const ids = byMine.slice(0, 40).map(it => it.id);
    for (let i = 0; i < n; i++) { const from = (i * 7 + (i >> 3)) % 3 ? "d-pia" : "me", m = { k: "t" + String(i).padStart(6, "0"), from, at: t0 + i * 7 * 60000, t: "txt", x: `#${i} ` + T[i % T.length] }; if (i % 23 === 11) { m.t = "tip"; m.id = ids[i % ids.length]; m.x = i % 2 ? "Musst du sehen" : ""; } c.m.push(m); }
    c.rMe = chatNow(); chatSave();
    // jedes Nachladen mitschreiben: wie viele Zeilen, und fuhr dabei die Tastatur?
    window.__ld = []; const o = chatOlder; window.chatOlder = function (f, m, g) { const w0 = chatWin, r = o(f, m, g); if (chatWin !== w0) window.__ld.push({ d: chatWin - w0, kb: chatKbBusy(), max: m || 0, act: Date.now() - chatActAt }); return r; };
    chatOpen("d-pia");
  }, n);
  return { p, errs, close: async () => { await ctx.close(); await b.close(); srv.close(); } };
};
const KB = 336;
let fails = 0; const ok = (c, t) => { if (!c) { fails++; console.log("  ✗ " + t); } else if (process.env.V) console.log("  ✓ " + t); };
const S = p => p.evaluate(() => { const ms = document.getElementById("chatMs"), sp = ms.firstElementChild && ms.firstElementChild.dataset.k === "older" ? ms.firstElementChild : null, r = ms.getBoundingClientRect();
  const rows = [...ms.querySelectorAll(".ch-m")], vis = rows.find(e => e.getBoundingClientRect().bottom > r.top + 4);
  return { win: chatWin, rows: rows.length, gap: Math.round(ms.scrollHeight - ms.scrollTop - ms.clientHeight), spOk: sp ? Math.abs(sp.getBoundingClientRect().height - chatSpH) < 1 : chatSpH === 0, spN: chatSpN, mt: ms.style.marginTop || "", kbd: chatOv.firstElementChild.classList.contains("kbd"), gl: !!chatGl, run: Math.round(ms.scrollTop - chatSpH), vis: vis ? vis.dataset.k : "", visBot: vis ? Math.round(r.bottom - vis.getBoundingClientRect().top) : 0, blank: !!sp && sp.getBoundingClientRect().bottom > r.top + 1 }; });
const LD = p => p.evaluate(() => { const x = window.__ld.slice(); window.__ld.length = 0; return x; });
const kbOpen = async (p, w, h) => { const box = await p.locator("#chatIn").boundingBox(); await p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2); await p.waitForTimeout(110); await p.setViewportSize({ width: w, height: h - KB }); };
const kbClose = async (p, w, h) => { await p.evaluate(() => document.getElementById("chatIn").blur()); await p.waitForTimeout(30); await p.setViewportSize({ width: w, height: h }); };
const SIZES = [[320, 568], [375, 667], [393, 852], [430, 932]];
(async () => {
  for (const safari of [false, true]) for (const [w, h] of SIZES) {
    const tag = `${w}${safari ? "-safari" : "-app"}`;
    // ---------- 1. Tastatur zu verschiedenen Zeiten nach dem Öffnen: nie Nachladen während sie kommt oder geht ----------
    for (const wait of [120, 430, 520, 1600]) {
      const { p, errs, close } = await start(w, h, 3000, { safari });
      await p.waitForTimeout(wait); await LD(p);
      const a = await S(p);
      await kbOpen(p, w, h); await p.waitForTimeout(650); const o = await S(p), l1 = await LD(p);
      await kbClose(p, w, h); await p.waitForTimeout(650); const z = await S(p), l2 = await LD(p);
      await p.waitForTimeout(900); const z2 = await S(p), l3 = await LD(p);
      const all = [...l1, ...l2, ...l3];
      ok(o.kbd && !z.kbd, `${tag} +${wait}: Tastatur auf und wieder zu ` + JSON.stringify([o.kbd, z.kbd]));
      ok(all.every(x => !x.kb), `${tag} +${wait}: kein Nachladen, während die Tastatur fährt ` + JSON.stringify(all));
      ok(all.every(x => x.d <= 30 && x.max === 30), `${tag} +${wait}: Vorlauf nur in kleinen Stücken ` + JSON.stringify(all));
      ok(o.gap < 2 && z.gap < 2 && z2.gap < 2 && !o.mt && !z.mt, `${tag} +${wait}: bleibt ganz unten, nichts hängt nach ` + JSON.stringify([a.gap, o.gap, z.gap, z2.gap, o.mt, z.mt]));
      ok(o.spOk && z.spOk && z2.spOk && !z2.gl, `${tag} +${wait}: Platzhalter stimmt, keine Fahrt bleibt hängen`);
      ok(z2.run >= 3000 || z2.spN < 0, `${tag} +${wait}: danach ist der Vorlauf da (${z2.run} px, ${z2.rows} Zeilen)`);
      ok(!errs.length, `${tag} +${wait}: keine Fehler ` + JSON.stringify(errs.slice(0, 2)));
      await close();
    }
    // ---------- 2. Tippen hält den Vorlauf an, Senden baut nichts ab ----------
    {
      const { p, errs, close } = await start(w, h, 3000, { safari });
      await p.waitForTimeout(150); await p.evaluate(() => document.getElementById("chatIn").focus());
      for (let i = 0; i < 12; i++) { await p.evaluate(() => { const t = document.getElementById("chatIn"); t.value += "a"; t.dispatchEvent(new Event("input", { bubbles: true })); }); await p.waitForTimeout(100); }
      const l0 = await LD(p), s0 = await S(p);
      ok(!l0.length && s0.rows === 40, `${tag} beim Tippen wird nichts nachgeladen ` + JSON.stringify([l0, s0.rows]));
      await p.waitForTimeout(1300); const l1 = await LD(p), s1 = await S(p);
      ok(l1.length >= 1 && l1.every(x => x.d <= 30 && x.act >= 350) && (s1.run >= 3000 || s1.spN < 0), `${tag} nach dem Tippen kommt der Vorlauf (${s1.rows} Zeilen) ` + JSON.stringify(l1));
      await p.evaluate(() => { window.__rm = 0; const ms = document.getElementById("chatMs"); new MutationObserver(L => L.forEach(m => { window.__rm += [...m.removedNodes].filter(n => n.classList && n.classList.contains("ch-m")).length; })).observe(ms, { childList: true }); });
      await p.evaluate(() => { const t = document.getElementById("chatIn"); t.value = "Test senden"; t.dispatchEvent(new Event("input", { bubbles: true })); chatSubmit(); });
      await p.waitForTimeout(200); const s2 = await S(p);
      await p.waitForTimeout(900); const s3 = await S(p), l3 = await LD(p), rm = await p.evaluate(() => window.__rm);
      ok(s2.rows === s1.rows + 1 && s2.gap < 2, `${tag} Senden: eine Zeile mehr, ganz unten ` + JSON.stringify([s1.rows, s2.rows, s2.gap]));
      ok(rm === 0 && s3.rows >= s2.rows && l3.every(x => x.d <= 30), `${tag} Senden: nichts abgebaut, kein großes Nachladen danach ` + JSON.stringify([rm, s3.rows, l3]));
      ok(!errs.length, `${tag} Tippen/Senden: keine Fehler ` + JSON.stringify(errs.slice(0, 2)));
      await close();
    }
    // ---------- 3. Hochgerollt: Stelle bleibt beim Öffnen und Schließen der Tastatur ----------
    {
      const { p, errs, close } = await start(w, h, 3000, { safari });
      await p.waitForTimeout(1500); await p.evaluate(() => { document.getElementById("chatMs").scrollTop -= 1500; }); await p.waitForTimeout(700); await LD(p);
      const a = await S(p);
      await kbOpen(p, w, h); await p.waitForTimeout(700); const o = await S(p);
      await kbClose(p, w, h); await p.waitForTimeout(700); const z = await S(p), l = await LD(p);
      ok(Math.abs(a.gap - 1500) < 2 && Math.abs(o.gap - a.gap) < 2 && Math.abs(z.gap - a.gap) < 2, `${tag} hochgerollt: Abstand nach unten bleibt ` + JSON.stringify([a.gap, o.gap, z.gap]));
      ok(z.vis === a.vis && Math.abs(z.visBot - a.visBot) < 2, `${tag} hochgerollt: dieselbe Zeile an derselben Stelle ` + JSON.stringify([a.vis, a.visBot, z.vis, z.visBot]));
      ok(l.every(x => !x.kb) && !o.blank && !z.blank && !z.mt, `${tag} hochgerollt: kein Nachladen in der Fahrt, keine leere Fläche ` + JSON.stringify(l));
      ok(!errs.length, `${tag} hochgerollt: keine Fehler ` + JSON.stringify(errs.slice(0, 2)));
      await close();
    }
    // ---------- 4. Sehr langes Fenster wird unten im Stillstand gekürzt; danach geht Hochrollen weiter ----------
    {
      const { p, errs, close } = await start(w, h, 3000, { safari });
      await p.waitForTimeout(900);
      await p.evaluate(() => { for (let i = 0; i < 8 && chatWin < 900 && chatSpN > 0; i++) chatOlder(true); }); await LD(p);
      await p.evaluate(() => { const ms = document.getElementById("chatMs"); ms.scrollTop -= 20000; }); await p.waitForTimeout(900);
      const u = await S(p);
      ok(u.rows > 400 && u.gap > 15000, `${tag} weit oben: langes Fenster bleibt, solange man oben liest ` + JSON.stringify([u.rows, u.gap]));
      await p.evaluate(() => chatDnJump()); await p.waitForTimeout(1500);
      const d = await S(p);
      ok(d.rows >= 120 && d.rows <= 180 && d.win === d.rows && d.gap < 2 && d.spOk && d.spN === 3000 - d.rows, `${tag} wieder unten: auf 120 gekürzt (plus Vorlauf), Platzhalter für den Rest ` + JSON.stringify(d));
      await p.mouse.move(w / 2, h / 2); let blank = 0;
      for (let i = 0; i < 120; i++) { await p.mouse.wheel(0, -230); await p.waitForTimeout(16); if (i % 5 === 0 && (await S(p)).blank) blank++; }
      const e = await S(p);
      ok(blank === 0 && e.rows > d.rows && e.run > 0, `${tag} danach Hochrollen ohne leere Fläche ` + JSON.stringify([blank, e.rows, e.run]));
      ok(!errs.length, `${tag} Kürzen: keine Fehler ` + JSON.stringify(errs.slice(0, 2)));
      await close();
    }
    console.log(tag, fails ? "…" : "ok");
  }
  console.log(fails ? fails + " FEHLER" : "ALLES OK · 4 Größen · App und Safari");
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
