import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Bell, ExternalLink, Heart, Home, MessageCircle, Minus, Package, Plus, Search, Share, ShoppingCart, Trash2, User } from "lucide-react";
import { account, api, brl, day, setAccount, type Account, type Card, type Cart, type Category, type Config, type Order, type OrderCard, type Product, type QuickItem } from "./api";
import { currentPush, installed, isIos, pushSupport, turnOffPush, turnOnPush } from "./push";

type InstallEvent = Event & { prompt: () => Promise<void> };
type Shop = { cfg: Config; me: Account | null; count: number; favs: string[]; promo: boolean; setPromo: (on: boolean) => Promise<void>; toggleFav: (sku: string) => Promise<void>; setCart: (c: Cart) => void; say: (m: string) => void; install: InstallEvent | null };
const Ctx = createContext<Shop>(null as unknown as Shop);
const useShop = () => useContext(Ctx);

/** Carrega dados de uma tela, ignorando respostas de uma busca que já mudou. */
function useLoad<T>(key: string, load: () => Promise<T>) {
  const [state, set] = useState<{ key: string; data?: T; error?: string }>({ key });
  const [turn, setTurn] = useState(0);
  const fn = useRef(load); fn.current = load;
  useEffect(() => {
    let on = true;
    set((s) => (s.key === key ? { ...s, error: undefined } : { key }));
    fn.current().then((data) => on && set({ key, data }), (e: Error) => on && set({ key, error: e.message }));
    return () => { on = false; };
  }, [key, turn]);
  const now = state.key === key ? state : { key };
  return { data: now.data as T | undefined, error: (now as { error?: string }).error, retry: () => setTurn((t) => t + 1), put: (data: T) => set({ key, data }) };
}
const message = (e: unknown) => (e instanceof Error ? e.message : "Não deu certo agora.");

function Fail({ text, retry }: { text: string; retry: () => void }) { return <div className="blank" role="alert"><p>{text}</p><button className="btn ghost" onClick={retry}>Tentar de novo</button></div>; }
const Loading = ({ rows = 3 }: { rows?: number }) => <div className="stack" aria-label="Carregando">{Array.from({ length: rows }, (_, i) => <div key={i} className="ghostrow" />)}</div>;
function Photo({ src, alt = "" }: { src: string; alt?: string }) {
  const [bad, setBad] = useState(false);
  return <span className="photo">{src && !bad ? <img src={src} alt={alt} loading="lazy" onError={() => setBad(true)} /> : <Package aria-hidden />}</span>;
}
function Price({ p }: { p: Card }) {
  if (!p.price) return <p className="price"><b>Ver preço no site</b></p>;
  return <div className="price">{p.was && <s>{brl(p.was)}</s>}<b>{brl(p.cash!)}</b> <span>no Pix ou boleto</span><small>ou {brl(p.price)} em até 10x de {brl(p.installment!)}</small></div>;
}
const Tile = ({ p }: { p: Card }) => <Link to={`/produto/${encodeURIComponent(p.sku)}`} className="tile"><Photo src={p.image} /><span className="name">{p.name}</span><Price p={p} /></Link>;

function Shelf({ title, items }: { title: string; items: Card[] }) { return items.length ? <section><h2>{title}</h2><div className="shelf">{items.map((p) => <Tile key={p.sku} p={p} />)}</div></section> : null; }
function FavButton({ sku }: { sku: string }) {
  const { me, favs, toggleFav, say } = useShop(), nav = useNavigate(), [busy, setBusy] = useState(false), on = favs.includes(sku);
  const go = async () => {
    if (!me) { nav("/entrar", { state: { back: `/produto/${encodeURIComponent(sku)}` } }); return; }
    setBusy(true); try { await toggleFav(sku); say(on ? "Retirado dos favoritos." : "Nos favoritos. Com as notificações ativas, avisamos se o preço baixar ou se voltar ao estoque."); } catch (e) { say(message(e)); } finally { setBusy(false); }
  };
  return <button className="icon fav" aria-pressed={on} aria-label={on ? "Retirar dos favoritos" : "Favoritar"} disabled={busy} onClick={() => void go()}><Heart fill={on ? "currentColor" : "none"} /></button>;
}
const SEEN = "cliente-vistos";
const seen = (): string[] => { try { const l = JSON.parse(localStorage.getItem(SEEN) || "[]"); return Array.isArray(l) ? l : []; } catch { return []; } };
const remember = (sku: string) => { try { localStorage.setItem(SEEN, JSON.stringify([sku, ...seen().filter((s) => s !== sku)].slice(0, 12))); } catch { /* sem histórico */ } };

function Top({ title, action }: { title: string; action?: ReactNode }) {
  const nav = useNavigate(), loc = useLocation();
  return <header className="top"><button className="icon" aria-label="Voltar" onClick={() => (loc.key !== "default" ? nav(-1) : nav("/"))}><ArrowLeft /></button><h1>{title}</h1>{action}</header>;
}
function SearchBox({ start = "" }: { start?: string }) {
  const nav = useNavigate(), [q, setQ] = useState(start);
  useEffect(() => setQ(start), [start]);
  return <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement)?.blur(); if (q.trim()) nav(`/buscar?q=${encodeURIComponent(q.trim())}`); }}>
    <Search aria-hidden /><input type="search" enterKeyHint="search" aria-label="Buscar produto" placeholder="Buscar ferramenta, peça ou código" value={q} onChange={(e) => setQ(e.target.value)} /></form>;
}

/* ---------- Pedidos ---------- */
const STEPS = ["Recebido", "Pago", "Preparo", "Enviado", "Entregue"];
function Rail({ step }: { step: number }) {
  return <ol className="rail" aria-label={`Etapa: ${STEPS[step]}`}>{STEPS.map((s, i) => <li key={s} className={i < step ? "done" : i === step ? "now" : ""}><span>{s}</span></li>)}</ol>;
}
const Ticket = ({ o }: { o: OrderCard }) => <Link to={`/pedido/${encodeURIComponent(o.number)}`} className="ticket">
  <div className="row"><span className="num">{o.number}</span><span className="soft">{day(o.date)}</span></div>
  <p className="state">{o.label}</p>
  {o.step >= 0 && <Rail step={o.step} />}
  <div className="row soft"><span className="clip">{o.first}{o.count > 1 ? ` e mais ${o.count - 1}` : ""}</span><b>{brl(o.total)}</b></div>
</Link>;

function NotifyCard() {
  const { cfg, say, promo, setPromo } = useShop();
  const [state, setState] = useState<"?" | "on" | "off" | "ask">("?"), [busy, setBusy] = useState(false);
  useEffect(() => { currentPush().then((s) => setState(s ? "on" : "off"), () => setState("off")); }, []);
  const support = pushSupport();
  if (state === "?" || support === "nao" || state === "on") return null;
  if (state === "ask") return <div className="notify"><Bell aria-hidden /><div><b>Notificações ativadas</b><p>Quer receber também ofertas e lembrete do carrinho? Dá para desligar em Conta.</p>
    <div className="pair"><button className="btn small" disabled={busy} onClick={async () => { setBusy(true); try { await setPromo(true); setState("on"); say("Pronto, ofertas ativadas."); } catch (e) { say(message(e)); } finally { setBusy(false); } }}>Quero receber</button><button className="btn small ghost" onClick={() => setState("on")}>Só pedidos</button></div></div></div>;
  if (support === "instalar") return <div className="notify"><Bell aria-hidden /><div><b>Receba o aviso quando o pedido andar</b><p>No iPhone, instale primeiro: toque em <Share className="inline" aria-label="Compartilhar" /> e em Adicionar à Tela de Início.</p></div></div>;
  return <div className="notify"><Bell aria-hidden /><div><b>Receba o aviso quando o pedido andar</b>
    {support === "bloqueado" ? <p>As notificações estão bloqueadas neste aparelho. Libere nas configurações do navegador.</p>
      : <button className="btn small" disabled={busy} onClick={async () => { setBusy(true); try { await turnOnPush(cfg.push_key); setState(promo ? "on" : "ask"); if (promo) say("Notificações ativadas."); } catch (e) { say(message(e)); } finally { setBusy(false); } }}>{busy ? "Ativando…" : "Ativar notificações"}</button>}</div></div>;
}

function Orders() {
  const [list, setList] = useState<OrderCard[]>([]), [page, setPage] = useState(1), [more, setMore] = useState(false), [busy, setBusy] = useState(false);
  const { say } = useShop();
  const { data, error, retry } = useLoad("orders", () => api<{ orders: OrderCard[]; more: boolean }>("orders"));
  useEffect(() => { if (data) { setList(data.orders); setMore(data.more); setPage(1); } }, [data]);
  const next = async () => {
    setBusy(true);
    try { const d = await api<{ orders: OrderCard[]; more: boolean }>("orders", { page: page + 1 }); const fresh = d.orders.filter((o) => !list.some((x) => x.number === o.number)); setList([...list, ...fresh]); setMore(d.more && fresh.length > 0); setPage(page + 1); }
    catch (e) { say(message(e)); } finally { setBusy(false); }
  };
  return <><header className="top"><h1>Meus pedidos</h1></header><main>
    <NotifyCard />
    <Link className="btn ghost wide" to="/rapida">Compra rápida: repetir ou colar uma lista</Link>
    {error ? <Fail text={error} retry={retry} /> : !data ? <Loading /> : !data.orders.length ? <div className="blank"><p>Você ainda não tem pedidos nesta conta.</p><Link className="btn" to="/buscar">Ver produtos</Link></div>
      : <div className="stack">{list.map((o) => <Ticket key={o.number} o={o} />)}{more && <button className="btn ghost" disabled={busy} onClick={() => void next()}>{busy ? "Carregando…" : "Ver pedidos anteriores"}</button>}</div>}
  </main></>;
}

function OrderPage() {
  const { number = "" } = useParams(), nav = useNavigate(), { cfg, say, setCart } = useShop();
  const { data: o, error, retry, put } = useLoad(`o${number}`, () => api<Order>("order", { number }));
  const [busy, setBusy] = useState("");
  const run = async (name: string, fn: () => Promise<void>) => { setBusy(name); try { await fn(); } catch (e) { say(message(e)); } finally { setBusy(""); } };
  return <><Top title={`Pedido ${number}`} /><main>
    {error ? <Fail text={error} retry={retry} /> : !o ? <Loading /> : <div className="stack">
      <section className="panel"><p className="state big">{o.label}</p><p className="soft">Feito em {day(o.date)}</p>{o.step >= 0 && <Rail step={o.step} />}</section>
      {!o.closed && (o.track || o.step >= 3) && <section className="panel"><h2>Entrega</h2>
        {o.movement && <div className="move"><b>{o.movement.label}</b>{o.movement.event && <p>{o.movement.event}</p>}{o.movement.at && <small>Consultado em {new Date(o.movement.at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</small>}</div>}
        {o.track ? <dl>{o.track.carrier && <><dt>Transportadora</dt><dd>{o.track.carrier}</dd></>}{o.track.code && <><dt>Código</dt><dd className="num">{o.track.code}</dd></>}{o.track.nf && <><dt>Nota fiscal</dt><dd className="num">{o.track.nf}</dd></>}</dl> : <p>O rastreio ainda não foi informado.</p>}
        {o.address && <p className="soft">Entregar em {o.address}</p>}
        {o.track && <div className="pair"><button className="btn" disabled={!!busy} onClick={() => void run("t", async () => { const d = await api<Order>("order_refresh", { number }); put(d); if (d.notice) say(d.notice); })}>{busy === "t" ? "Consultando…" : "Atualizar trajeto"}</button>
          {o.track.link && <a className="btn ghost" href={o.track.link} target="_blank" rel="noreferrer">Site da transportadora</a>}</div>}
      </section>}
      {o.notes.length > 0 && <section className="panel"><h2>Recados da loja</h2>{o.notes.map((n, i) => <p key={i} className="note">{n}</p>)}</section>}
      <section className="panel"><h2>Produtos</h2><ul className="lines">{o.items.map((i, k) => <li key={k}><Link to={`/produto/${encodeURIComponent(i.sku)}`}>{i.qty}x {i.name}</Link><span>{brl(i.price * i.qty)}</span></li>)}</ul>
        <dl className="sum"><dt>Produtos</dt><dd>{brl(o.subtotal)}</dd>{o.discount > 0 && <><dt>Desconto</dt><dd>−{brl(o.discount)}</dd></>}<dt>Frete</dt><dd>{o.shipping ? brl(o.shipping) : "Sem custo"}</dd><dt><b>Total</b></dt><dd><b>{brl(o.total)}</b></dd></dl></section>
      <div className="pair"><button className="btn ghost" disabled={!!busy} onClick={() => void run("r", async () => { const c = await api<Cart>("reorder", { number }); setCart(c); say(c.failed?.length ? `Ficou de fora: ${c.failed.join(", ")}` : "Produtos no carrinho."); nav("/carrinho"); })}>{busy === "r" ? "Adicionando…" : "Comprar de novo"}</button>
        {cfg.whatsapp && <a className="btn ghost" href={`https://wa.me/${cfg.whatsapp}?text=${encodeURIComponent(`Olá! Preciso de ajuda com o pedido ${number}.`)}`} target="_blank" rel="noreferrer"><MessageCircle aria-hidden /> Falar com a loja</a>}</div>
    </div>}
  </main></>;
}

/* ---------- Loja ---------- */
function InstallBar() {
  const { install } = useShop(), [hide, setHide] = useState(() => { try { return !!sessionStorage.getItem("sem-instalar"); } catch { return false; } });
  if (hide || installed() || (!install && !isIos())) return null;
  const close = () => { try { sessionStorage.setItem("sem-instalar", "1"); } catch { /* só agora */ } setHide(true); };
  return <div className="installbar"><p>{install ? "Instale o aplicativo e acompanhe os pedidos pela tela inicial." : <>Para instalar, toque em <Share className="inline" aria-label="Compartilhar" /> e em Adicionar à Tela de Início.</>}</p>
    {install && <button className="btn small" onClick={() => { void install.prompt(); close(); }}>Instalar</button>}<button className="link" onClick={close}>Agora não</button></div>;
}
function HomePage() {
  const { cfg, me } = useShop();
  const { data, error, retry } = useLoad("home", () => api<{ categories: Category[]; offers: Card[]; news: Card[] }>("home"));
  const last = useLoad(`last${me?.email || ""}`, async () => (me ? (await api<{ orders: OrderCard[] }>("orders")).orders.find((o) => !o.closed && o.step < 4) || null : null));
  const viewed = useLoad("vistos", async () => { const skus = seen(); return skus.length ? (await api<{ items: Card[] }>("cards", { skus })).items : []; });
  return <><header className="hero"><div className="brandrow"><div className="brand">{cfg.name}</div><Link className="icon" to="/favoritos" aria-label="Favoritos"><Heart /></Link></div><SearchBox /></header><main>
    <InstallBar />
    {last.data ? <section><h2>{me?.name ? `${me.name}, seu pedido` : "Seu pedido"}</h2><Ticket o={last.data} /></section> : !me && <section className="welcome"><h2>Já comprou no site?</h2><p>Entre com o mesmo e-mail e senha para ver onde está seu pedido.</p><Link className="btn" to="/entrar">Entrar</Link></section>}
    {cfg.highlight && <p className="highlight">{cfg.highlight}</p>}
    {error ? <Fail text={error} retry={retry} /> : !data ? <Loading /> : <>
      {data.categories.length > 0 && <section><h2>Categorias</h2><div className="chips">{data.categories.map((c) => <Link key={c.id} to={`/buscar?c=${c.id}&n=${encodeURIComponent(c.name)}`}>{c.name}</Link>)}</div></section>}
      <Shelf title="Vistos por você" items={viewed.data || []} />
      <Shelf title="Em promoção" items={data.offers} />
      <section><h2>Chegaram agora</h2><div className="grid">{data.news.map((p) => <Tile key={p.sku} p={p} />)}</div></section>
    </>}
  </main></>;
}
function SearchPage() {
  const [sp, setSp] = useSearchParams(), { say } = useShop();
  const q = sp.get("q") || "", c = Number(sp.get("c")) || 0, name = sp.get("n") || "", sort = sp.get("o") || "novidades", key = `${q}|${c}|${sort}`;
  const home = useLoad("cats", () => (q || c ? Promise.resolve(null) : api<{ categories: Category[] }>("home")));
  const { data, error, retry } = useLoad(key, () => api<{ items: Card[]; total: number }>("search", { q, category: c, sort }));
  const [extra, setExtra] = useState<{ key: string; items: Card[]; page: number }>({ key, items: [], page: 1 }), [busy, setBusy] = useState(false);
  const mine = extra.key === key ? extra : { key, items: [], page: 1 };
  const items = [...(data?.items || []), ...mine.items];
  const next = async () => { setBusy(true); try { const d = await api<{ items: Card[] }>("search", { q, category: c, sort, page: mine.page + 1 }); setExtra({ key, items: [...mine.items, ...d.items], page: mine.page + 1 }); } catch (e) { say(message(e)); } finally { setBusy(false); } };
  return <><header className="hero slim"><SearchBox start={q} /></header><main>
    {!q && !c && home.data && home.data.categories.length > 0 && <div className="chips">{home.data.categories.map((x) => <Link key={x.id} to={`/buscar?c=${x.id}&n=${encodeURIComponent(x.name)}`}>{x.name}</Link>)}</div>}
    <div className="row wrap"><h1 className="title">{q ? `Busca: ${q}` : name || "Todos os produtos"}</h1><label className="sort">Ordenar<select value={sort} onChange={(e) => { const n = new URLSearchParams(sp); n.set("o", e.target.value); setSp(n, { replace: true }); }}><option value="novidades">Novidades</option><option value="menor">Menor preço</option><option value="maior">Maior preço</option><option value="nome">Nome</option></select></label></div>
    {error ? <Fail text={error} retry={retry} /> : !data ? <Loading rows={4} /> : !items.length ? <Missing q={q} /> : <><div className="grid">{items.map((p) => <Tile key={p.sku} p={p} />)}</div>{items.length < data.total && <button className="btn ghost wide" disabled={busy} onClick={() => void next()}>{busy ? "Carregando…" : "Ver mais produtos"}</button>}</>}
  </main></>;
}
function Missing({ q }: { q: string }) {
  const { cfg } = useShop();
  return <div className="blank"><p>Não encontramos esse produto aqui. Tente outro nome ou o código{cfg.whatsapp ? ", ou pergunte para a loja" : ""}.</p>{cfg.whatsapp && <a className="btn" href={`https://wa.me/${cfg.whatsapp}?text=${encodeURIComponent(`Olá! Procuro: ${q}`)}`} target="_blank" rel="noreferrer">Perguntar no WhatsApp</a>}</div>;
}
function Qty({ value, onChange, disabled }: { value: number; onChange: (n: number) => void; disabled?: boolean }) {
  return <div className="qty"><button aria-label="Diminuir" disabled={disabled || value <= 1} onClick={() => onChange(value - 1)}><Minus /></button><span aria-live="polite">{value}</span><button aria-label="Aumentar" disabled={disabled || value >= 999} onClick={() => onChange(value + 1)}><Plus /></button></div>;
}
function ProductPage() {
  const { sku = "" } = useParams(), nav = useNavigate(), { me, say, setCart, cfg } = useShop();
  const { data: p, error, retry } = useLoad(`p${sku}`, () => api<Product>("product", { sku }));
  const related = useLoad(`r${sku}`, () => api<{ title: string; items: Card[] }>("related", { sku }));
  useEffect(() => { if (p) remember(p.sku); }, [p]);
  useEffect(() => setQty(1), [sku]);
  const [qty, setQty] = useState(1), [busy, setBusy] = useState(false);
  const add = async () => {
    if (!me) { nav("/entrar", { state: { back: `/produto/${encodeURIComponent(sku)}` } }); return; }
    setBusy(true); try { setCart(await api<Cart>("cart_add", { sku, qty })); say("Adicionado ao carrinho."); } catch (e) { say(message(e)); } finally { setBusy(false); }
  };
  return <><Top title="Produto" action={p && <FavButton sku={p.sku} />} /><main className={p ? "withbar" : ""}>
    {error ? <Fail text={error} retry={retry} /> : !p ? <Loading /> : <>
      <div className="gallery">{(p.images.length ? p.images : [""]).map((i, k) => <Photo key={k} src={i} alt={k ? "" : p.name} />)}</div>
      <h1 className="pname">{p.name}</h1><p className="soft num">Código {p.sku}</p><Price p={p} />
      {p.in_stock === false && <p className="warn">Sem estoque no momento. Toque no coração para ser avisado quando voltar.</p>}
      <p className="soft">O frete é calculado no carrinho, com o seu CEP.</p>
      {p.description && <section><h2>Descrição</h2><p className="desc">{p.description}</p></section>}
      {related.data && <Shelf title={related.data.title} items={related.data.items} />}
      {cfg.whatsapp && <a className="btn ghost wide" href={`https://wa.me/${cfg.whatsapp}?text=${encodeURIComponent(`Olá! Tenho uma dúvida sobre ${p.name} (código ${p.sku}).`)}`} target="_blank" rel="noreferrer"><MessageCircle aria-hidden /> Tirar dúvida</a>}
      <div className="buybar">{p.simple && p.price ? (p.in_stock === false ? <span className="soft">Indisponível</span> : <><Qty value={qty} onChange={setQty} /><button className="btn" disabled={busy} onClick={() => void add()}>{busy ? "Adicionando…" : "Adicionar ao carrinho"}</button></>) : <a className="btn" href={p.url} target="_blank" rel="noreferrer">Escolher opções no site <ExternalLink aria-hidden /></a>}</div>
    </>}
  </main></>;
}
function Favorites() {
  const { favs } = useShop();
  const { data, error, retry } = useLoad("favs", () => api<{ items: Card[] }>("favorites"));
  const items = (data?.items || []).filter((p) => favs.includes(p.sku));
  return <><Top title="Favoritos" /><main><NotifyCard />{error ? <Fail text={error} retry={retry} /> : !data ? <Loading /> : !items.length ? <div className="blank"><p>Toque no coração de um produto para guardar aqui e saber quando o preço baixar ou ele voltar ao estoque.</p><Link className="btn" to="/buscar">Ver produtos</Link></div> : <div className="grid">{items.map((p) => <Tile key={p.sku} p={p} />)}</div>}</main></>;
}
function CartPage() {
  const { setCart, say } = useShop();
  const { data: c, error, retry, put } = useLoad("cart", async () => { const d = await api<Cart>("cart"); setCart(d); return d; });
  const [busy, setBusy] = useState(false), [cep, setCep] = useState(""), [ship, setShip] = useState<{ name: string; price: number }[] | null>(null);
  const change = async (action: string, data: Record<string, unknown>) => { setBusy(true); try { const d = await api<Cart>(action, data); put(d); setCart(d); setShip(null); } catch (e) { say(message(e)); } finally { setBusy(false); } };
  const quote = async (e: FormEvent) => { e.preventDefault(); setBusy(true); try { setShip((await api<{ options: { name: string; price: number }[] }>("cart_shipping", { cep })).options); } catch (x) { say(message(x)); } finally { setBusy(false); } };
  return <><header className="top"><h1>Carrinho</h1></header><main>
    {error ? <Fail text={error} retry={retry} /> : !c ? <Loading /> : !c.items.length ? <div className="blank"><p>Seu carrinho está vazio.</p><Link className="btn" to="/buscar">Ver produtos</Link></div> : <div className="stack">
      <ul className="cart">{c.items.map((i) => <li key={i.id}><Photo src={i.image} /><div><Link to={`/produto/${encodeURIComponent(i.sku)}`}>{i.name}</Link><b>{brl(i.price * i.qty)}</b><div className="row"><Qty value={i.qty} disabled={busy} onChange={(qty) => void change("cart_qty", { item: i.id, qty })} /><button className="icon" aria-label={`Retirar ${i.name}`} disabled={busy} onClick={() => void change("cart_remove", { item: i.id })}><Trash2 /></button></div></div></li>)}</ul>
      <section className="panel"><h2>Frete</h2><form className="cep" onSubmit={(e) => void quote(e)}><input inputMode="numeric" autoComplete="postal-code" aria-label="CEP" placeholder="Seu CEP" maxLength={9} value={cep} onChange={(e) => setCep(e.target.value)} /><button className="btn ghost" disabled={busy}>Calcular</button></form>
        {ship && (ship.length ? <ul className="lines">{ship.map((s, k) => <li key={k}><span>{s.name}</span><b>{s.price ? brl(s.price) : "Sem custo"}</b></li>)}</ul> : <p>O site não mostrou opções para este CEP. Fale com a loja.</p>)}</section>
      <section className="panel"><dl className="sum"><dt>Produtos</dt><dd>{brl(c.subtotal)}</dd>{c.discount > 0 && <><dt>Desconto</dt><dd>−{brl(c.discount)}</dd></>}</dl>
        <a className="btn wide" href={c.checkout} target="_blank" rel="noreferrer">Finalizar no site <ExternalLink aria-hidden /></a><p className="soft">Seu carrinho já está na sua conta. No site, entre com o mesmo login, escolha o frete e o pagamento.</p></section>
    </div>}
  </main></>;
}

/* ---------- Compra rápida ---------- */
function QuickPage() {
  const { setCart, say, cfg } = useShop(), nav = useNavigate(), first = useLoad("quick", () => api<{ items: QuickItem[]; exact: boolean }>("quick"));
  const [text, setText] = useState(""), [typed, setTyped] = useState<{ items: QuickItem[]; bad: string[]; exact: boolean } | null>(null), [qty, setQty] = useState<Record<string, number>>({}), [busy, setBusy] = useState("");
  const data = typed || first.data, ready = (data?.items || []).filter((i) => i.card?.price && i.card.simple), chosen = ready.filter((i) => qty[i.sku] > 0);
  const price = (i: QuickItem, n: number) => i.card!.steps.filter((s) => n >= s.qty).at(-1)?.price ?? i.card!.price!, sum = chosen.reduce((a, i) => a + price(i, qty[i.sku]) * qty[i.sku], 0);
  const read = async (e: FormEvent) => { e.preventDefault(); setBusy("l"); try { const d = await api<{ items: QuickItem[]; bad: string[]; exact: boolean }>("quick_list", { text }); setTyped(d); setQty(Object.fromEntries(d.items.map((i) => [i.sku, i.qty]))); } catch (x) { say(message(x)); } finally { setBusy(""); } };
  const add = async () => { setBusy("a"); try { const c = await api<Cart>("cart_many", { items: chosen.map((i) => ({ sku: i.card!.sku, qty: qty[i.sku] })) }); setCart(c); say(c.failed?.length ? `Ficou de fora: ${c.failed.join("; ")}` : "Produtos no carrinho."); nav("/carrinho"); } catch (x) { say(message(x)); } finally { setBusy(""); } };
  return <><Top title="Compra rápida" /><main className={chosen.length ? "withbar" : ""}><div className="stack">
    <form className="panel quick" onSubmit={(e) => void read(e)}><h2>Lista de códigos</h2><p className="soft">Um produto por linha: código e quantidade. Pode colar de uma planilha.</p><textarea aria-label="Lista de códigos e quantidades" rows={3} placeholder={"010053 2\n010101 10"} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="pair"><button className="btn" disabled={!!busy || !text.trim()}>{busy === "l" ? "Lendo…" : "Ler a lista"}</button>{typed && <button type="button" className="btn ghost" onClick={() => { setTyped(null); setQty({}); }}>Voltar aos de sempre</button>}</div>
      {!!typed?.bad.length && <p className="warn">Não entendi: {typed.bad.join(" · ")}</p>}</form>
    <h2>{typed ? "Sua lista" : "O que você costuma comprar"}</h2>
    {!typed && first.error ? <Fail text={first.error} retry={first.retry} /> : !data ? <Loading /> : !data.items.length ? <div className="blank"><p>Depois do primeiro pedido, seus produtos ficam aqui para comprar de novo.</p><Link className="btn" to="/buscar">Ver produtos</Link></div> : <ul className="cart">{data.items.map((i) => <li key={i.sku}><Photo src={i.card?.image || ""} /><div>
      {i.card ? <Link to={`/produto/${encodeURIComponent(i.card.sku)}`}>{i.name}</Link> : <span>{i.name}</span>}<small className="soft">Código {i.sku}{i.times > 0 && ` · ${i.times} ${i.times === 1 ? "pedido" : "pedidos"}, último em ${day(`${i.last}T12:00:00`)}`}</small>
      {!i.card?.price || !i.card.simple ? <p className="soft">{i.card ? "Escolha as opções na página do produto." : "Não está à venda no momento."}</p> : <><b>{brl(price(i, qty[i.sku] || 1))}</b>{i.card.mine && <small className="soft">Preço da sua conta. Normal: {brl(i.card.was!)}</small>}{i.card.steps.length > 0 && <small className="soft">{i.card.steps.map((s) => `${s.qty} ou mais: ${brl(s.price)}`).join(" · ")}</small>}
        {qty[i.sku] > 0 ? <div className="row"><Qty value={qty[i.sku]} disabled={!!busy} onChange={(n) => setQty({ ...qty, [i.sku]: n })} /><button className="icon" aria-label="Retirar" onClick={() => setQty({ ...qty, [i.sku]: 0 })}><Trash2 /></button></div> : <button className="btn ghost small" onClick={() => setQty({ ...qty, [i.sku]: i.qty })}>Incluir {i.qty}</button>}</>}</div></li>)}</ul>}
    {data && data.items.length > 0 && <p className="soft">{data.exact ? "" : "O preço da sua conta aparece no carrinho. "}No Pix ou boleto, 10% a menos. O frete é calculado no carrinho.</p>}
    {cfg.whatsapp && <a className="btn ghost" href={`https://wa.me/${cfg.whatsapp}?text=${encodeURIComponent("Olá! Quero condições para comprar pela minha empresa.")}`} target="_blank" rel="noreferrer"><MessageCircle aria-hidden /> Falar sobre compra para empresa</a>}
    {chosen.length > 0 && <div className="buybar"><b>{chosen.length} {chosen.length === 1 ? "produto" : "produtos"}, {brl(sum)}</b><button className="btn" disabled={!!busy} onClick={() => void add()}>{busy === "a" ? "Adicionando…" : "Pôr no carrinho"}</button></div>}
  </div></main></>;
}

/* ---------- Conta ---------- */
function Login() {
  const { cfg, me } = useShop(), nav = useNavigate(), back = (useLocation().state as { back?: string } | null)?.back || "/pedidos";
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [show, setShow] = useState(false), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  if (me) return <Navigate to={back} replace />;
  const go = async (e: FormEvent) => { e.preventDefault(); setBusy(true); setError(""); try { setAccount(await api<Account>("login", { email, password })); nav(back, { replace: true }); } catch (x) { setError(message(x)); } finally { setBusy(false); } };
  return <><Top title="Entrar" /><main><form className="login" onSubmit={(e) => void go(e)}>
    <p>Use o mesmo e-mail e senha do site da {cfg.name}.</p>
    <label>E-mail<input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
    <label>Senha<input type={show ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
    <label className="check"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Mostrar senha</label>
    {error && <p className="warn" role="alert">{error}</p>}
    <button className="btn wide" disabled={busy}>{busy ? "Entrando…" : "Entrar"}</button>
    <a href={`${cfg.site}/customer/account/forgotpassword/`} target="_blank" rel="noreferrer">Esqueci a senha</a><a href={`${cfg.site}/customer/account/create/`} target="_blank" rel="noreferrer">Criar conta no site</a>
  </form></main></>;
}
function AccountPage() {
  const { me, cfg, say, install, promo, setPromo } = useShop(), nav = useNavigate(), [push, setPush] = useState(false), [busy, setBusy] = useState(false);
  useEffect(() => { currentPush().then((s) => setPush(!!s), () => undefined); }, []);
  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (e) { say(message(e)); } finally { setBusy(false); } };
  const leave = (all: boolean) => run(async () => { if (all) await api("logout_all"); await turnOffPush().catch(() => undefined); setAccount(null); nav("/", { replace: true }); });
  return <><header className="top"><h1>Minha conta</h1></header><main className="stack">
    <section className="panel"><b>{me!.name}</b><p className="soft">{me!.email}</p><a href={`${cfg.site}/customer/account/`} target="_blank" rel="noreferrer">Alterar dados e endereços no site</a></section>
    <NotifyCard key={String(push)} />
    {push && <section className="panel"><p>As notificações dos seus pedidos estão ativas neste aparelho.</p><label className="check"><input type="checkbox" checked={promo} disabled={busy} onChange={(e) => { const on = e.target.checked; void run(() => setPromo(on)); }} /> Receber também ofertas e lembrete do carrinho</label><button className="btn ghost" disabled={busy} onClick={() => void run(async () => { await turnOffPush(); setPush(false); })}>Desativar notificações</button></section>}
    <Link className="btn ghost" to="/rapida"><Package aria-hidden /> Compra rápida</Link>
    <Link className="btn ghost" to="/favoritos"><Heart aria-hidden /> Meus favoritos</Link>
    {install && !installed() && <button className="btn" onClick={() => void install.prompt()}>Instalar aplicativo</button>}
    {cfg.whatsapp && <a className="btn ghost" href={`https://wa.me/${cfg.whatsapp}`} target="_blank" rel="noreferrer"><MessageCircle aria-hidden /> Falar com a loja</a>}
    <button className="btn ghost" disabled={busy} onClick={() => void leave(false)}>Sair</button><button className="link" disabled={busy} onClick={() => void leave(true)}>Sair de todos os aparelhos</button>
  </main></>;
}

const Private = ({ children }: { children: ReactNode }) => { const { me } = useShop(), loc = useLocation(); return me ? <>{children}</> : <Navigate to="/entrar" replace state={{ back: loc.pathname }} />; };

export default function App() {
  const [cfg, setCfg] = useState<Config | null>(null), [error, setError] = useState(""), [me, setMe] = useState(account), [count, setCount] = useState(0), [toast, setToast] = useState(""), [install, setInstall] = useState<InstallEvent | null>(null);
  const [favs, setFavs] = useState<string[]>([]), [promo, setPromoOn] = useState(false);
  const nav = useNavigate(), loc = useLocation(), timer = useRef(0);
  const load = useCallback(() => { setError(""); api<Config>("config").then(setCfg, (e) => setError(message(e))); }, []);
  const say = useCallback((m: string) => { setToast(m); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setToast(""), 4500); }, []);
  const setCart = useCallback((c: Cart) => setCount(c.items.reduce((n, i) => n + i.qty, 0)), []);
  const toggleFav = async (sku: string) => setFavs((await api<{ favs: string[] }>("favorite", { sku, on: !favs.includes(sku) })).favs);
  const setPromo = async (on: boolean) => { await api("promo", { on }); setPromoOn(on); };
  useEffect(load, [load]);
  useEffect(() => {
    const conta = () => { const a = account(); setMe(a); if (!a) { setCount(0); setFavs([]); setPromoOn(false); } };
    const inst = (e: Event) => { e.preventDefault(); setInstall(e as InstallEvent); };
    const done = () => setInstall(null);
    const open = (e: MessageEvent) => { if (typeof e.data?.go === "string") nav(e.data.go); };
    window.addEventListener("conta", conta); window.addEventListener("beforeinstallprompt", inst); window.addEventListener("appinstalled", done); navigator.serviceWorker?.addEventListener("message", open);
    return () => { window.removeEventListener("conta", conta); window.removeEventListener("beforeinstallprompt", inst); window.removeEventListener("appinstalled", done); navigator.serviceWorker?.removeEventListener("message", open); };
  }, [nav]);
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  useEffect(() => { if (me && cfg?.enabled) { api<Cart>("cart").then(setCart, () => undefined); api<{ promo: boolean; favs: string[] }>("me").then((d) => { setFavs(d.favs); setPromoOn(d.promo); }, () => undefined); } }, [me, cfg?.enabled, setCart]);
  useEffect(() => {
    if (!cfg) return;
    document.title = cfg.name;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(cfg.color.slice(i, i + 2), 16));
    document.documentElement.style.setProperty("--accent", cfg.color);
    document.documentElement.style.setProperty("--on-accent", (r * 299 + g * 587 + b * 114) / 1000 > 140 ? "#1c2126" : "#ffffff");
  }, [cfg]);

  if (error) return <div className="cover"><Fail text={error} retry={load} /></div>;
  if (!cfg) return <div className="cover" aria-label="Carregando"><div className="spin" /></div>;
  if (!cfg.enabled) return <div className="cover"><div className="blank"><h1>{cfg.name}</h1><p>Nosso aplicativo está quase pronto. Volte em breve.</p></div></div>;
  const tab = (to: string, icon: ReactNode, text: string, badge = 0) => <NavLink to={to} end={to === "/"}>{icon}{badge > 0 && <em>{badge > 99 ? "99+" : badge}</em>}<span>{text}</span></NavLink>;
  return <Ctx.Provider value={{ cfg, me, count, favs, promo, setPromo, toggleFav, setCart, say, install }}>
    <Routes>
      <Route path="/" element={<HomePage />} /><Route path="/buscar" element={<SearchPage />} /><Route path="/produto/:sku" element={<ProductPage />} /><Route path="/entrar" element={<Login />} />
      <Route path="/pedidos" element={<Private><Orders /></Private>} /><Route path="/pedido/:number" element={<Private><OrderPage /></Private>} /><Route path="/rapida" element={<Private><QuickPage /></Private>} /><Route path="/carrinho" element={<Private><CartPage /></Private>} /><Route path="/favoritos" element={<Private><Favorites /></Private>} /><Route path="/conta" element={<Private><AccountPage /></Private>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    <div className="toast" role="status">{toast && <p>{toast}</p>}</div>
    <nav className="tabs" aria-label="Principal">{tab("/", <Home />, "Início")}{tab("/buscar", <Search />, "Produtos")}{tab("/pedidos", <Package />, "Pedidos")}{tab("/carrinho", <ShoppingCart />, "Carrinho", count)}{tab("/conta", <User />, "Conta")}</nav>
  </Ctx.Provider>;
}
