/*! NexusPro — chat de vendas com IA para Magento/Hyvä.
 * Instalação (painel do Magento > Conteúdo > Design > Configuração > HTML Head > Scripts e folhas de estilo):
 *   <script src="https://SEU-APP/nexus-chat.js" data-key="CHAVE_PUBLICA" data-api="https://SEU-SUPABASE/functions/v1/site-chat" defer></script>
 * Sem dependências, sem estilos/scripts inline, isolado em Shadow DOM (compatível com CSP e com o Hyvä). */
(function () {
  "use strict";
  var el = document.currentScript || document.querySelector('script[src*="nexus-chat.js"]');
  if (!el || window.__nexusChatLoaded) return;
  var KEY = el.getAttribute("data-key"), API = el.getAttribute("data-api");
  if (!KEY || !API) return;
  window.__nexusChatLoaded = true;

  var SID_KEY = "nexuschat_sid_" + KEY, LOG_KEY = "nexuschat_log_" + KEY;
  var store = { get: function (k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} } };
  var sid = store.get(SID_KEY) || "";
  var log = []; try { log = JSON.parse(store.get(LOG_KEY) || "[]"); } catch (e) { log = []; }

  function post(payload) {
    return fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), credentials: "omit" })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j && j.error || "erro"); return j; }); });
  }

  function productSku() {
    try {
      var m = document.querySelector('meta[property="product:retailer_item_id"]'); if (m && m.content) return m.content.trim();
      var i = document.querySelector('[itemprop="sku"]'); if (i) return (i.getAttribute("content") || i.textContent || "").trim();
      var blocks = document.querySelectorAll('script[type="application/ld+json"]');
      for (var b = 0; b < blocks.length; b++) {
        var data = JSON.parse(blocks[b].textContent || "null"); var list = Array.isArray(data) ? data : [data];
        for (var n = 0; n < list.length; n++) { var d = list[n]; if (d && d["@type"] === "Product" && d.sku) return String(d.sku); }
      }
    } catch (e) {}
    return "";
  }
  function pageContext() { return { url: location.href.slice(0, 500), title: document.title.slice(0, 160), sku: productSku() }; }

  function build(cfg) {
    var host = document.createElement("div"); host.id = "nexus-chat-host";
    var root = host.attachShadow({ mode: "open" });
    var color = /^#[0-9a-f]{3,8}$/i.test(cfg.color) ? cfg.color : "#0b2a5b";
    var side = cfg.position === "left" ? "left" : "right";
    var css = ":host{all:initial}*{box-sizing:border-box;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}" +
      ".btn{position:fixed;bottom:20px;" + side + ":20px;width:56px;height:56px;border-radius:50%;border:0;background:" + color + ";color:#fff;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.25);z-index:2147483000;display:flex;align-items:center;justify-content:center}" +
      ".btn svg{width:26px;height:26px;fill:#fff}" +
      ".win{position:fixed;bottom:88px;" + side + ":20px;width:360px;max-width:calc(100vw - 24px);height:520px;max-height:calc(100vh - 110px);background:#fff;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.28);display:none;flex-direction:column;overflow:hidden;z-index:2147483000;color:#111}" +
      ".win.open{display:flex}" +
      ".hd{background:" + color + ";color:#fff;padding:14px 16px;display:flex;justify-content:space-between;align-items:center}" +
      ".hd b{display:block;font-size:15px}.hd span{font-size:12px;opacity:.85}" +
      ".x{background:none;border:0;color:#fff;font-size:22px;cursor:pointer;line-height:1}" +
      ".msgs{flex:1;overflow-y:auto;padding:14px;background:#f5f6f8;-webkit-overflow-scrolling:touch}" +
      ".m{max-width:85%;padding:9px 12px;border-radius:14px;margin:0 0 8px;font-size:14px;line-height:1.4;white-space:pre-wrap;word-wrap:break-word}" +
      ".m.bot{background:#fff;border:1px solid #e3e6ea}.m.me{background:" + color + ";color:#fff;margin-left:auto}" +
      ".m a{color:inherit;text-decoration:underline;font-weight:600}" +
      ".ft{display:flex;gap:8px;padding:10px;border-top:1px solid #e3e6ea;background:#fff}" +
      ".ft textarea{flex:1;resize:none;border:1px solid #cfd4da;border-radius:10px;padding:9px;font-size:14px;max-height:90px}" +
      ".ft button{border:0;background:" + color + ";color:#fff;border-radius:10px;padding:0 14px;font-size:14px;cursor:pointer}" +
      ".ft button[disabled]{opacity:.5}.typing{font-size:12px;color:#666;padding:0 4px 8px}" +
      "@media(max-width:480px){.win{bottom:0;" + side + ":0;width:100vw;max-width:100vw;height:100dvh;max-height:100dvh;border-radius:0}}";
    try { var sheet = new CSSStyleSheet(); sheet.replaceSync(css); root.adoptedStyleSheets = [sheet]; }
    catch (e) { var st = document.createElement("style"); st.textContent = css; root.appendChild(st); }

    var btn = document.createElement("button"); btn.className = "btn"; btn.setAttribute("aria-label", "Abrir chat");
    btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg>';
    var win = document.createElement("div"); win.className = "win"; win.setAttribute("role", "dialog"); win.setAttribute("aria-label", cfg.title || "Chat");
    var hd = document.createElement("div"); hd.className = "hd";
    var ht = document.createElement("div"); var hb = document.createElement("b"); hb.textContent = cfg.title || "Chat"; var hs = document.createElement("span"); hs.textContent = cfg.subtitle || ""; ht.appendChild(hb); ht.appendChild(hs);
    var x = document.createElement("button"); x.className = "x"; x.setAttribute("aria-label", "Fechar"); x.textContent = "×";
    hd.appendChild(ht); hd.appendChild(x);
    var msgs = document.createElement("div"); msgs.className = "msgs"; msgs.setAttribute("aria-live", "polite");
    var ft = document.createElement("div"); ft.className = "ft";
    var ta = document.createElement("textarea"); ta.rows = 1; ta.placeholder = "Escreva sua mensagem…"; ta.maxLength = 1500;
    var send = document.createElement("button"); send.textContent = "Enviar";
    ft.appendChild(ta); ft.appendChild(send); win.appendChild(hd); win.appendChild(msgs); win.appendChild(ft);
    root.appendChild(btn); root.appendChild(win);

    function linkify(node, text) {
      var re = /(https?:\/\/[^\s<>"')]+)/g, last = 0, m;
      while ((m = re.exec(text))) {
        node.appendChild(document.createTextNode(text.slice(last, m.index)));
        var a = document.createElement("a"); a.href = m[1]; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = m[1].length > 48 ? m[1].slice(0, 45) + "…" : m[1]; node.appendChild(a);
        last = m.index + m[1].length;
      }
      node.appendChild(document.createTextNode(text.slice(last)));
    }
    function add(role, text, persist) {
      var d = document.createElement("div"); d.className = "m " + (role === "me" ? "me" : "bot"); linkify(d, text); msgs.appendChild(d); msgs.scrollTop = msgs.scrollHeight;
      if (persist !== false) { log.push({ r: role, t: text }); log = log.slice(-40); store.set(LOG_KEY, JSON.stringify(log)); }
    }
    if (log.length) log.forEach(function (l) { add(l.r, l.t, false); }); else add("bot", cfg.greeting || "Olá! Como posso ajudar?");

    var busy = false;
    function submit() {
      var text = ta.value.trim(); if (!text || busy) return;
      ta.value = ""; add("me", text); busy = true; send.disabled = true;
      var t = document.createElement("div"); t.className = "typing"; t.textContent = "Digitando…"; msgs.appendChild(t); msgs.scrollTop = msgs.scrollHeight;
      post({ key: KEY, session_id: sid || undefined, message: text, page: pageContext() })
        .then(function (r) { if (r.session_id) { sid = r.session_id; store.set(SID_KEY, sid); } t.remove(); add("bot", r.reply || "Não consegui responder agora."); })
        .catch(function () { t.remove(); add("bot", "Não consegui responder agora. Tente novamente em instantes.", false); })
        .then(function () { busy = false; send.disabled = false; ta.focus(); });
    }
    send.addEventListener("click", submit);
    ta.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } });
    function toggle(open) { win.classList.toggle("open", open); if (open) { msgs.scrollTop = msgs.scrollHeight; ta.focus(); } }
    btn.addEventListener("click", function () { toggle(!win.classList.contains("open")); });
    x.addEventListener("click", function () { toggle(false); });
    document.body.appendChild(host);
  }

  function start() { post({ action: "config", key: KEY }).then(function (r) { if (r && r.config) build(r.config); }).catch(function () { /* chat indisponível: não afeta a loja */ }); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
