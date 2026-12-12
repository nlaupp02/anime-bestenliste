// Hintergrund-Dienst der App: zeigt Mitteilungen für neue Chat-Nachrichten. Er lädt und speichert sonst nichts (kein Zwischenspeicher für die Seite).
// Die Nachricht kommt verschlüsselt an und wird erst hier auf dem Gerät geöffnet – mit dem Schlüssel, den die App für jeden Freund abgelegt hat.
importScripts("chat/client/e2e.js");
const db = () => new Promise(res => { try { const r = indexedDB.open("cr-top100-chat", 1); r.onupgradeneeded = () => { try { r.result.createObjectStore("b"); } catch (e) {} }; r.onsuccess = () => res(r.result); r.onerror = r.onblocked = () => res(null); } catch (e) { res(null); } });
const get = async k => { const d = await db(); if (!d) return null; return new Promise(res => { try { const q = d.transaction("b", "readonly").objectStore("b").get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (e) { res(null); } }); };
// data: { r: Raum, d: verschlüsseltes Paket (Base64, fehlt bei großen Nachrichten) } → was in der Mitteilung steht
async function note(data) {
  let title = "Neue Nachricht", body = "", uid = "", rx = false;
  try {
    const p = data && typeof data.r === "string" ? await get("p:" + data.r) : null;
    if (p) {
      uid = p.uid || ""; title = p.name || title; body = "Neue Nachricht";
      if (data.d) { const ev = await E2E.open({ room: data.r, mk: p.mk, me: p.me }, E2E.ub64(data.d));
        if (ev && ev.t === "rx" && !ev.mine && typeof ev.e === "string" && ev.e && ev.e.length <= 16) { rx = true; const q = String(ev.q || "").replace(/\s+/g, " ").slice(0, 60); body = "Hat mit " + ev.e + " reagiert" + (q ? ": „" + q + "“" : ""); } // Reaktion auf eine eigene Nachricht
        else if (ev && ev.t === "m" && !ev.mine) body = ev.k === "img" ? (ev.x ? "📷 " + ev.x : "📷 Foto") : ev.k === "file" ? "📄 Datei" : ev.k === "tip" ? (ev.x || "Anime-Tipp") : String(ev.x || "") || body; }
    }
  } catch (e) {}
  return { title: String(title).slice(0, 60), body: String(body).replace(/\s+/g, " ").slice(0, 180), tag: "chat-" + (uid || "x") + (rx ? "-rx" : ""), uid, rx };
}
// Zahl am App-Symbol: bei jeder Mitteilung eins mehr. Die App setzt sie beim Öffnen wieder auf den echten Stand (ungelesene Nachrichten).
async function bump() {
  try {
    const d = await db(); if (!d) return;
    const n = await new Promise(res => { try { const s = d.transaction("b", "readwrite").objectStore("b"), q = s.get("badge"); q.onsuccess = () => { try { const v = (+q.result || 0) + 1; s.put(v, "badge"); res(v); } catch (e) { res(0); } }; q.onerror = () => res(0); } catch (e) { res(0); } });
    if (n && self.navigator && self.navigator.setAppBadge) await self.navigator.setAppBadge(n);
  } catch (e) {}
}
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => {
  e.waitUntil((async () => {
    let data = null; try { data = e.data ? e.data.json() : null; } catch (x) {}
    const n = await note(data);
    await self.registration.showNotification(n.title, { body: n.body, tag: n.tag, lang: "de", icon: "icon-192.png", data: { uid: n.uid } });
    if (!n.rx) await bump(); // eine Reaktion ist keine ungelesene Nachricht
  })());
});
self.addEventListener("notificationclick", e => {
  e.notification.close(); const uid = (e.notification.data || {}).uid || "";
  e.waitUntil((async () => {
    const L = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const c = L[0];
    if (c) { if (uid) c.postMessage({ chat: uid }); try { if ("focus" in c) await c.focus(); } catch (x) {} return; } // App läuft schon: nach vorn holen und den Chat öffnen
    try { if (self.clients.openWindow) await self.clients.openWindow("./" + (uid ? "#chat=" + encodeURIComponent(uid) : "")); } catch (x) {}
  })());
});
