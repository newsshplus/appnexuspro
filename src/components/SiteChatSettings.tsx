import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Copy, Loader2, Plus } from "lucide-react";

type Store = {
  id: string; name: string; public_key: string; enabled: boolean; allowed_origins: string[]; title: string; subtitle: string;
  primary_color: string; position: "right" | "left"; greeting: string; system_prompt: string | null;
};
type SessionRow = { id: string; contact_email: string | null; messages_count: number; handoff: boolean; checkout_order_id: string | null; page_url: string | null; last_at: string };

const randomKey = () => Array.from(crypto.getRandomValues(new Uint8Array(18))).map((b) => b.toString(16).padStart(2, "0")).join("");
const db = supabase as any;

export default function SiteChatSettings() {
  const [stores, setStores] = useState<Store[]>([]);
  const [current, setCurrent] = useState<Store | null>(null);
  const [origins, setOrigins] = useState("");
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await db.from("site_chat_stores").select("*").order("created_at");
    if (error) toast.error("Não foi possível carregar o chat do site. Execute o SQL de instalação (docs/SITE_CHAT.sql).");
    const list = (data || []) as Store[];
    setStores(list);
    setCurrent((prev) => list.find((s) => s.id === prev?.id) || list[0] || null);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!current) { setSessions([]); return; }
    setOrigins((current.allowed_origins || []).join("\n"));
    void (async () => {
      const { data } = await db.from("site_chat_sessions").select("id,contact_email,messages_count,handoff,checkout_order_id,page_url,last_at").eq("store_id", current.id).order("last_at", { ascending: false }).limit(20);
      setSessions((data || []) as SessionRow[]);
    })();
  }, [current?.id]);

  const create = async () => {
    const name = window.prompt("Nome da loja (ex.: HF Multiferramentas)");
    if (!name?.trim()) return;
    const { error } = await db.from("site_chat_stores").insert({ name: name.trim(), public_key: randomKey(), enabled: false });
    if (error) return toast.error(error.message);
    toast.success("Loja criada. Informe o endereço do site em Origens permitidas e ative.");
    await load();
  };

  const save = async () => {
    if (!current) return;
    const list = origins.split(/[\s,]+/).map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean);
    if (list.some((o) => !/^https:\/\/[^/\s]+$/i.test(o))) return toast.error("Origens devem ser no formato https://www.sualoja.com.br (sem caminho).");
    setSaving(true);
    const { id, ...rest } = current;
    const { error } = await db.from("site_chat_stores").update({ ...rest, allowed_origins: list, updated_at: new Date().toISOString() }).eq("id", id);
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Configuração salva.");
    await load();
  };

  const set = (patch: Partial<Store>) => setCurrent((c) => (c ? { ...c, ...patch } : c));
  const snippet = current
    ? `<script src="${window.location.origin}/nexus-chat.js" data-key="${current.public_key}" data-api="${import.meta.env.VITE_SUPABASE_URL}/functions/v1/site-chat" defer></script>`
    : "";

  if (loading) return <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        {stores.map((s) => (
          <Button key={s.id} size="sm" variant={current?.id === s.id ? "default" : "outline"} onClick={() => setCurrent(s)}>{s.name}</Button>
        ))}
        <Button size="sm" variant="outline" onClick={create}><Plus className="mr-1 h-4 w-4" /> Nova loja</Button>
      </div>

      {!current ? (
        <Card><CardContent className="p-6 text-sm text-muted-foreground">Nenhuma loja configurada. Clique em “Nova loja” para criar o chat de vendas do seu site Magento.</CardContent></Card>
      ) : (
        <>
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base">Configuração do chat <Badge variant={current.enabled ? "default" : "secondary"}>{current.enabled ? "Ativo" : "Desativado"}</Badge></CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-3"><Switch checked={current.enabled} onCheckedChange={(v) => set({ enabled: v })} /><Label>Chat ativo no site</Label></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div><Label>Nome interno</Label><Input value={current.name} onChange={(e) => set({ name: e.target.value })} /></div>
                <div><Label>Título do chat</Label><Input value={current.title} onChange={(e) => set({ title: e.target.value })} /></div>
                <div><Label>Subtítulo</Label><Input value={current.subtitle} onChange={(e) => set({ subtitle: e.target.value })} /></div>
                <div className="flex items-end gap-3">
                  <div className="flex-1"><Label>Cor principal</Label><Input type="color" value={current.primary_color} onChange={(e) => set({ primary_color: e.target.value })} className="h-10 p-1" /></div>
                  <div className="flex-1"><Label>Posição</Label>
                    <select className="h-10 w-full rounded-md border bg-background px-2 text-sm" value={current.position} onChange={(e) => set({ position: e.target.value as "left" | "right" })}>
                      <option value="right">Direita</option><option value="left">Esquerda</option>
                    </select></div>
                </div>
              </div>
              <div><Label>Mensagem de boas-vindas</Label><Textarea rows={2} value={current.greeting} onChange={(e) => set({ greeting: e.target.value })} /></div>
              <div><Label>Origens permitidas do site (uma por linha)</Label>
                <Textarea rows={3} placeholder="https://www.sualoja.com.br" value={origins} onChange={(e) => setOrigins(e.target.value)} />
                <p className="mt-1 text-xs text-muted-foreground">Só estes endereços conseguem usar o chat. Inclua com e sem “www” se ambos existirem.</p></div>
              <div><Label>Instruções extras para a IA (opcional)</Label><Textarea rows={3} value={current.system_prompt || ""} onChange={(e) => set({ system_prompt: e.target.value })} placeholder="Ex.: prazos de entrega, política de troca, tom de voz da marca." /></div>
              <Button onClick={save} disabled={saving}>{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null} Salvar</Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Instalação no Magento (sem acesso ao servidor)</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
                <li>Salve a configuração acima com o endereço do site em “Origens permitidas” e ative o chat.</li>
                <li>No painel do Magento: <b>Conteúdo &gt; Design &gt; Configuração</b> &gt; edite a vista da loja &gt; <b>HTML Head</b> &gt; <b>Scripts e folhas de estilo</b>.</li>
                <li>Cole o código abaixo no fim do campo e salve. Limpe o cache em <b>Sistema &gt; Gestão de Cache</b>.</li>
              </ol>
              <div className="relative rounded-md border bg-muted/40 p-3 pr-12 font-mono text-xs break-all">{snippet}
                <Button size="icon" variant="ghost" className="absolute right-1 top-1 h-8 w-8" onClick={() => { void navigator.clipboard.writeText(snippet); toast.success("Código copiado."); }}><Copy className="h-4 w-4" /></Button></div>
              <p className="text-xs text-muted-foreground">Se o chat não aparecer em páginas de checkout, é a política de segurança (CSP) do Magento bloqueando scripts externos; nas demais páginas funciona normalmente.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Conversas recentes</CardTitle></CardHeader>
            <CardContent>
              {sessions.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma conversa ainda.</p> : (
                <div className="space-y-2">{sessions.map((s) => (
                  <div key={s.id} className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-xs">
                    <span className="font-medium">{s.contact_email || "visitante"}</span>
                    <span className="text-muted-foreground">{s.messages_count} msgs · {new Date(s.last_at).toLocaleString("pt-BR")}</span>
                    {s.handoff && <Badge variant="destructive">pediu atendente</Badge>}
                    {s.checkout_order_id && <Badge>checkout criado</Badge>}
                    {s.page_url && <span className="max-w-full truncate text-muted-foreground">{s.page_url}</span>}
                  </div>))}</div>)}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
