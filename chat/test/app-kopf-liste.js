// V628: drei Kleinigkeiten im Chat.
// 1 · Chat-Liste: die Uhrzeit steht immer oben neben dem Namen (vorher ohne rote Zahl mittig, mit roter Zahl oben).
// 2 · Nachrichten auswählen: der Name steht in einem Kasten mittig oben (vorher lose über den Nachrichten) und kommt dem ✕ nicht zu nah – auch ein langer Name.
// 3 · Suche im Chat: der Platzhalter passt ins Feld (auf 320 „Suchen“ statt abgeschnittenem „Im Chat suchen“).
// Echte App mit Probe-Chat, in 4 Größen, als App und in Safari.
// Aufruf: node chat/test/app-kopf-liste.js   (V=1 zeigt jeden Schritt)
const { chromium, devices } = require(process.env.PLAYWRIGHT || "/opt/npm-tools/node_modules/playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, "../..");
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0]).replace(/^\/+/, "") || "index.html"); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.end(fs.readFileSync(f)); });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const b = await chromium.launch(); let fails = 0, n = 0;
  for (const safari of [false, true]) for (const [w, h] of [[320, 568], [375, 667], [393, 852], [430, 932]]) {
    const tag = `${w} ${safari ? "Safari" : "App"}`, ok = (c, t) => { n++; if (!c) { fails++; console.log(`  ✗ ${tag}: ${t}`); } else if (process.env.V) console.log(`  ✓ ${tag}: ${t}`); };
    const ctx = await b.newContext({ ...devices["iPhone 13"], viewport: { width: w, height: safari ? h - 193 : h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: "Europe/Berlin", locale: "de-DE" });
    await ctx.addInitScript(app => { Object.defineProperty(navigator, "standalone", { get: () => app }); ["install-closed", "ach-info", "ach-re2", "chat-asked"].forEach(k => localStorage.setItem("cr-top100-" + k, "1")); localStorage.setItem("cr-top100-chatpin", JSON.stringify({ v: 1, a: 0, at: Date.now() })); }, !safari);
    const p = await ctx.newPage(), errs = []; p.on("pageerror", e => errs.push(e.message));
    await p.route(/googleapis|gstatic|firebase|workers\.dev|klipy|youtube|tvmaze|kitsu|graphql|githubusercontent|anilist|myanimelist|ytimg/, r => r.abort());
    await p.goto(`http://127.0.0.1:${srv.address().port}/index.html`); await p.waitForFunction(() => window.__appUp === true && !document.getElementById("boot"), null, { timeout: 30000 });
    await p.addStyleTag({ content: ".ach-ban{display:none!important}" });
    // 1 · Liste
    await p.locator('[role=tab][data-view="chats"]').first().click(); await p.waitForTimeout(500);
    const li = await p.evaluate(() => { const vw = document.documentElement.clientWidth; return [...document.querySelectorAll("#chats .cl-r")].filter(r => r.querySelector(".cl-rt small")).map(r => { const a = r.querySelector(".cl-av").getBoundingClientRect(), t = r.querySelector(".cl-rt small").getBoundingClientRect(), nm = r.querySelector(".cl-x b").getBoundingClientRect(), em = r.querySelector(".cl-rt em"); return { dy: Math.round((t.top - a.top) * 10) / 10, mitteZumNamen: Math.round(((t.top + t.bottom) / 2 - (nm.top + nm.bottom) / 2) * 10) / 10, rechts: Math.round((vw - t.right) * 10) / 10, zahl: !!em, zahlUnter: em ? em.getBoundingClientRect().top >= t.bottom : true, drin: t.top >= r.getBoundingClientRect().top && (em ? em.getBoundingClientRect().bottom : t.bottom) <= r.getBoundingClientRect().bottom + 0.5 }; }); });
    ok(li.length >= 2 && li.some(x => x.zahl) && li.some(x => !x.zahl), "Liste hat Zeilen mit und ohne rote Zahl " + JSON.stringify(li));
    ok(li.every(x => Math.abs(x.dy - li[0].dy) < 0.6), "Uhrzeit in jeder Zeile auf gleicher Höhe " + li.map(x => x.dy).join("/"));
    ok(li.every(x => Math.abs(x.mitteZumNamen) < 4), "Uhrzeit auf Höhe des Namens " + li.map(x => x.mitteZumNamen).join("/"));
    ok(li.every(x => x.rechts === 16 && x.zahlUnter && x.drin), "Uhrzeit rechts 16, rote Zahl darunter, alles in der Zeile");
    // 2 · Auswählen
    for (const name of ["Pia", "Maximilian-Alexander von Hohenstein"]) {
      await p.evaluate(nm => { friends.find(x => x.uid === "d-pia").name = nm; chatOpen("d-pia"); }, name); await p.waitForTimeout(700);
      await p.evaluate(() => chatSelStart("s4")); await p.waitForTimeout(400);
      const s = await p.evaluate(() => { const vw = document.documentElement.clientWidth, e = document.getElementById("chatSelNm"), x = document.getElementById("chatSelX"), r = e.getBoundingClientRect(), q = x.getBoundingClientRect(), cs = getComputedStyle(e), f = n => Math.round(n * 10) / 10; return { l: f(r.left), r: f(vw - r.right), top: f(r.top), xTop: f(q.top), h: f(r.height), abstandX: f(q.left - r.right), xR: f(vw - q.right), bg: cs.backgroundColor, kurz: e.scrollWidth > e.clientWidth, ell: cs.textOverflow, sichtbar: !e.hidden && r.width > 20, zurueckWeg: !document.querySelector(".ch-hd > .ch-bk[data-close]").offsetParent, pfWeg: !document.getElementById("chatPf").offsetParent }; });
      ok(s.sichtbar && Math.abs(s.l - s.r) < 0.6, `${name.length > 5 ? "langer Name" : "Name"} mittig ${s.l}/${s.r}`);
      ok(s.top === s.xTop && s.h === 44 && s.xR === 12, `Kasten so hoch und auf gleicher Höhe wie das ✕ (${s.top}/${s.xTop}, ${s.h})`);
      ok(s.abstandX >= 11.5 && s.l >= 11.5, `Abstand zum ✕ ${s.abstandX}, zum Rand ${s.l}`);
      ok(!/rgba\(0, 0, 0, 0\)|transparent/.test(s.bg), "Kasten hat einen Hintergrund " + s.bg);
      ok(name.length > 5 ? s.kurz && s.ell === "ellipsis" : !s.kurz, name.length > 5 ? "langer Name wird mit … gekürzt" : "kurzer Name ganz zu lesen");
      ok(s.zurueckWeg && s.pfWeg, "Zurück-Knopf und Profil-Kasten sind beim Auswählen weg");
      await p.evaluate(() => chatSelEnd()); await p.waitForTimeout(200);
      ok(await p.evaluate(() => document.getElementById("chatSelNm").hidden && !!document.getElementById("chatPf").offsetParent), "nach dem Beenden ist der Kopf wieder normal");
      // 3 · Suche
      if (name === "Pia") { await p.evaluate(() => chatFindOpen()); await p.waitForTimeout(400);
        const f = await p.evaluate(() => { const i = document.getElementById("chatFindIn"), s = getComputedStyle(i), c = document.createElement("canvas").getContext("2d"); c.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; return { ph: i.placeholder, tw: Math.round(c.measureText(i.placeholder).width), lang: Math.round(c.measureText("Im Chat suchen").width), w: i.clientWidth, fs: s.fontSize }; });
        ok(f.tw <= f.w, `Platzhalter „${f.ph}“ passt ins Feld (${f.tw} von ${f.w})`);
        ok(f.ph === (f.lang + 2 <= f.w ? "Im Chat suchen" : "Suchen"), `richtiger Platzhalter für die Breite: „${f.ph}“`);
        ok(w === 320 ? f.ph === "Suchen" : f.ph === "Im Chat suchen", `${w}: „${f.ph}“`);
        ok(f.fs === "16px", "Schrift im Suchfeld bleibt 16 px (kein Zoom beim Antippen)");
        await p.evaluate(() => chatFindClose()); }
      await p.evaluate(() => chatClose()); await p.waitForTimeout(500);
    }
    ok(!errs.length, "keine Fehler auf der Seite " + (errs[0] || ""));
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(fails ? `${fails} FEHLER von ${n}` : `ALLES OK · ${n} Prüfungen · 4 Größen · App und Safari`); process.exit(fails ? 1 : 0);
})();
