import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { edgeErrorMessage } from "@/lib/edgeError";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

const db = supabase as any;
type Cfg = { enabled: boolean; recovery_alert?: boolean; inbox_id: string; phones: string[]; missed_call_inbox_id: string; slow_reply_minutes: number; slow_reply_notify_manager: boolean; postsale_days: number; postsale_inbox_id: string; quote_chase_days: number; quote_chase_inbox_id: string; bridge_enabled: boolean; bridge_direct_inbox_id: string; bridge_official_number: string; bridge_max_per_hour: number; quote_chase_step2_days: number; quote_chase_step2_text: string; order_watch_enabled: boolean; order_watch_inbox_id: string; order_watch_cold: boolean; order_watch_email: boolean; cart_recovery_hours: number; cart_recovery_inbox_id: string };

/** Configura o resumo diário do gestor no WhatsApp e o aviso automático ao cliente que ligou e não foi atendido. */
export default function DailyDigestSettings() {
  const [cfg, setCfg] = useState<Cfg>({ enabled: false, inbox_id: "", phones: [], missed_call_inbox_id: "", slow_reply_minutes: 0, slow_reply_notify_manager: true, postsale_days: 0, postsale_inbox_id: "", quote_chase_days: 0, quote_chase_inbox_id: "", bridge_enabled: false, bridge_direct_inbox_id: "", bridge_official_number: "", bridge_max_per_hour: 20, quote_chase_step2_days: 0, quote_chase_step2_text: "", order_watch_enabled: false, order_watch_inbox_id: "", order_watch_cold: false, order_watch_email: true, cart_recovery_hours: 0, cart_recovery_inbox_id: "" });
  const [phones, setPhones] = useState("");
  const [inboxes, setInboxes] = useState<{ id: string; name: string; provider: string | null }[]>([]);
  const [busy, setBusy] = useState("");
  const [preview, setPreview] = useState("");
  const [bridges, setBridges] = useState<{ id: string; contact_name: string | null; phone_tail: string; introduced_at: string }[]>([]);

  const call = useCallback(async (payload: Record<string, unknown>) => {
    const { data, error } = await supabase.functions.invoke("daily-digest", { body: payload });
    if (error) throw new Error((data as any)?.error || error.message);
    if ((data as any)?.error) throw new Error((data as any).error);
    return data as any;
  }, []);

  const [samples, setSamples] = useState<Record<string, string>>({});
  const showPreview = async (fn: string) => {
    const { data, error } = await supabase.functions.invoke(fn, { body: { dry_run: true } });
    if (error) throw new Error(await edgeErrorMessage(error));
    const list = ((data as any)?.preview || []) as { to: string; email?: boolean; text: string }[];
    setSamples((s) => ({ ...s, [fn]: (data as any)?.skipped || (list.length ? list.map((p) => `Para ${p.to}${p.email ? " e e-mail" : ""}\n${p.text}`).join("\n\n———\n\n") : "Nada para enviar agora.") }));
  };

  useEffect(() => {
    void (async () => {
      const { data } = await db.from("whatsapp_inboxes").select("id,name,provider").order("name");
      setInboxes(data || []);
      try { const { data: b } = await db.from("whatsapp_channel_bridges").select("id,contact_name,phone_tail,introduced_at").order("introduced_at", { ascending: false }).limit(10); setBridges(b || []); } catch { /* tabela ainda não criada */ }
      try { const r = await call({ action: "get_config" }); const c = { enabled: false, inbox_id: "", phones: [], missed_call_inbox_id: "", slow_reply_minutes: 0, slow_reply_notify_manager: true, postsale_days: 0, postsale_inbox_id: "", quote_chase_days: 0, quote_chase_inbox_id: "", bridge_enabled: false, bridge_direct_inbox_id: "", bridge_official_number: "", bridge_max_per_hour: 20, quote_chase_step2_days: 0, quote_chase_step2_text: "", order_watch_enabled: false, order_watch_inbox_id: "", order_watch_cold: false, order_watch_email: true, cart_recovery_hours: 0, cart_recovery_inbox_id: "", ...(r.config || {}) }; setCfg(c); setPhones((c.phones || []).join(", ")); } catch { /* sem configuração */ }
    })();
  }, [call]);

  const run = async (name: string, fn: () => Promise<void>) => { setBusy(name); try { await fn(); } catch (e) { toast.error(e instanceof Error ? e.message : "Falha."); } finally { setBusy(""); } };
  const save = () => run("save", async () => { const r = await call({ action: "save_config", config: { ...cfg, phones } }); setCfg(r.config); setPhones((r.config.phones || []).join(", ")); toast.success("Configuração salva."); });

  const sel = (value: string, onChange: (v: string) => void, empty: string) => (
    <select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{empty}</option>
      {inboxes.map((i) => <option key={i.id} value={i.id}>{i.name}{i.provider === "meta_cloud_api" ? " (API oficial)" : ""}</option>)}
    </select>
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle className="text-base">Resumo diário do gestor (todo dia às 8h, seg–sáb)</CardTitle>
          <p className="text-sm text-muted-foreground">Vendas de ontem, ligações por vendedor, tempo de resposta no WhatsApp em horário comercial, leads perdidos para o bolsão e integrações paradas.</p></CardHeader>
        <CardContent className="space-y-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cfg.enabled} onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })} /> Enviar automaticamente todo dia</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cfg.recovery_alert !== false} onChange={(e) => setCfg({ ...cfg, recovery_alert: e.target.checked })} /> Avisar cada vendedor no sino do sistema sobre clientes para recuperar (não envia nada ao cliente)</label>
          <div><Label>Enviar pela caixa</Label>{sel(cfg.inbox_id, (v) => setCfg({ ...cfg, inbox_id: v }), "Escolher caixa")}
            <p className="mt-1 text-xs text-muted-foreground">Na API oficial da Meta, o texto livre só chega se o gestor tiver falado com a caixa nas últimas 24 h. Prefira uma caixa Evolution.</p></div>
          <div><Label>Telefones que recebem (com DDI/DDD, separados por vírgula)</Label><Input value={phones} onChange={(e) => setPhones(e.target.value)} placeholder="5547999999999, 5511988888888" /></div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void save()} disabled={!!busy}>{busy === "save" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Salvar</Button>
            <Button variant="outline" disabled={!!busy} onClick={() => void run("prev", async () => { const r = await call({ action: "preview" }); setPreview(r.text); })}>{busy === "prev" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Ver prévia de ontem</Button>
            <Button variant="outline" disabled={!!busy} onClick={() => void run("send", async () => { await call({ action: "send", force: true }); toast.success("Resumo enviado."); })}>{busy === "send" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Enviar agora (teste)</Button>
          </div>
          {preview && <pre className="whitespace-pre-wrap rounded-md border bg-muted/40 p-3 text-sm">{preview}</pre>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Chamada perdida: avisar o cliente no WhatsApp</CardTitle>
          <p className="text-sm text-muted-foreground">Quando uma chamada recebida não é atendida, ela é marcada como perdida (aparece no resumo). Se escolher uma caixa abaixo, o cliente que já tem conversa nela recebe "vimos que você ligou…" (8h–20h). Desligado por padrão; não funciona na API oficial.</p></CardHeader>
        <CardContent className="space-y-3">
          {sel(cfg.missed_call_inbox_id, (v) => setCfg({ ...cfg, missed_call_inbox_id: v }), "Não avisar (só registrar)")}
          <Button onClick={() => void save()} disabled={!!busy}>Salvar</Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Alerta de demora na hora</CardTitle>
          <p className="text-sm text-muted-foreground">Quando um cliente espera resposta humana além do limite (contado só em horário comercial), o vendedor recebe um pop-up e o gestor, uma mensagem no WhatsApp (usa a caixa e os telefones do resumo diário). Deixe 0 para desligar. Sugestão: 5 minutos, antes do prazo de repasse ao bolsão.</p></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center gap-2"><Label>Limite (minutos)</Label><Input type="number" min={0} max={120} className="w-24" value={cfg.slow_reply_minutes} onChange={(e) => setCfg({ ...cfg, slow_reply_minutes: Math.max(0, Math.min(120, Number(e.target.value) || 0)) })} /></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cfg.slow_reply_notify_manager} onChange={(e) => setCfg({ ...cfg, slow_reply_notify_manager: e.target.checked })} /> Avisar o gestor por WhatsApp</label>
          <Button onClick={() => void save()} disabled={!!busy}>Salvar</Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Status do pedido e rastreio para o cliente</CardTitle>
          <p className="text-sm text-muted-foreground">O robô confere os pedidos do site no Magento a cada 10 minutos (8h–20h) e avisa o cliente quando o status muda, quando entra um rastreio e quando a loja escreve um recado marcado como "visível na loja" ou "notificar cliente". Com o link da transportadora, ele também consulta o trajeto a cada 3 horas, quando a página permite leitura (Correios não permite). Pedidos de marketplace ficam de fora. Pedidos anteriores à ativação só recebem as próximas mudanças.</p></CardHeader>
        <CardContent className="space-y-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cfg.order_watch_enabled} onChange={(e) => setCfg({ ...cfg, order_watch_enabled: e.target.checked })} /> Avisar o cliente sobre o pedido</label>
          {sel(cfg.order_watch_inbox_id, (v) => setCfg({ ...cfg, order_watch_inbox_id: v }), "Escolher caixa principal")}
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={cfg.order_watch_email} onChange={(e) => setCfg({ ...cfg, order_watch_email: e.target.checked })} /> <span>Enviar também por e-mail. Quem tem os dois recebe pelos dois; quem não tem conversa no WhatsApp recebe só o e-mail. Quem envia é o Magento, com o remetente da loja: em Lojas › Configuração › Vendas › E-mails de vendas, "Comentários do pedido" precisa estar ativo.</span></label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={cfg.order_watch_cold} onChange={(e) => setCfg({ ...cfg, order_watch_cold: e.target.checked })} /> <span>Avisar também quem comprou no site e nunca conversou conosco (até 5 clientes novos por rodada, sempre pelo número direto). Aumenta o risco de bloqueio do número.</span></label>
          <div className="flex flex-wrap gap-2"><Button onClick={() => void save()} disabled={!!busy}>Salvar</Button>
            <Button variant="outline" disabled={!!busy} onClick={() => void run("order", () => showPreview("order-status-watch"))}>{busy === "order" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Ver prévia (não envia)</Button></div>
          {samples["order-status-watch"] && <pre className="whitespace-pre-wrap rounded-md border bg-muted/40 p-3 text-sm">{samples["order-status-watch"]}</pre>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Carrinho abandonado no site</CardTitle>
          <p className="text-sm text-muted-foreground">Uma única mensagem com os itens deixados no carrinho do site, só para quem já conversa conosco e não está em atendimento. Antes de enviar, o sistema confere no Magento se o carrinho continua aberto e se o cliente não comprou. 9h–19h, máx. 15 por rodada e 1 lembrete por cliente a cada 15 dias.</p></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center gap-2"><Label>Enviar após (horas)</Label><Input type="number" min={0} max={72} className="w-24" value={cfg.cart_recovery_hours} onChange={(e) => setCfg({ ...cfg, cart_recovery_hours: Math.max(0, Math.min(72, Number(e.target.value) || 0)) })} /><span className="text-xs text-muted-foreground">0 = desligado · sugestão: 3</span></div>
          {sel(cfg.cart_recovery_inbox_id, (v) => setCfg({ ...cfg, cart_recovery_inbox_id: v }), "Escolher caixa principal")}
          <div className="flex flex-wrap gap-2"><Button onClick={() => void save()} disabled={!!busy}>Salvar</Button>
            <Button variant="outline" disabled={!!busy} onClick={() => void run("cart", () => showPreview("cart-recovery-whatsapp"))}>{busy === "cart" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Ver prévia (não envia)</Button></div>
          {samples["cart-recovery-whatsapp"] && <pre className="whitespace-pre-wrap rounded-md border bg-muted/40 p-3 text-sm">{samples["cart-recovery-whatsapp"]}</pre>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Pós-venda: pesquisa de satisfação no WhatsApp</CardTitle>
          <p className="text-sm text-muted-foreground">Alguns dias depois do pedido, o cliente que já conversa conosco recebe "de 1 a 5, que nota você dá?". Nota baixa (1–3) gera pedido de comentário, alerta ao gestor (telefones do resumo diário) e a conversa fica pendente para a equipe. Envia 9h–19h, no máximo 25 por rodada e 1 pesquisa por cliente a cada 30 dias. Não funciona na API oficial.</p></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center gap-2"><Label>Enviar após (dias do pedido)</Label><Input type="number" min={0} max={60} className="w-24" value={cfg.postsale_days} onChange={(e) => setCfg({ ...cfg, postsale_days: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })} /><span className="text-xs text-muted-foreground">0 = desligado · sugestão: 7</span></div>
          {sel(cfg.postsale_inbox_id, (v) => setCfg({ ...cfg, postsale_inbox_id: v }), "Escolher caixa Evolution")}
          <Button onClick={() => void save()} disabled={!!busy}>Salvar</Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Cobrança de orçamento esquecido</CardTitle>
          <p className="text-sm text-muted-foreground">Proposta do PDV enviada e sem pagamento há N dias recebe um lembrete no WhatsApp (e, se configurado, uma 2ª cobrança com incentivo) (com o link de pagamento), só se o cliente já tem conversa na caixa e não falou conosco depois da proposta. 9h–19h, máx. 20 por rodada. Não funciona na API oficial.</p></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center gap-2"><Label>Cobrar após (dias)</Label><Input type="number" min={0} max={60} className="w-24" value={cfg.quote_chase_days} onChange={(e) => setCfg({ ...cfg, quote_chase_days: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })} /><span className="text-xs text-muted-foreground">0 = desligado · sugestão: 3</span></div>
          {sel(cfg.quote_chase_inbox_id, (v) => setCfg({ ...cfg, quote_chase_inbox_id: v }), "Escolher caixa Evolution")}
          <div className="flex items-center gap-2"><Label>2ª cobrança após mais (dias, 0 = sem)</Label><Input type="number" min={0} max={60} className="w-24" value={cfg.quote_chase_step2_days} onChange={(e) => setCfg({ ...cfg, quote_chase_step2_days: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })} /></div>
          <div><Label>Incentivo na 2ª cobrança (opcional)</Label><Input value={cfg.quote_chase_step2_text} onChange={(e) => setCfg({ ...cfg, quote_chase_step2_text: e.target.value })} placeholder="Ex.: Fechando até amanhã, o frete é por nossa conta." /></div>
          <Button onClick={() => void save()} disabled={!!busy}>Salvar</Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Ponte: API oficial → número direto</CardTitle>
          <p className="text-sm text-muted-foreground">O chatbot sempre inicia o atendimento pela API oficial e a conversa continua nela enquanto o prazo de 24 h da Meta (desde a última mensagem do cliente) estiver aberto. Só depois que o prazo expira, com a ponte ligada, as etapas automáticas (pós-venda, cobrança de orçamento, aviso de produto, follow-up, chamada perdida e avisos ao gestor) seguem pelo número direto (não oficial), avisando <strong>uma única vez</strong> o cliente: "você entrou em contato pelo nosso número oficial e estamos dando continuidade por este número, o contato direto da empresa". Quando o cliente responder, a conversa continua na caixa direta.</p></CardHeader>
        <CardContent className="space-y-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cfg.bridge_enabled} onChange={(e) => setCfg({ ...cfg, bridge_enabled: e.target.checked })} /> Ligar a ponte</label>
          <div><Label>Caixa do número direto (Evolution)</Label>{sel(cfg.bridge_direct_inbox_id, (v) => setCfg({ ...cfg, bridge_direct_inbox_id: v }), "Escolher caixa direta")}</div>
          <div><Label>Número oficial que aparece na mensagem (opcional)</Label><Input value={cfg.bridge_official_number} onChange={(e) => setCfg({ ...cfg, bridge_official_number: e.target.value })} placeholder="+55 47 3842-1257" /></div>
          <div><Label>Limite de clientes novos por hora (proteção contra bloqueio)</Label><Input type="number" min={1} max={200} value={cfg.bridge_max_per_hour} onChange={(e) => setCfg({ ...cfg, bridge_max_per_hour: Number(e.target.value) || 20 })} /></div>
          <Button onClick={() => void save()} disabled={!!busy}>Salvar</Button>
          {bridges.length > 0 && <div className="text-xs text-muted-foreground"><p className="font-semibold">Últimos clientes passados ao número direto:</p>{bridges.map((b) => <p key={b.id}>{b.contact_name || "Cliente"} (…{b.phone_tail.slice(-4)}) · {new Date(b.introduced_at).toLocaleDateString("pt-BR")}</p>)}</div>}
        </CardContent>
      </Card>
    </div>
  );
}
