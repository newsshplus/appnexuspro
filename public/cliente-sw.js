// Aplicativo do cliente: notificações e aviso de falta de internet. Não guarda telas antigas, para nunca mostrar preço ou pedido velho.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

const mine = (url) => /^\/cliente(\/|$)/.test(new URL(url).pathname);
const OFFLINE = '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sem internet</title><body style="font:16px system-ui;margin:0;min-height:100vh;display:grid;place-content:center;text-align:center;padding:24px;background:#f3f4f5;color:#1c2126"><h1 style="font-size:20px">Você está sem internet</h1><p>Confira a conexão para ver seus pedidos.</p><button onclick="location.reload()" style="font:inherit;font-weight:600;padding:14px 20px;border:0;border-radius:10px;background:#1c2126;color:#fff">Tentar de novo</button></body></html>';
self.addEventListener("fetch", (e) => {
  if (e.request.mode === "navigate" && mine(e.request.url)) e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { headers: { "Content-Type": "text/html; charset=utf-8" } })));
});

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* sem conteúdo */ }
  e.waitUntil(self.registration.showNotification(d.title || "Seu pedido foi atualizado", { body: d.body || "", tag: d.tag, renotify: !!d.tag, icon: "/cliente-192.png", badge: "/cliente-badge.png", data: { url: d.url || "/cliente/pedidos" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data.url, self.location.origin);
  const target = url.origin === self.location.origin && mine(url.href) ? url.href : self.location.origin + "/cliente";
  e.waitUntil(self.clients.matchAll({ type: "window" }).then(async (all) => {
    const open = all.find((c) => mine(c.url));
    if (open) { await open.focus(); open.postMessage({ go: (new URL(target).pathname.replace(/^\/cliente/, "") || "/") + new URL(target).search }); return; }
    return self.clients.openWindow(target);
  }));
});
