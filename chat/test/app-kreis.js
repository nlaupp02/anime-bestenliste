// V614: Kreis – Fotos, Videos und Dateien kann nur schicken, wer der Betreiber ist oder mit ihm befreundet ist. Text geht für alle.
// Drei Handys gegen den echten Dienst (worker.js in miniflare): Nico (Betreiber), Lara (Freundin von Nico), Lucas (nur mit Lara befreundet).
// Aufruf: node chat/test/app-kreis.js   · INDEX=/pfad/index.html nimmt eine andere App-Fassung · SHOT=/ordner speichert Bilder von Lucas' Handy · W=393 H=852
const path = require('path'), fs = require('fs'), http = require('http'), crypto = require('crypto');
const REPO = path.resolve(__dirname, '../..'); process.chdir(path.join(REPO, 'chat')); // miniflare startet nur aus dem chat-Ordner sauber
const { Miniflare } = require(path.join(REPO, 'chat/node_modules/miniflare'));
const pw = require(process.env.PLAYWRIGHT || '/opt/npm-tools/node_modules/playwright');
const INDEX = process.env.INDEX || path.join(REPO, 'index.html'), SHOT = process.env.SHOT || '', VW = +(process.env.W || 393), VH = +(process.env.H || 852), ALT = !!process.env.ALT; // ALT: Fassung vor V614 (nur fürs Vorher-Bild)
const APP_TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg' };
const appSrv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const f = u === '/chat.html' || u === '/' ? INDEX : path.join(REPO, decodeURIComponent(u));
  if (!f.startsWith(REPO) && f !== INDEX || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': APP_TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(8765, '127.0.0.1');
const URL_APP = 'http://127.0.0.1:8765/chat.html', URL_SRV = 'http://127.0.0.1:8799';
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const b64u = b => Buffer.from(b).toString('base64url');
const token = sub => { const now = Math.floor(Date.now() / 1000), h = b64u(JSON.stringify({ alg: 'RS256', kid: 'k1' })), c = b64u(JSON.stringify({ iss: 'https://securetoken.google.com/anime-bestenliste', aud: 'anime-bestenliste', sub, iat: now - 5, exp: now + 3600 })); return h + '.' + c + '.' + b64u(crypto.sign('RSA-SHA256', Buffer.from(h + '.' + c), privateKey)); };
let fails = 0; const ok = (c, t) => { if (!c) { fails++; console.log('  ✗ ' + t); } else if (process.env.V) console.log('  ✓ ' + t); };
const TEXT = 'Fotos, Videos und Dateien gehen nur für Freunde von Nico.';
(async () => {
  const mf = new Miniflare({ modules: true, scriptPath: REPO + '/chat/worker/worker.js', compatibilityDate: '2025-09-01', host: '127.0.0.1', port: 8799, r2Buckets: ['BLOBS'],
    durableObjects: { ROOM: { className: 'Room', useSQLite: true }, USER: { className: 'User', useSQLite: true }, QUOTA: { className: 'Quota', useSQLite: true }, FILES: { className: 'Files', useSQLite: true } },
    bindings: { FB_PROJECT: 'anime-bestenliste', ORIGINS: 'https://nlaupp02.github.io', FB_JWKS_JSON: JSON.stringify({ keys: [jwk] }), PASS_FROM: '0', OWNER_UID: 'nico',
      FB_LISTS_JSON: JSON.stringify({ lara: ['nico', 'lucas'], lucas: ['lara'] }), FB_FRIENDS_JSON: JSON.stringify({ nico: 1, lara: 2, lucas: 1 }) } });
  await mf.ready;
  const br = await pw.chromium.launch(); const errs = [];
  const phone = async (uid, fr) => {
    const ctx = await br.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx.route(/anilist\.co|myanimelist\.net|googleapis|gstatic|firebaseio|workers\.dev|tvmaze|kitsu|graphql|githubusercontent/, r => r.abort());
    await ctx.addInitScript(t => { window.__chatTest = t; Object.defineProperty(navigator, 'standalone', { get: () => true }); try { ['install-closed', 'ach-info', 'ach-re2', 'chat-asked'].forEach(k => localStorage.setItem('cr-top100-' + k, '1')); } catch (e) {} },
      { url: URL_SRV, uid, token: token(uid), friends: fr.map(f => ({ uid: f[0], name: f[1], av: f[2] || 'mitsuri', seen: [], ach: [], achP: [] })) });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(uid + ': ' + e)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|setAppBadge/.test(m.text())) errs.push(uid + ' console: ' + m.text().slice(0, 200)); });
    const net = { pass: 0, put: 0 }; p.on('request', q => { const u = q.url(); if (!u.startsWith(URL_SRV)) return; if (/\/v1\/pass$/.test(u) && q.method() === 'POST') net.pass++; if (/\/b\/[^/]+$/.test(u) && q.method() === 'PUT') net.put++; });
    await p.goto(URL_APP); await p.waitForFunction(() => typeof chatNet === 'object' && ['on', 'pin', 'setup'].includes(chatNet.state), null, { timeout: 30000 });
    return { ctx, p, net };
  };
  const W = (p, fn, arg, t) => p.waitForFunction(fn, arg, { timeout: t || 8000 }).then(() => true, () => false);
  const pin = async (p, v) => { await p.fill('#suPin', v); await p.click('#suGo'); await p.waitForFunction(() => chatSu.step === 2); await p.fill('#suPin', v); await p.click('#suGo'); };
  const open = async (X, uid, code) => { await X.p.evaluate(u => chatOpen(u), uid); if (code) { await W(X.p, () => !!document.querySelector('#suPin')); await pin(X.p, code); } return W(X.p, u => chatUid === u && chatNet.gate() === '', uid, 15000); };
  const say = (p, x) => p.evaluate(x => { const i = document.querySelector('#chatIn'); i.value = x; i.dispatchEvent(new Event('input', { bubbles: true })); chatSubmit(); }, x);
  const photo = (p, hue) => p.evaluate(async hue => { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const g = c.getContext('2d'); for (let i = 0; i < 200; i++) { g.fillStyle = `hsl(${hue + i * 3},65%,${28 + i % 40}%)`; g.fillRect((i * 97) % 1200, (i * 61) % 900, 300, 220); } const b = await new Promise(r => c.toBlob(r, 'image/jpeg', .9)); await chatPhotos([new File([b], 'foto.jpg', { type: 'image/jpeg' })]); chatPvSend(); }, hue);
  const shot = async (p, name) => { if (SHOT) { await p.addStyleTag({ content: '.ach-ban{display:none!important}' }); fs.mkdirSync(SHOT, { recursive: true }); await p.screenshot({ path: path.join(SHOT, VW + '_' + name + '.png') }); } };
  try {
    const A = await phone('nico', [['lara', 'Lara']]), B = await phone('lara', [['nico', 'Nico', 'gojo'], ['lucas', 'Lucas', 'zoro']]), C = await phone('lucas', [['lara', 'Lara']]);
    ok(await open(A, 'lara', '482913'), 'Nico: Chat mit Lara offen'); ok(await open(B, 'nico', '770031'), 'Lara: Chat mit Nico offen'); ok(await open(C, 'lara', '135790'), 'Lucas: Chat mit Lara offen');
    // 1 Der Betreiber selbst: Foto geht
    await photo(A.p, 10);
    ok(await W(B.p, () => chatConv('nico').m.some(x => x.t === 'img' && x.from === 'nico' && x.im && x.im.length === 1), null, 20000), 'Nico (Betreiber) schickt ein Foto: kommt bei Lara an');
    ok(A.net.pass === 1 && A.net.put >= 1, 'Nico: ein Pass geholt, hochgeladen (' + A.net.pass + '/' + A.net.put + ')');
    // 2 Lara (mit Nico befreundet) schreibt mit Lucas: Text und Foto gehen
    ok(await open(B, 'lucas'), 'Lara: Chat mit Lucas offen');
    await say(B.p, 'Hi Lucas'); ok(await W(C.p, () => /Hi Lucas/.test(document.querySelector('#chatMs').textContent)), 'Lara → Lucas: Text kommt an');
    ok(B.net.pass === 0, 'Lara: für Text wird kein Pass geholt (' + B.net.pass + ')');
    await photo(B.p, 140);
    ok(await W(C.p, () => chatConv('lara').m.some(x => x.t === 'img' && x.from === 'lara' && x.im && x.im.length === 1), null, 20000), 'Lara (Freundin von Nico) → Lucas: Foto kommt an – ansehen darf es jeder');
    ok(await W(C.p, () => !!document.querySelector('#chatMs .ch-b img, #chatMs .ch-im img, #chatMs img')), 'Lucas: sieht das Foto von Lara');
    // 3 Lucas (nur mit Lara befreundet, nicht mit Nico): Text geht
    await say(C.p, 'Hallo Lara'); ok(await W(B.p, () => /Hallo Lara/.test(document.querySelector('#chatMs').textContent)), 'Lucas → Lara: Text kommt an');
    ok(C.net.pass === 0 && C.net.put === 0, 'Lucas: für Text wird der Dienst nicht nach einem Pass gefragt (' + C.net.pass + ')');
    // 4 Lucas will ein Foto schicken: wird klar abgelehnt, nichts wird hochgeladen, nichts hängt
    await photo(C.p, 250);
    if (ALT) { await C.p.waitForTimeout(3500); await shot(C.p, 'vorher'); throw new Error('nur Vorher-Bild'); }
        ok(await W(C.p, () => !chatConv('lara').m.some(x => x.t === 'img' && x.from === 'me') && document.querySelectorAll('#chatMs .ch-b.pic').length === 1, null, 10000), 'Lucas: das Foto verschwindet wieder aus dem Chat (steht nicht für immer mit der Uhr da)');
    ok(await W(C.p, t => { const e = document.querySelector('#toast'); return e && !e.hidden && e.textContent === t; }, TEXT), 'Lucas: Hinweis „' + TEXT + '“');
    ok(await C.p.evaluate(() => { const e = document.querySelector('#toast'), r = e.getBoundingClientRect(); return r.left >= 4 && r.right <= innerWidth - 4 && r.top > 0 && r.bottom < innerHeight && e.scrollWidth <= e.clientWidth + 1; }), 'Lucas: Hinweis passt ganz auf den Bildschirm');
    await C.p.waitForTimeout(350); await shot(C.p, 'nachher');
    ok(C.net.pass === 1 && C.net.put === 0, 'Lucas: einmal nach dem Pass gefragt, nichts hochgeladen (' + C.net.pass + '/' + C.net.put + ')');
    ok(await C.p.evaluate(() => !chatDB.q.length), 'Lucas: Postausgang ist leer');
    // 5 Text danach geht sofort weiter
    await say(C.p, 'Text geht noch'); ok(await W(B.p, () => /Text geht noch/.test(document.querySelector('#chatMs').textContent)), 'Lucas → Lara: Text direkt danach kommt an');
    await B.p.waitForTimeout(800); ok(await B.p.evaluate(() => !chatConv('lucas').m.some(x => x.t === 'img' && x.from === 'lucas')), 'Lara: von Lucas ist kein Foto angekommen');
    // 6 nochmal versuchen: wieder derselbe Hinweis, wieder nichts hochgeladen
    await C.p.evaluate(() => { document.querySelector('#toast').hidden = true; }); await photo(C.p, 300);
    ok(await W(C.p, t => { const e = document.querySelector('#toast'); return e && !e.hidden && e.textContent === t; }, TEXT, 10000), 'Lucas: zweiter Versuch – wieder der Hinweis');
    ok(C.net.put === 0 && await C.p.evaluate(() => !chatDB.q.length && !chatConv('lara').m.some(x => x.t === 'img' && x.from === 'me')), 'Lucas: wieder nichts hochgeladen, nichts hängt, kein eigenes Foto im Chat');
    ok(await C.p.evaluate(() => { const m = chatConv('lara').m; return m.filter(x => x.t === 'img').length === 1 && m.some(x => x.x === 'Hallo Lara') && m.some(x => x.x === 'Text geht noch') && m.some(x => x.x === 'Hi Lucas'); }), 'Lucas: alle anderen Nachrichten und das Foto von Lara sind noch da');
    // 7 der Hinweis verschwindet von selbst
    ok(await W(C.p, () => document.querySelector('#toast').hidden, null, 9000), 'Lucas: Hinweis geht nach ein paar Sekunden weg');
    // 8 Nico und Lara merken nichts: Foto von Lara an Nico geht weiter
    ok(await open(B, 'nico'), 'Lara: zurück im Chat mit Nico'); await photo(B.p, 60);
    ok(await W(A.p, () => chatConv('lara').m.some(x => x.t === 'img' && x.from === 'lara' && x.im && x.im.length === 1), null, 20000), 'Lara → Nico: Foto kommt an');
    ok(B.net.pass === 1, 'Lara: ihr Pass wurde nur einmal geholt (' + B.net.pass + ')');
    ok(!errs.length, 'keine Fehler in der Seite: ' + errs.slice(0, 3).join(' | '));
  } catch (e) { if (!ALT) { fails++; console.log('ABBRUCH: ' + String(e.message).split('\n')[0]); } }
  await br.close(); await mf.dispose(); appSrv.close();
  console.log(ALT ? 'Vorher-Bild gespeichert' : fails ? fails + ' FEHLER' : 'ALLES OK · Kreis: Medien nur für Nico und seine Freunde, Text für alle · ' + VW + ' px');
  process.exit(fails ? 1 : 0);
})();
