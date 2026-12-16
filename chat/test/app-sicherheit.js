// Sicherheit: ein böswilliger „Freund“ schickt präparierte Pakete an Nicos App. Nichts davon darf ausgeführt, eingeschleust oder für Nico zerstörerisch sein.
const path = require('path'), fs = require('fs'), http = require('http');
const REPO = path.resolve(__dirname, '../..'); process.chdir(path.join(REPO, 'chat')); // miniflare startet nur aus dem chat-Ordner sauber
const { Miniflare } = require(path.join(REPO, 'chat/node_modules/miniflare'));
// Die App selbst (index.html aus dem Repo, unter /chat.html) – vorher musste dafür ein eigener Server laufen
const APP_TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg' };
const appSrv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const f = path.join(REPO, u === '/chat.html' || u === '/' ? 'index.html' : decodeURIComponent(u));
  if (!f.startsWith(REPO) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': APP_TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(8765, '127.0.0.1');
const pw = require('/opt/npm-tools/node_modules/playwright'), crypto = require('crypto');
const E2E = require(path.join(REPO, 'chat/client/e2e.js'));
const URL_APP = 'http://127.0.0.1:8765/chat.html', SRV = 'http://127.0.0.1:8799';
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const b64u = b => Buffer.from(b).toString('base64url');
const token = sub => { const now = Math.floor(Date.now() / 1000), h = b64u(JSON.stringify({ alg: 'RS256', kid: 'k1' })), c = b64u(JSON.stringify({ iss: 'https://securetoken.google.com/anime-bestenliste', aud: 'anime-bestenliste', sub, iat: now - 5, exp: now + 3600 })); return h + '.' + c + '.' + b64u(crypto.sign('RSA-SHA256', Buffer.from(h + '.' + c), privateKey)); };
let fails = 0; const ok = (c, t) => { if (!c) { fails++; console.log('  ✗ ' + t); } else if (process.env.V) console.log('  ✓ ' + t); };
(async () => {
  const mf = new Miniflare({ modules: true, scriptPath: REPO + '/chat/worker/worker.js', compatibilityDate: '2025-09-01', host: '127.0.0.1', port: 8799,
    durableObjects: { ROOM: { className: 'Room', useSQLite: true }, USER: { className: 'User', useSQLite: true }, QUOTA: { className: 'Quota', useSQLite: true }, FILES: { className: 'Files', useSQLite: true } },
    bindings: { FB_PROJECT: 'anime-bestenliste', ORIGINS: 'https://nlaupp02.github.io', FB_JWKS_JSON: JSON.stringify({ keys: [jwk] }), PASS_FROM: '99999999999999' } });
  await mf.ready;
  const br = await pw.chromium.launch(); const errs = [];
  try {
    // der böswillige Freund „mal“ (reines Skript, kein Browser)
    const mal = await E2E.newIdentity();
    await fetch(SRV + '/v1/key', { method: 'PUT', headers: { authorization: 'Bearer ' + token('mal'), 'content-type': 'application/json' }, body: JSON.stringify({ pub: mal.pub }) });
    const ctx = await br.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx.addInitScript(t => { window.__chatTest = t; }, { url: SRV, uid: 'nico', token: token('nico'), friends: [{ uid: 'mal', name: 'Mal<img src=x onerror=window.__xss=9>', av: '', seen: [], ach: [], achP: [] }] });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e))); p.on('dialog', d => { errs.push('Dialog: ' + d.message()); d.dismiss(); });
    await p.goto(URL_APP); await p.waitForFunction(() => typeof chatNet === 'object' && chatNet.state === 'on', null, { timeout: 20000 });
    await p.evaluate(() => chatOpen('mal')); await p.waitForFunction(() => !!document.querySelector('#suPin'));
    for (const st of [1, 2]) { await p.fill('#suPin', '482913'); await p.click('#suGo'); if (st === 1) await p.waitForFunction(() => chatSu.step === 2); }
    await p.waitForFunction(() => chatUid === 'mal', null, { timeout: 15000 });
    const nicoPub = (await (await fetch(SRV + '/v1/key/nico')).json()).pub, pr = await E2E.pair(mal, nicoPub);
    const post = async ev => (await (await fetch(SRV + '/v1/r/' + pr.room + '/m', { method: 'POST', body: await E2E.seal(pr, ev) })).json()).seq;
    const W = (fn, arg, t) => p.waitForFunction(fn, arg, { timeout: t || 8000 }).then(() => true, () => false);
    const X = '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script><svg onload="window.__xss=3">';
    // Nico schreibt selbst etwas (das darf der andere später weder löschen noch leeren)
    await p.evaluate(() => { const i = document.querySelector('#chatIn'); i.value = 'meine Nachricht'; chatSubmit(); });
    await W(() => { const c = chatConv('mal'); return c.m.length === 1 && !c.m[0].q; });
    const mineK = await p.evaluate(() => chatConv('mal').m[0].k);
    // 1 Text mit eingeschleustem HTML
    const id1 = E2E.id(); await post({ i: id1, t: 'm', k: 'txt', ts: Date.now(), x: X + ' https://example.com/"onmouseover="window.__xss=4' });
    ok(await W(k => chatConv('mal').m.some(m => m.k === k), id1), 'Text mit HTML kommt als Nachricht an');
    ok(await p.evaluate(() => !window.__xss && !document.querySelector('#chatMs img[src="x"], #chatMs script, #chatMs svg[onload], #chatMs [onmouseover]')), 'HTML im Text wird nicht ausgeführt und nicht eingebaut');
    ok(await p.evaluate(() => [...document.querySelectorAll('#chatMs a.ch-a')].every(a => /^https?:\/\//.test(a.getAttribute('href')) && !a.hasAttribute('onmouseover'))), 'Links: nur http/https, keine eingeschleusten Eigenschaften');
    // 2 kaputte Kennungen, falsche Typen, riesiger Text
    const before = await p.evaluate(() => chatConv('mal').m.length);
    for (const ev of [{ i: 'kurz', t: 'm', x: 'a' }, { i: '"><img src=x onerror=window.__xss=5>', t: 'm', x: 'a' }, { i: {}, t: 'm', x: {} }, { t: 'm', x: 'ohne Kennung' }, { i: E2E.id(), t: 'm', k: 'img', im: 'kein Feld' }, { i: E2E.id(), t: 'm', k: 'img', im: [{ b: '"><img src=x onerror=window.__xss=6>', kk: 'x' }] }, { i: E2E.id(), t: 'm', k: 'file', fl: 5 }, { i: E2E.id(), t: 'unbekannt' }, { i: E2E.id(), t: 'rx', r: {}, e: X }, { i: E2E.id(), t: 'm', k: 'tip', id: X }]) await post(ev);
    const big = E2E.id(); await post({ i: big, t: 'm', x: 'A'.repeat(60000) });
    ok(await W(k => chatConv('mal').m.some(m => m.k === k), big), 'riesiger Text kommt an');
    ok(await p.evaluate(k => chatConv('mal').m.find(m => m.k === k).x.length === 4000, big), 'riesiger Text wird auf 4000 Zeichen gekürzt');
    const after = await p.evaluate(() => chatConv('mal').m.map(m => [m.t, String(m.x).slice(0, 40)]));
    ok(after.length === before + 2 && after.some(a => /Anime-Tipp/.test(a[1])), 'kaputte Pakete werden verworfen (nur der unbekannte Tipp bleibt als Text): ' + (after.length - before) + ' neu');
    ok(await p.evaluate(() => !window.__xss && !document.querySelector('#chatMs img[src="x"]')), 'nichts eingeschleust nach den kaputten Paketen');
    // 3 Datei und Foto mit gefährlichem Typ und Namen
    const html = Buffer.from('<script>parent.__xss=7</script>'), s1 = await E2E.sealBlob(html), b1 = E2E.id(), s2 = await E2E.sealBlob(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')), b2 = E2E.id();
    for (const [b, s] of [[b1, s1], [b2, s2]]) await fetch(SRV + '/v1/r/' + pr.room + '/b/' + b, { method: 'PUT', body: s.data });
    const idF = E2E.id(), idI = E2E.id();
    await post({ i: idF, t: 'm', k: 'file', ts: Date.now(), x: '', fl: { b: b1, kk: s1.key, n: '<b onclick=window.__xss=8>böse</b>.html', s: html.length, ty: 'text/html' } });
    await post({ i: idI, t: 'm', k: 'img', ts: Date.now(), x: '', im: [{ b: b2, kk: s2.key, w: 100, h: 100, s: 60, ty: 'image/svg+xml' }] });
    ok(await W(k => chatConv('mal').m.some(m => m.k === k), idI), 'Datei und Foto angekommen');
    const types = await p.evaluate(async ([b1, b2]) => { const f = await chatBlobs.get(b1), i = await chatBlobs.get(b2); return [f && f.type, i && i.type]; }, [b1, b2]);
    ok(types[0] === 'application/octet-stream', 'HTML-Datei wird nur als neutrale Datei abgelegt (' + types[0] + ')');
    ok(types[1] === 'image/jpeg', 'SVG als Foto wird nicht als SVG behandelt (' + types[1] + ')');
    ok(await p.evaluate(() => !window.__xss && !document.querySelector('#chatMs b[onclick]') && /böse/.test(document.querySelector('#chatMs').textContent)), 'Dateiname mit HTML steht nur als Text da');
    // 4 der andere darf Nicos Nachricht nicht löschen und Nicos Chat nicht leeren
    await post({ i: E2E.id(), t: 'd', r: mineK }); await post({ i: E2E.id(), t: 'cl' });
    const mark = E2E.id(); await post({ i: mark, t: 'm', x: 'Marke' }); await W(k => chatConv('mal').m.some(m => m.k === k), mark);
    ok(await p.evaluate(k => { const m = chatConv('mal').m.find(x => x.k === k); return m && !m.del && m.x === 'meine Nachricht'; }, mineK), 'fremdes „löschen“ löscht Nicos Nachricht nicht');
    ok(await p.evaluate(() => chatConv('mal').m.length > 3), 'fremdes „Chat leeren“ leert Nicos Chat nicht');
    // 5 dasselbe Paket noch einmal (Wiederholung) → keine doppelte Nachricht
    const once = E2E.id(), pk = await E2E.seal(pr, { i: once, t: 'm', x: 'nur einmal' });
    for (let i = 0; i < 3; i++) await fetch(SRV + '/v1/r/' + pr.room + '/m', { method: 'POST', body: pk });
    const end1 = E2E.id(); await post({ i: end1, t: 'm', x: 'Ende 1' }); await W(k => chatConv('mal').m.some(m => m.k === k), end1);
    ok(await p.evaluate(k => chatConv('mal').m.filter(m => m.k === k).length === 1, once), 'wiederholtes Paket erscheint nur einmal');
    // 6 Müll und fremd verschlüsselte Pakete im Raum (jemand kennt die Raum-Nummer, aber nicht den Schlüssel)
    const other = await E2E.pair(await E2E.newIdentity(), nicoPub);
    await fetch(SRV + '/v1/r/' + pr.room + '/m', { method: 'POST', body: crypto.randomBytes(256) });
    await fetch(SRV + '/v1/r/' + pr.room + '/m', { method: 'POST', body: await E2E.seal(other, { i: E2E.id(), t: 'm', x: 'fremd' }) });
    const end2 = E2E.id(); await post({ i: end2, t: 'm', x: 'Ende 2' });
    ok(await W(k => chatConv('mal').m.some(m => m.k === k), end2), 'nach Müll im Raum kommen echte Nachrichten weiter an');
    ok(await p.evaluate(() => !chatConv('mal').m.some(m => m.x === 'fremd')), 'fremd verschlüsseltes Paket wird nicht angezeigt');
    // 7 Hinweis (Toast) und Freundesliste bei geschlossenem Chat: Text mit HTML bleibt Text
    await p.evaluate(() => chatClose(true)); await p.waitForTimeout(300);
    await post({ i: E2E.id(), t: 'm', ts: Date.now(), x: X });
    // seit der Nachrichten-Leiste oben (chatBan) kommt der Hinweis dort statt unten als kleiner Hinweis (#toast)
    ok(await W(() => { const b = document.querySelector('#chatBan'); return !!b && !b.hidden && /img src=x/.test(b.textContent) && !b.querySelector('img[src="x"]'); }), 'Hinweis (Leiste oben) zeigt den Text als Text');
    ok(await p.evaluate(() => !window.__xss && !document.querySelector('#toast img, #toast script')), 'Hinweis: nichts eingeschleust (auch nicht über den Namen des Freundes)');
    await p.evaluate(() => { state.view = 'seen'; frListOpen && frListOpen(); }).catch(() => {});
    await p.waitForTimeout(500);
    ok(await p.evaluate(() => !window.__xss && !document.querySelector('#frList img[src="x"]')), 'Freundesliste: Vorschau-Text und Name nicht eingeschleust');
    ok(!errs.length, 'keine Fehler und keine Dialoge in der Seite: ' + errs.slice(0, 3).join(' | '));
  } catch (e) { fails++; console.log('ABBRUCH: ' + String(e.message).split('\n')[0]); }
  await br.close(); await mf.dispose(); appSrv.close();
  console.log(fails ? fails + ' FEHLER' : 'ALLES OK · Sicherheit: präparierte Pakete');
  process.exit(fails ? 1 : 0);
})();
