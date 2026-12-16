// Echter Chat, zwei Handys (Nico, Lara) + neues Handy, gegen den Dienst in miniflare
const path = require('path'), fs = require('fs'), http = require('http');
const REPO = path.resolve(__dirname, '../..'); process.chdir(path.join(REPO, 'chat')); // miniflare startet nur aus dem chat-Ordner sauber
const { Miniflare } = require(path.join(REPO, 'chat/node_modules/miniflare'));
// Die App selbst (index.html aus dem Repo, unter /chat.html) – vorher musste dafür ein eigener Server laufen
const APP_TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg' };
const appSrv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const f = path.join(REPO, u === '/chat.html' || u === '/' ? 'index.html' : decodeURIComponent(u));
  if (!f.startsWith(REPO) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': APP_TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(8765, '127.0.0.1');
const pw = require('/opt/npm-tools/node_modules/playwright/index.js'), crypto = require('crypto');
const URL_APP = 'http://127.0.0.1:8765/chat.html', URL_SRV = 'http://127.0.0.1:8799';
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const b64u = b => Buffer.from(b).toString('base64url');
const token = sub => { const now = Math.floor(Date.now() / 1000), h = b64u(JSON.stringify({ alg: 'RS256', kid: 'k1' })), c = b64u(JSON.stringify({ iss: 'https://securetoken.google.com/anime-bestenliste', aud: 'anime-bestenliste', sub, iat: now - 5, exp: now + 3600 })); return h + '.' + c + '.' + b64u(crypto.sign('RSA-SHA256', Buffer.from(h + '.' + c), privateKey)); };
let fails = 0; const ok = (c, t) => { if (!c) { fails++; console.log('  ✗ ' + t); } else if (process.env.V) console.log('  ✓ ' + t); };
(async () => {
  const mf = new Miniflare({ modules: true, scriptPath: REPO + '/chat/worker/worker.js', compatibilityDate: '2025-09-01', host: '127.0.0.1', port: 8799,
    durableObjects: { ROOM: { className: 'Room', useSQLite: true }, USER: { className: 'User', useSQLite: true }, QUOTA: { className: 'Quota', useSQLite: true }, FILES: { className: 'Files', useSQLite: true } },
    bindings: { FB_PROJECT: 'anime-bestenliste', ORIGINS: 'https://nlaupp02.github.io', FB_JWKS_JSON: JSON.stringify({ keys: [jwk] }), PASS_FROM: '0', FB_FRIENDS_JSON: JSON.stringify({ nico: 1, lara: 1 }) } });
  await mf.ready;
  const br = await pw.chromium.launch(); const errs = [];
  const phone = async (uid, friend) => {
    const ctx = await br.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx.addInitScript(t => { window.__chatTest = t; }, { url: URL_SRV, uid, token: token(uid), friends: [{ uid: friend[0], name: friend[1], av: 'mitsuri', seen: [], ach: [], achP: [] }] });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(uid + ': ' + e)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) errs.push(uid + ' console: ' + m.text()); });
    await p.goto(URL_APP); await p.waitForFunction(() => typeof chatNet === 'object' && ['on', 'pin', 'setup'].includes(chatNet.state), null, { timeout: 20000 });
    return { ctx, p };
  };
  const W = (p, fn, arg, t) => p.waitForFunction(fn, arg, { timeout: t || 8000 }).then(() => true, () => false);
  const pin = async (p, v, twice) => { await p.fill('#suPin', v); await p.click('#suGo'); if (twice) { await p.waitForFunction(() => chatSu.step === 2); await p.fill('#suPin', v); await p.click('#suGo'); } };
  const say = (p, x) => p.evaluate(x => { const i = document.querySelector('#chatIn'); i.value = x; i.dispatchEvent(new Event('input', { bubbles: true })); chatSubmit(); }, x);
  try {
    const A = await phone('nico', ['lara', 'Lara']), B = await phone('lara', ['nico', 'Nico']);
    ok(await A.p.evaluate(() => chatNet.state === 'on' && chatNet.gate() === 'setup'), 'Nico: Schlüssel still angelegt, PIN fehlt noch');
    // 1 Nico öffnet den Chat: Start-Screen, PIN zweimal
    await A.p.evaluate(() => chatOpen('lara'));
    ok(await W(A.p, () => !document.querySelector('#chatSu').hidden && !!document.querySelector('#suPin')), 'Nico: Start-Screen mit PIN');
    await pin(A.p, '482913', true);
    ok(await W(A.p, () => chatUid === 'lara' && chatNet.gate() === ''), 'Nico: nach der PIN ist der Chat offen');
    // 2 Nico schreibt, Lara hat den Chat noch nie geöffnet → rote Zahl kommt trotzdem live
    await say(A.p, 'Hallo Lara 👋');
    ok(await W(B.p, () => chatTotal() === 1), 'Lara: rote Zahl 1 (live, ohne den Chat je geöffnet zu haben)');
    ok(await W(A.p, () => { const c = chatConv('lara'), m = c.m[0]; return m && !m.q && chatStat(c, m) === 1; }), 'Nico: Haken „zugestellt“');
    // 3 Lara öffnet: PIN festlegen, liest
    await B.p.evaluate(() => chatOpen('nico')); await W(B.p, () => !!document.querySelector('#suPin')); await pin(B.p, '770031', true);
    ok(await W(B.p, () => chatUid === 'nico' && /Hallo Lara/.test(document.querySelector('#chatMs').textContent)), 'Lara: sieht die Nachricht');
    ok(await W(A.p, () => { const c = chatConv('lara'); return chatStat(c, c.m[0]) === 2; }), 'Nico: Haken „gelesen“');
    // 4 Antwort live
    await say(B.p, 'Hi Nico! Frieren weitergeschaut?');
    ok(await W(A.p, () => /Frieren weitergeschaut/.test(document.querySelector('#chatMs').textContent)), 'Nico: Antwort erscheint live im offenen Chat');
    ok(await W(B.p, () => { const c = chatConv('nico'), m = c.m[c.m.length - 1]; return chatStat(c, m) === 2; }), 'Lara: ihre Antwort ist sofort „gelesen“');
    // 5 „schreibt …“
    await B.p.evaluate(() => { const i = document.querySelector('#chatIn'); i.value = 'ich tippe'; i.dispatchEvent(new Event('input', { bubbles: true })); });
    ok(await W(A.p, () => chatTyping === 'lara' && !!document.querySelector('#chatMs .ch-ty')), 'Nico: sieht „schreibt …“');
    await B.p.evaluate(() => { document.querySelector('#chatIn').value = ''; });
    // 6 Reaktion
    await A.p.evaluate(() => { const m = chatConv('lara').m.find(x => x.from === 'lara'); chatReact(m.k, '❤️'); });
    ok(await W(B.p, () => chatConv('nico').m.some(x => x.rx && x.rx.nico === '❤️')), 'Lara: sieht die Reaktion');
    // 7 Foto (2000×1500) → Vorschau lädt bei Lara, Original beim Ansehen
    await A.p.evaluate(async () => { const c = document.createElement('canvas'); c.width = 2000; c.height = 1500; const g = c.getContext('2d'); for (let i = 0; i < 300; i++) { g.fillStyle = `hsl(${i * 7},70%,${30 + i % 40}%)`; g.fillRect((i * 97) % 2000, (i * 61) % 1500, 400, 300); } const b = await new Promise(r => c.toBlob(r, 'image/jpeg', .95)); await chatPhotos([new File([b], 'foto.jpg', { type: 'image/jpeg' })]); chatPvSend(); });
    ok(await W(B.p, () => chatConv('nico').m.some(x => x.t === 'img' && x.im[0].rk && x.im[0].p), null, 15000), 'Lara: Foto-Nachricht angekommen');
    ok(await W(B.p, () => { const i = document.querySelector('#chatMs .ch-im img'); return i && i.getAttribute('src') && i.naturalWidth > 100; }, null, 15000), 'Lara: Vorschau geladen und entschlüsselt');
    const orig = await B.p.evaluate(async () => { const x = chatConv('nico').m.find(m => m.t === 'img').im[0]; const b = await chatBlobs.get(x.k); return b ? { s: b.size, t: b.type, want: x.s } : null; });
    ok(orig && orig.s === orig.want && orig.t === 'image/jpeg', 'Lara: Original in voller Größe (' + JSON.stringify(orig) + ')');
    // 8 Löschen für beide
    const k1 = await A.p.evaluate(() => { const m = chatConv('lara').m[0]; chatDelete(m.k); return m.k; });
    ok(await W(B.p, k => { const m = chatConv('nico').m.find(x => x.k === k); return m && m.del === 1; }, k1), 'Lara: gelöschte Nachricht ist auch bei ihr gelöscht');
    // 9 ohne Netz schreiben → geht später hinaus
    await A.ctx.setOffline(true); await say(A.p, 'ohne Netz geschrieben');
    ok(await A.p.evaluate(() => { const c = chatConv('lara'), m = c.m[c.m.length - 1]; return m.q === 1 && chatStat(c, m) === -1; }), 'Nico: Nachricht wartet mit Uhr');
    await A.p.waitForTimeout(1500); ok(await B.p.evaluate(() => !chatConv('nico').m.some(x => /ohne Netz/.test(x.x))), 'Lara: noch nichts angekommen');
    await A.ctx.setOffline(false); await A.p.evaluate(() => window.dispatchEvent(new Event('online')));
    ok(await W(B.p, () => chatConv('nico').m.some(x => /ohne Netz/.test(x.x)), null, 15000), 'Lara: Nachricht kommt nach, sobald wieder Netz da ist');
    ok(await W(A.p, () => { const c = chatConv('lara'), m = c.m[c.m.length - 1]; return !m.q; }), 'Nico: Uhr ist weg');
    // 10 Was beim Dienst liegt: kein lesbares Wort, alles feste Größen
    const room = await A.p.evaluate(async () => { const S = JSON.parse(localStorage.getItem('cr-top100-chatnet')); return (await E2E.pair(S.id, S.peers.lara.pub)).room; });
    const list = await (await fetch(URL_SRV + '/v1/r/' + room + '/m?limit=500')).json(), raw = Buffer.concat(list.items.map(x => Buffer.from(x.d, 'base64')));
    ok(list.items.length >= 4 && list.items.every(x => [256, 512, 1024, 2048, 4096].includes(Buffer.from(x.d, 'base64').length)), 'Dienst: ' + list.items.length + ' Pakete, alle in festen Größen');
    ok(!['Hallo', 'Frieren', 'Netz', 'nico', 'lara', 'foto.jpg'].some(w => raw.includes(w)), 'Dienst: kein lesbares Wort in den Paketen');
    // 11 Neu laden: Gespräch steht sofort wieder da (vom Gerät)
    const nA = await A.p.evaluate(() => chatConv('lara').m.length);
    await A.p.waitForTimeout(700); await A.p.reload(); await A.p.waitForFunction(() => typeof chatNet === 'object' && chatNet.state === 'on', null, { timeout: 20000 });
    ok(await W(A.p, n => chatConv('lara').m.length === n, nA), 'Nico: nach dem Neuladen sind alle ' + nA + ' Nachrichten da');
    ok(await A.p.evaluate(() => chatNet.gate() === ''), 'Nico: keine PIN-Abfrage auf demselben Gerät');
    // 12 Neues Handy: PIN eingeben, falsche PIN zählt herunter, richtige holt alles zurück
    const C = await phone('nico', ['lara', 'Lara']);
    ok(await C.p.evaluate(() => chatNet.state === 'pin' && chatTotal() === 0), 'Neues Handy: wartet auf die PIN');
    await C.p.evaluate(() => chatOpen('lara')); await W(C.p, () => !!document.querySelector('#suPin'));
    ok(await C.p.evaluate(() => document.querySelector('#suH').textContent === 'Chats wiederherstellen'), 'Neues Handy: Fenster „Chats wiederherstellen“');
    await pin(C.p, '111111');
    ok(await W(C.p, () => /Falsche PIN\. Noch 9 Versuche/.test(document.querySelector('#suHint').textContent)), 'Neues Handy: falsche PIN → „Noch 9 Versuche“');
    await pin(C.p, '482913');
    ok(await W(C.p, () => chatUid === 'lara', null, 15000), 'Neues Handy: richtige PIN öffnet den Chat');
    const nLive = await A.p.evaluate(() => chatConv('lara').m.filter(m => !m.del).length);
    ok(await W(C.p, n => chatConv('lara').m.length === n, nLive, 15000), 'Neues Handy: alle ' + nLive + ' Nachrichten sind wieder da (die gelöschte fehlt ganz)');
    if (process.env.V) console.log('  C:', await C.p.evaluate(() => JSON.stringify(chatConv('lara').m.map(m => [m.from, m.t, m.del || 0, m.x, m.sq || 0]))), '\n  A:', await A.p.evaluate(() => JSON.stringify(chatConv('lara').m.map(m => [m.from, m.t, m.del || 0, m.x, m.sq || 0]))));
    const cmp = async p => p.evaluate(u => chatConv(u).m.filter(m => !m.del).map(m => (m.from === 'me' ? 'ich' : 'sie') + '|' + m.t + '|' + (m.del ? 'gelöscht' : m.x) + '|' + (m.rx ? Object.entries(m.rx).map(e => e.join(':')).sort().join(',') : '')).join('\n'), 'lara');
    ok(await cmp(A.p) === await cmp(C.p), 'Neues Handy: Verlauf stimmt genau mit dem alten Handy überein');
    ok(await C.p.evaluate(() => chatTotal() === 0), 'Neues Handy: nichts als ungelesen markiert');
    ok(await W(C.p, () => { const i = document.querySelector('#chatMs .ch-im img'); return i && i.getAttribute('src') && i.naturalWidth > 100; }, null, 15000), 'Neues Handy: eigenes Foto lädt vom Dienst');
    // 13 Beide Handys von Nico bekommen neue Nachrichten, und was eines sendet, sieht das andere
    await say(B.p, 'an beide Handys');
    ok(await W(A.p, () => chatConv('lara').m.some(x => x.x === 'an beide Handys')) && await W(C.p, () => chatConv('lara').m.some(x => x.x === 'an beide Handys')), 'Beide Handys von Nico bekommen die Nachricht');
    await say(C.p, 'vom neuen Handy');
    ok(await W(A.p, () => chatConv('lara').m.some(x => x.x === 'vom neuen Handy' && x.from === 'me')), 'Altes Handy zeigt die Nachricht des neuen als eigene');
    // 14 Sicherheitsnummer: bei beiden gleich
    const nA2 = await A.p.evaluate(() => chatNet.num('lara')), nB = await B.p.evaluate(() => chatNet.num('nico'));
    ok(nA2 && nA2 === nB && /^(\d{5}\s){11}\d{5}$/.test(nA2), 'Sicherheitsnummer ist bei beiden dieselbe');
    await A.p.evaluate(() => chatOpen('lara')); await A.p.waitForTimeout(500);
    await A.p.evaluate(() => { chatSuOpen('ci'); }); await A.p.waitForTimeout(400);
    ok(await A.p.evaluate(() => !!document.querySelector('[data-cinum]')), 'Chat-Info: Zeile „Sicherheitsnummer“');
    await A.p.click('[data-cinum]'); await A.p.waitForTimeout(300);
    ok(await A.p.evaluate(() => document.querySelectorAll('.su-num span').length === 12), 'Sicherheitsnummer: 12 Gruppen sichtbar');
    await A.p.screenshot({ path: (fs.mkdirSync('/tmp/prev', { recursive: true }), '/tmp/prev/real-num.png') });
    await A.p.evaluate(() => { chatSuBack(); chatSuBack(); }); await A.p.waitForTimeout(400); await A.p.screenshot({ path: '/tmp/prev/real-chat.png' });
    // 15 PIN ändern, danach gilt nur die neue
    await A.p.evaluate(() => { chatSuOpen('pin'); }); await W(A.p, () => !!document.querySelector('#suPin')); await pin(A.p, '905512', true);
    ok(await W(A.p, () => chatSu.mode !== 'pin' || !document.querySelector('#suPin')), 'PIN ändern: fertig');
    const D = await phone('nico', ['lara', 'Lara']); await D.p.evaluate(() => chatOpen('lara')); await W(D.p, () => !!document.querySelector('#suPin'));
    await pin(D.p, '482913'); ok(await W(D.p, () => /Falsche PIN/.test(document.querySelector('#suHint').textContent)), 'Nach dem Ändern: alte PIN gilt nicht mehr');
    await pin(D.p, '905512'); ok(await W(D.p, () => chatUid === 'lara', null, 15000), 'Nach dem Ändern: neue PIN öffnet');
    // 16 Chat leeren gilt auch für das andere eigene Handy, aber nicht für Lara
    const nB1 = await B.p.evaluate(() => chatConv('nico').m.length);
    await A.p.evaluate(() => { chatOpen('lara'); }); await A.p.waitForTimeout(400); await A.p.evaluate(() => chatClear());
    ok(await W(C.p, () => chatConv('lara').m.length === 0), 'Chat leeren: auch auf dem anderen eigenen Handy leer');
    await B.p.waitForTimeout(600); ok(await B.p.evaluate(n => chatConv('nico').m.length === n, nB1), 'Chat leeren: bei Lara bleibt alles');
    await say(A.p, 'neu nach dem Leeren'); ok(await W(C.p, () => chatConv('lara').m.length === 1 && chatConv('lara').m[0].x === 'neu nach dem Leeren'), 'Nach dem Leeren geht es normal weiter');
    ok(!errs.length, 'keine Fehler in der Seite: ' + errs.slice(0, 3).join(' | '));
  } catch (e) { fails++; console.log('ABBRUCH: ' + String(e.message).split('\n')[0]); }
  await br.close(); await mf.dispose(); appSrv.close();
  console.log(fails ? fails + ' FEHLER' : 'ALLES OK · echter Chat, zwei Handys + neues Handy');
  process.exit(fails ? 1 : 0);
})();
