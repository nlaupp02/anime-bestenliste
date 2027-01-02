// V629: Prüft die Reihe „Neue Anime“ im News-Reiter.
// Teil 1 – Auswahlregeln des täglichen Laufs (tools/news.js, neuPick) mit erfundenen Einträgen: keine Fortsetzungen, nichts aus der Liste,
//          kein BL/GL, nur Crunchyroll/Netflix/Prime Video, nur die laufende Season, die 15 beliebtesten plus alle Romanzen, Handpflege aus tools/neu.json.
// Teil 2 – die echte App mit festen Beispieldaten und festem Datum (20.01.2027), in 4 Größen, als App und in Safari:
//          Reihenfolge, Marken („ab 6. Jan.“ vor dem Start, „Folge 3“ danach), die Zeile „Noch nicht in der Liste · Wertung folgt“ (V630),
//          vorläufige Wertung im gestrichelten Kreis, Priscilla-Modus, „Nur meine Titel“ (Reihe bleibt, V631), Fenster beim Antippen,
//          Knopf zur Serienseite nur nach dem Start, Hinweis ohne Trailer, unsaubere Daten (werden nie als HTML eingesetzt), Abstände.
// Aufruf: node tools/check-neu.js   (V=1 zeigt jeden Schritt)
const { chromium, devices } = require(process.env.PLAYWRIGHT || "/opt/npm-tools/node_modules/playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, "..");
let fails = 0, n = 0;
const ok = (c, t) => { n++; if (!c) { fails++; console.log("  ✗ " + t); } else if (process.env.V) console.log("  ✓ " + t); };

// ---------- Teil 1: Regeln ----------
(() => {
  const { neuPick, seasonName } = require("./news.js");
  const now = Date.UTC(2027, 0, 20, 11), L = (site, url) => ({ site, type: "STREAMING", url });
  const mk = (id, en, o = {}) => Object.assign({ id, idMal: id + 1, title: { english: en, romaji: o.ro || en }, synonyms: [], format: "TV", status: "NOT_YET_RELEASED", episodes: 12, duration: 24, startDate: { year: 2027, month: 1, day: 25 }, endDate: {}, nextAiringEpisode: null, averageScore: null, popularity: 1000, genres: ["Fantasy"], tags: [],
    coverImage: { large: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx" + id + "-a.jpg" }, trailer: { id: "abcdefghijk", site: "youtube" }, externalLinks: [L("Crunchyroll", "https://www.crunchyroll.com/series/GAAAAAAAA/x")], relations: { edges: [] } }, o);
  const media = [
    mk(1, "Romanze Eins", { genres: ["Action", "Comedy", "Ecchi", "Mystery", "Romance"], popularity: 30000, externalLinks: [L("Crunchyroll", "https://www.crunchyroll.com/fr/series/GABC123XY/romanze-eins")] }),
    mk(2, "Fortsetzung", { popularity: 90000, relations: { edges: [{ relationType: "PREQUEL", node: { id: 99, type: "ANIME", format: "TV" } }] } }),
    mk(3, "Steht in der Liste", { popularity: 90000 }),
    mk(4, "Mädchen-Romanze", { popularity: 90000, tags: [{ name: "Yuri", rank: 95 }] }),
    mk(5, "Jungs-Romanze", { popularity: 90000, tags: [{ name: "Boys' Love", rank: 80 }] }),
    mk(6, "Nur woanders", { popularity: 90000, externalLinks: [L("HIDIVE", "https://www.hidive.com/x")] }),
    mk(7, "Von Hand ausgeblendet", { popularity: 90000 }),
    mk(8, "Kurzformat", { popularity: 90000, duration: 4 }),
    mk(9, "Vorige Season läuft noch", { popularity: 90000, status: "RELEASING", startDate: { year: 2026, month: 10, day: 4 } }),
    mk(10, "Ohne Monat", { popularity: 90000, startDate: { year: 2027, month: null, day: null } }),
    mk(11, "Zu weit weg", { popularity: 90000, startDate: { year: 2027, month: 4, day: 3 } }),
    mk(12, "Netflix ohne Link, von Hand", { popularity: 20000, externalLinks: [] }),
    mk(13, "Läuft mit Wertung", { popularity: 15000, status: "RELEASING", startDate: { year: 2026, month: 12, day: 28 }, nextAiringEpisode: { airingAt: 1800000000, episode: 4 }, averageScore: 74, tags: [{ name: "Isekai", rank: 90 }], genres: ["Action", "Adventure", "Fantasy"] }),
    mk(14, "AniList sagt Romanze, von Hand nicht", { popularity: 50, genres: ["Fantasy", "Romance"] }),
    mk(15, "Von Hand Romanze", { popularity: 40, genres: ["Drama"] }),
    mk(16, "Steins;Gate Neu", { popularity: 90000 }),
    mk(17, "Gerade zu Ende", { popularity: 14000, status: "FINISHED", startDate: { year: 2027, month: 1, day: 1 }, endDate: { year: 2027, month: 1, day: 15 }, episodes: 6 }),
    mk(18, "Lange zu Ende", { popularity: 90000, status: "FINISHED", startDate: { year: 2026, month: 12, day: 10 }, endDate: { year: 2026, month: 12, day: 24 } }),
    mk(19, "Neuer Film", { popularity: 13000, format: "MOVIE", episodes: 1, duration: 100, externalLinks: [L("Netflix", "https://www.netflix.com/de/title/81999999")] }),
    mk(20, "Langer Name Der Gekürzt Wird", { popularity: 12000 }),
    ...Array.from({ length: 12 }, (_, i) => mk(100 + i, "Füller " + i, { popularity: 11000 - i })),
    mk(200, "Kleine Romanze auf Platz 20", { popularity: 10, genres: ["Romance"], externalLinks: [L("Amazon Prime Video", "https://www.amazon.de/dp/X")] }),
  ];
  const ov = { pf: { "Netflix ohne Link, von Hand": "nf", "Nur woanders": "" }, aus: ["Von Hand ausgeblendet"], rom: { "14": false, "Von Hand Romanze": true }, name: { "20": "Kurz" } };
  const r = neuPick(media, x => x.id === 3, ov, now), by = Object.fromEntries(r.map(x => [x[0], x])), ids = r.map(x => x[0]);
  ok(seasonName(now) === "Winter 2027" && seasonName(Date.UTC(2027, 3, 2)) === "Frühling 2027", "Name der Season");
  ok([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 16, 18].every(i => !ids.includes(i)), "Regeln: Fortsetzung, Liste, BL/GL, fremde Plattform, ausgeblendet, Kurzformat, vorige Season, ohne Monat, zu weit weg, Steins;Gate, lange zu Ende bleiben draußen – " + ids.filter(i => [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 16, 18].includes(i)));
  ok([1, 12, 13, 17, 19, 20].every(i => ids.includes(i)), "Regeln: die passenden Titel sind dabei");
  ok(r.filter(x => x[16] === 1).length === 15 && r.every(x => x[16] === 1 || x[6].split("|").includes("Romance")), "15 meisterwartete, dazu nur Romanzen");
  ok(ids.includes(200) && by[200][16] === 0 && by[200][5] === "pv" && ids.includes(15) && !ids.includes(14), "Romanzen außerhalb der 15: AniList und Handpflege (14 nicht, 15 und 200 ja)");
  ok(by[1][6] === "Romance|Action|Comedy" && by[1][15] === "https://www.crunchyroll.com/de/series/GABC123XY/romanze-eins", "Romanze steht vorn, Link zeigt auf die deutsche Serienseite: " + by[1][6] + " " + by[1][15]);
  ok(by[12][5] === "nf" && by[12][15] === "" && by[19][15] === "https://www.netflix.com/title/81999999" && by[19][13] === "F", "Plattform von Hand, Netflix-Link, Film");
  ok(by[13][6] === "Isekai|Action|Abenteuer" && by[13][10] === 74 && by[13][11] === 3 && by[13][14] === 1800000000, "laufende Serie: Genres, Wertung, gelaufene Folgen, nächster Termin");
  ok(by[17][11] === 6 && by[20][1] === "Kurz" && by[1][7] === "medium/bx1-a.jpg" && by[1][8] === "abcdefghijk", "fertige Serie zählt alle Folgen, Anzeigename von Hand, Cover-Pfad, Trailer");
  ok(JSON.stringify(r).length < 20000 && r.length <= 40, "Ergebnis bleibt klein");
})();

// ---------- Teil 2: App ----------
const NOW = Date.parse("2027-01-20T12:00:00+01:00"), ts = s => Math.floor(Date.parse(s) / 1000);
const CV = "medium/bx", LONG = "Kommt noch mit einem sehr langen Titel, der über zwei Zeilen hinausgeht und gekürzt werden muss";
const SAMPLE = [
  [1001, "Beste neue Serie", 2027, 1, 3, "cr", "Action|Fantasy", CV + "1001-a.jpg", "abcdefghijk", 5000, 82, 3, 12, "S", ts("2027-01-24T15:00:00Z"), "https://www.crunchyroll.com/de/series/GABCDEFGH/beste-neue-serie", 1],
  [1002, "Romanze läuft", 2027, 1, 9, "cr", "Romance|Comedy", CV + "1002-a.jpg", "bcdefghijkl", 3000, 71, 2, 0, "S", ts("2027-01-23T15:00:00Z"), "https://www.crunchyroll.com/de/series/GBBBBBBBB", 0],
  [1003, "Erst eine Folge", 2027, 1, 15, "nf", "Drama", CV + "1003-a.jpg", "", 2500, 75, 1, 12, "S", ts("2027-01-22T15:00:00Z"), "https://www.netflix.com/title/81234567", 1],
  [1004, LONG, 2027, 2, 4, "nf", "Abenteuer", CV + "1004-a.jpg", "cdefghijklm", 9000, 0, 0, 7, "S", ts("2027-02-04T08:00:00Z"), "https://www.netflix.com/title/81234568", 1],
  [1005, "Tag offen", 2027, 2, 0, "cr", "Fantasy|Isekai", "", "", 800, 0, 0, 0, "S", 0, "", 1],
  [1006, "Spätabends in Japan", 2027, 1, 22, "cr", "Romance|Drama", CV + "1006-a.jpg", "defghijklmn", 700, 0, 0, 12, "S", ts("2027-01-21T16:30:00Z"), "https://www.crunchyroll.com/de/series/GCCCCCCCC/spaet", 1],
  [1007, "Neuer Film", 2027, 1, 10, "nf", "Romance|Drama", CV + "1007-a.jpg", "efghijklmno", 600, 79, 1, 1, "F", 0, "https://www.netflix.com/title/81234569", 1],
  [1008, "Fertige Kurzserie", 2027, 1, 2, "pv", "Comedy", CV + "1008-a.jpg", "", 500, 68, 6, 6, "S", 0, "", 1],
  [1009, "<img src=x onerror=alert(1)>", 2027, 1, 5, "cr", "Action|<b>x</b>", "../../evil.jpg", "\"onload=alert(1)", 1, 50, 3, 12, "S", 0, "javascript:alert(1)", 1],
  [1010, "__LISTE__", 2027, 1, 5, "cr", "Action", CV + "1010-a.jpg", "", 1, 90, 5, 12, "S", 0, "", 1],
  [1011, "Falsche Plattform", 2027, 1, 5, "xx", "Action", "", "", 1, 90, 5, 12, "S", 0, "", 1],
  [1001, "Doppelt", 2027, 1, 5, "cr", "Action", "", "", 1, 90, 5, 12, "S", 0, "", 1],
  [1012, "Zu kurz"],
  "kein Eintrag",
];
const WANT = ["Beste neue Serie|Folge 3|Crunchyroll|8,2", "Neuer Film|Film|Netflix|7,9", "Fertige Kurzserie|6 Folgen|Prime Video|6,8", "<img src=x onerror=alert(1)>|Folge 3|Crunchyroll|5,0", "Erst eine Folge|Folge 1|Netflix|", "Spätabends in Japan|ab 21. Jan.|Crunchyroll|", LONG + "|ab 4. Feb.|Netflix|", "Tag offen|im Februar|Crunchyroll|"]; // V630: „ab …“ / „im …“
const WANT_P = ["Neuer Film|Film|Netflix|7,9", "Romanze läuft|Folge 2|Crunchyroll|7,1", "Spätabends in Japan|ab 21. Jan.|Crunchyroll|"];
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0]).replace(/^\/+/, "") || "index.html"); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.end(fs.readFileSync(f)); });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const b = await chromium.launch();
  for (const safari of [false, true]) for (const [w, h] of [[320, 568], [375, 667], [393, 852], [430, 932]]) {
    const tag = `${w} ${safari ? "Safari" : "App"}`, okT = (c, t) => ok(c, `${tag}: ${t}`);
    const ctx = await b.newContext({ ...devices["iPhone 13"], viewport: { width: w, height: safari ? h - 193 : h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: "Europe/Berlin", locale: "de-DE" });
    await ctx.addInitScript(([app, fake]) => { Object.defineProperty(navigator, "standalone", { get: () => app }); ["install-closed", "ach-info", "ach-re2", "chat-asked"].forEach(k => localStorage.setItem("cr-top100-" + k, "1")); localStorage.setItem("cr-top100-news-mode", JSON.stringify("all"));
      const D = Date, off = fake - D.now(); class F extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + off); } static now() { return D.now() + off; } } window.Date = F; }, [!safari, NOW]);
    const p = await ctx.newPage(), errs = []; let dialogs = 0; p.on("pageerror", e => errs.push(e.message)); p.on("dialog", d => { dialogs++; d.dismiss().catch(() => {}); });
    let evil = 0; await p.route(/evil/, r => { evil++; r.abort(); });
    await p.route(/googleapis|gstatic|firebase|workers\.dev|klipy|youtube|tvmaze|kitsu|graphql|githubusercontent|anilist|myanimelist|ytimg/, r => r.abort());
    await p.goto(`http://127.0.0.1:${srv.address().port}/index.html`); await p.waitForFunction(() => window.__appUp === true && !document.getElementById("boot"), null, { timeout: 30000 });
    await p.addStyleTag({ content: ".ach-ban{display:none!important}" });
    await p.evaluate(S => { air.n = S.map(x => Array.isArray(x) && x[1] === "__LISTE__" ? Object.assign(x.slice(), { 1: items[0].title }) : x); air.ns = "Winter 2027"; newsSig = ""; }, SAMPLE);
    await p.locator('[role=tab][data-view="news"]').first().click(); await p.waitForTimeout(700);
    const read = () => p.evaluate(() => { const s = document.querySelector("#news .nw-neu"); if (!s) return null; const vw = document.documentElement.clientWidth, f = n => Math.round(n * 10) / 10, r = e => e.getBoundingClientRect(), h = s.querySelector(".nw-h"), ul = s.querySelector("ul"), lis = [...ul.children], big = document.querySelector("#news .nw-big"), nx = s.nextElementSibling, st = lis.map(li => li.querySelector(".stamp")).find(Boolean);
      return { rows: lis.map(li => [li.querySelector(".tt").textContent, li.querySelector(".nn-d").textContent, li.querySelector(".nn-p").textContent, li.querySelector(".stamp") ? li.querySelector(".stamp").textContent : ""].join("|")), ids: lis.map(li => +li.dataset.nn),
        season: h.querySelector("i") ? h.querySelector("i").textContent : "", head: h.firstChild.textContent, sub: (s.querySelector(".nn-s") || {}).textContent || "", subGap: s.querySelector(".nn-s") ? [f(r(s.querySelector(".nn-s")).top - r(h).bottom), f(r(lis[0].querySelector(".sc")).top - r(s.querySelector(".nn-s")).bottom), f(r(s.querySelector(".nn-s")).left), r(s.querySelector(".nn-s")).height < 20, s.querySelector(".nn-s").scrollWidth <= s.querySelector(".nn-s").clientWidth] : null, dashed: st ? getComputedStyle(st).borderTopStyle : "", stIn: lis.filter(li => li.querySelector(".stamp")).every(li => { const a = r(li.querySelector(".stamp")), c = r(li.querySelector(".sc")); return a.right <= c.right + 6 && a.top >= c.top - 8; }),
        html: ul.querySelectorAll("b, img[src*='evil'], img[onerror], script").length, imgs: ul.querySelectorAll("img").length, nocv: lis.filter(li => !li.querySelector("img")).length,
        clamp: lis.every(li => r(li.querySelector(".tt")).height <= 32), badgeIn: lis.every(li => { const a = r(li.querySelector(".nn-d")), c = r(li.querySelector(".sc")); return a.left >= c.left && a.right <= c.right && a.bottom <= c.bottom; }),
        aria: lis.every(li => li.getAttribute("role") === "button" && li.tabIndex === 0 && li.getAttribute("aria-label").length > 8),
        abst: { ban: big ? f(r(h).top - r(big).bottom) : null, hL: f(r(h).left), sR: h.querySelector("i") ? f(vw - r(h.querySelector("i")).right) : null, hc: f(r(lis[0].querySelector(".sc")).top - r(h).bottom), cL: f(r(lis[0].querySelector(".sc")).left), nx: nx ? f(r(nx).top - Math.max(...lis.map(li => r(li).bottom))) : null, nxT: nx ? nx.tagName : "" },
        sw: document.documentElement.scrollWidth, vw, scroll: ul.scrollWidth > ul.clientWidth, first: document.querySelector("#news").firstElementChild === s || !!big }; });
    let d = await read();
    okT(!!d && d.head === "Neue Anime" && d.season === "Winter 2027", "Reihe steht da, mit Überschrift und Season");
    okT(!!d && d.sub === "Noch nicht in der Liste · Wertung folgt" && !!d.subGap && d.subGap[0] >= 2 && d.subGap[0] <= 5 && d.subGap[1] >= 12 && d.subGap[1] <= 16 && d.subGap[2] === 16 && d.subGap[3] && d.subGap[4], "V630: Zeile unter der Überschrift, einzeilig, am Rand 16 – " + JSON.stringify(d && [d.sub, d.subGap]));
    if (!d) { await ctx.close(); continue; }
    okT(JSON.stringify(d.rows) === JSON.stringify(WANT), "Titel, Reihenfolge, Marken, Plattform und vorläufige Wertung stimmen\n      ist:  " + JSON.stringify(d.rows) + "\n      soll: " + JSON.stringify(WANT));
    okT(d.dashed === "dashed" && d.stIn, "vorläufige Wertung im gestrichelten Kreis, sitzt am Cover");
    okT(d.html === 0 && d.nocv === 2 && evil === 0 && dialogs === 0, `unsaubere Daten werden nicht als HTML eingesetzt (${d.html}), kein fremdes Bild geladen (${evil}), ohne Cover: ${d.nocv}`);
    okT(d.clamp && d.badgeIn && d.aria, "Titel höchstens zwei Zeilen, Marke im Cover, als Knopf beschriftet");
    okT(d.sw === d.vw && d.scroll, "Seite nicht breiter als der Bildschirm, Reihe lässt sich wischen");
    okT(d.abst.hL === 16 && d.abst.sR === 16 && d.abst.cL === 16, `Ränder 16 (${d.abst.hL}/${d.abst.sR}/${d.abst.cL})`);
    okT((d.abst.ban === null || Math.abs(d.abst.ban - 20) <= 1) && d.abst.hc >= 28 && d.abst.hc <= 38 && (d.abst.nx === null || d.abst.nxT !== "H3" || Math.abs(d.abst.nx - 20) <= 1), `Abstände: Kachel→Überschrift ${d.abst.ban}, Überschrift→Cover ${d.abst.hc}, Reihe→nächste Überschrift ${d.abst.nx} (${d.abst.nxT})`);
    // Fenster
    const openId = async id => { await p.locator(`#nwNeu li[data-nn="${id}"]`).scrollIntoViewIfNeeded(); await p.locator(`#nwNeu li[data-nn="${id}"]`).tap(); await p.waitForTimeout(350); return p.evaluate(() => { const o = document.getElementById("trOv"), c = o.querySelector(".tr-card").getBoundingClientRect(), a = document.querySelector("#trAct a"); return { open: !o.hidden, title: document.getElementById("trTtl").textContent, meta: [...document.querySelectorAll("#trMt > span")].map(s => s.textContent), rt: (document.querySelector("#trMt .rt.nn") || {}).textContent || "", rtDash: document.querySelector("#trMt .rt.nn") ? getComputedStyle(document.querySelector("#trMt .rt.nn")).borderTopStyle : "", href: a ? a.getAttribute("href") : "", btn: a ? a.textContent.trim() : "", none: !!document.querySelector("#trVid .tr-no"), ext: (document.querySelector("#trVid a.tr-ext") || { getAttribute: () => "" }).getAttribute("href"), inView: c.left >= 0 && c.right <= innerWidth + 0.5, cv: !!document.querySelector("#trCv img"), acts: document.getElementById("trAct").children.length }; }); };
    const close = async () => { await p.locator("#trOv .tr-x").tap(); await p.waitForTimeout(250); return p.evaluate(() => document.getElementById("trOv").hidden); };
    let x = await openId(1001);
    okT(x.open && x.title === "Beste neue Serie" && x.rt === "8,2" && x.rtDash === "dashed" && x.meta.join("|") === "8,2|vorläufig · nach 3 Folgen|Action · Fantasy|Crunchyroll", "Fenster mit vorläufiger Wertung: " + x.meta.join("|"));
    okT(x.href === "https://www.crunchyroll.com/de/series/GABCDEFGH/beste-neue-serie" && x.btn === "Auf Crunchyroll öffnen" && x.ext === "https://www.youtube.com/watch?v=abcdefghijk" && x.inView && x.cv, "Knopf zur Serienseite, Trailer, Fenster im Bild");
    okT(await close(), "Fenster schließt");
    x = await openId(1003);
    okT(x.open && x.meta.join("|") === "Läuft · Folge 1|Drama|Netflix" && x.none && x.href === "https://www.netflix.com/title/81234567" && x.btn === "Auf Netflix öffnen", "eine Folge: noch keine Wertung, Hinweis „Noch kein Trailer“, Netflix-Knopf – " + x.meta.join("|"));
    await close();
    x = await openId(1004);
    okT(x.open && x.meta.join("|") === "Start am Do., 4. Februar|Abenteuer|Netflix" && x.href === "" && x.acts === 0 && x.inView, "noch nicht gestartet: Startdatum, kein Knopf zur Serienseite – " + x.meta.join("|"));
    await close();
    x = await openId(1006);
    okT(x.meta[0] === "Start am Do., 21. Januar", "Start in deutscher Zeit (Japan: 22.) – " + x.meta[0]);
    await close();
    x = await openId(1005);
    okT(x.meta.join("|") === "Start im Februar|Fantasy · Isekai|Crunchyroll" && x.none && !x.cv && x.acts === 0, "Tag offen, ohne Cover und Trailer – " + x.meta.join("|"));
    await close();
    x = await openId(1007);
    okT(x.meta.join("|") === "7,9|vorläufig|Romance · Drama|Netflix" && x.btn === "Auf Netflix öffnen", "Film – " + x.meta.join("|"));
    await close();
    x = await openId(1008);
    okT(x.meta.join("|") === "6,8|vorläufig · nach 6 Folgen|Comedy|Prime Video" && x.href === "" && x.none, "fertige Kurzserie auf Prime Video, ohne Link – " + x.meta.join("|"));
    await close();
    x = await openId(1009);
    okT(x.title === "<img src=x onerror=alert(1)>" && x.meta.join("|") === "5,0|vorläufig · nach 3 Folgen|Action|Crunchyroll" && x.href === "" && x.none && !x.cv && dialogs === 0 && evil === 0, "unsaubere Daten im Fenster: nur Text, kein Link, kein Bild");
    await close();
    // Tastatur
    await p.locator('#nwNeu li[data-nn="1001"]').focus(); await p.keyboard.press("Enter"); await p.waitForTimeout(300);
    okT(await p.evaluate(() => !document.getElementById("trOv").hidden && document.getElementById("trTtl").textContent === "Beste neue Serie"), "Eingabetaste öffnet das Fenster");
    await close();
    // Danach der Trailer eines Listentitels: alles wie vorher
    const lt = await p.evaluate(() => { const k = Object.keys(TRAILER).find(k => items.some(x => x.key === k)), it = items.find(x => x.key === k); const r = trOpen(k); return { r, title: document.getElementById("trTtl").textContent, want: it.title, rt: (document.querySelector("#trMt .rt") || {}).textContent, wantRt: fmt(it.mine), nn: !!document.querySelector("#trMt .rt.nn"), none: !!document.querySelector("#trVid .tr-no"), acts: document.getElementById("trAct").children.length, neu: trNew }; });
    okT(lt.r === true && lt.title === lt.want && lt.rt === lt.wantRt && !lt.nn && !lt.none && lt.acts >= 2 && lt.neu === null, "Trailer eines Listentitels danach wie gewohnt (Wertung, Knöpfe, kein Hinweis)");
    await close();
    // V631: „Nur meine Titel“ filtert nur die Neuigkeiten zu Listentiteln – die Reihe bleibt stehen (unverändert, an derselben Stelle)
    await p.locator("#newsSeg .nw-sw").tap(); await p.waitForTimeout(400);
    d = await read(); const mine = await p.evaluate(() => ({ an: document.querySelector("#newsSeg .nw-sw").getAttribute("aria-checked") === "true", erste: (document.querySelector("#news").firstElementChild || {}).className || "", leer: !!document.querySelector("#news .nw-empty"), vorLeer: (() => { const s = document.querySelector("#news .nw-neu"), e = document.querySelector("#news .nw-empty"); return !s || !e || !!(s.compareDocumentPosition(e) & 4); })() }));
    okT(mine.an && !!d && JSON.stringify(d.rows) === JSON.stringify(WANT) && d.abst.hL === 16 && d.abst.cL === 16 && d.sw === d.vw && mine.vorLeer, "„Nur meine Titel“ an: Reihe steht weiter da, vor dem Hinweis auf leere Neuigkeiten – " + JSON.stringify(mine));
    await p.locator("#newsSeg .nw-sw").tap(); await p.waitForTimeout(400);
    d = await read(); okT(!!d && d.rows.length === WANT.length, "Schalter zurück: Reihe unverändert");
    // Priscilla-Modus: nur Romanzen, dann alle (auch die nicht meisterwartete)
    await p.evaluate(() => { prisc = true; newsSig = ""; renderNews(); }); await p.waitForTimeout(300);
    d = await read(); okT(!!d && JSON.stringify(d.rows) === JSON.stringify(WANT_P), "Priscilla-Modus: nur die Romanzen – " + JSON.stringify(d && d.rows));
    await p.evaluate(() => { prisc = false; newsSig = ""; renderNews(); }); await p.waitForTimeout(200);
    // Ohne Daten: keine Reihe, keine leere Überschrift
    await p.evaluate(() => { air.n = []; newsSig = ""; renderNews(); }); await p.waitForTimeout(200);
    okT((await read()) === null && await p.evaluate(() => !document.querySelector("#news .nw-neu") && !!document.querySelector("#news").children.length), "ohne neue Anime steht keine leere Reihe da");
    await p.evaluate(() => { air.n = "kaputt"; newsSig = ""; renderNews(); }); await p.waitForTimeout(150);
    okT((await read()) === null, "kaputte Daten: keine Reihe, kein Fehler");
    okT(!errs.length && dialogs === 0, "keine Fehler auf der Seite " + (errs[0] || ""));
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(fails ? `${fails} FEHLER von ${n}` : `ALLES OK · ${n} Prüfungen · Regeln und App · 4 Größen · App und Safari`); process.exit(fails ? 1 : 0);
})();
