import { useEffect, useState } from "react";
import { Copy, Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";
import { presetForRole } from "@/lib/menu-registry";
import { newPassword, suggestEmail, unlinkedSellers } from "@/lib/seller-link";

interface Row { name: string; sales: number; email: string; on: boolean; error?: string }
interface Made { name: string; email: string; password: string }

async function loadRows(): Promise<Row[]> {
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10), sold: (string | null)[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("sales_orders").select("id,vendedora").gte("data_pedido", since).order("id").range(from, from + 999);
    if (error) throw error;
    sold.push(...(data || []).map((r: any) => r.vendedora));
    if ((data || []).length < 1000) break;
  }
  const { data, error } = await supabase.from("seller_assignments").select("seller_name");
  if (error) throw error;
  return unlinkedSellers(sold, (data || []).map((r: any) => r.seller_name || "")).map((s) => ({ ...s, email: "", on: s.sales > 1 }));
}

/** Cria de uma vez o usuário de cada vendedor da planilha, já vinculado pelo nome exato. */
export default function SellerSetup({ onCreated }: { onCreated: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [made, setMade] = useState<Made[]>([]);
  const [domain, setDomain] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  useEffect(() => { loadRows().then(setRows).catch((e) => setFailed(e?.message || "falha ao ler")); }, []);

  const set = (name: string, v: Partial<Row>) => setRows((p) => p.map((r) => (r.name === name ? { ...r, ...v } : r)));
  const chosen = rows.filter((r) => r.on);
  const emails = chosen.map((r) => r.email.trim().toLowerCase());
  const ready = chosen.length > 0 && emails.every((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) && new Set(emails).size === emails.length;

  const create = async () => {
    setBusy(true);
    let ok = 0;
    for (const r of chosen) {
      const email = r.email.trim().toLowerCase(), password = newPassword();
      const { data, error } = await supabase.functions.invoke("create-user", { method: "POST", body: { email, password, full_name: r.name, role: "user", seller_name: r.name, menu_permissions: Object.entries(presetForRole("user")).map(([menu_key, allowed]) => ({ menu_key, allowed })) } });
      const why = error ? await edgeErrorMessage(error) : data?.error;
      if (why) { set(r.name, { error: /already|registered|exists/i.test(why) ? "Este e-mail já tem usuário. Use outro ou vincule na lista abaixo." : why }); continue; }
      ok++;
      setMade((p) => [...p, { name: r.name, email, password }]);
      setRows((p) => p.filter((x) => x.name !== r.name));
    }
    setBusy(false);
    if (ok) { toast.success(`${ok} vendedor${ok === 1 ? " criado e vinculado" : "es criados e vinculados"}. Copie as senhas antes de sair.`); onCreated(); }
    if (ok < chosen.length) toast.error("Alguns não foram criados. Veja o motivo em cada nome.");
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(made.map((m) => `${m.name}\nE-mail: ${m.email}\nSenha: ${m.password}`).join("\n\n")); toast.success("Acessos copiados."); }
    catch { toast.error("Não foi possível copiar. Selecione o texto na tela."); }
  };

  if (failed) return <p className="mb-6 text-xs text-warning">Não foi possível ler os vendedores da planilha: {failed}</p>;
  if (!rows.length && !made.length) return null;
  return (
    <section className="rounded-xl border border-border bg-card p-4 sm:p-6 mb-6 space-y-3">
      <div>
        <h3 className="text-sm font-bold flex items-center gap-2"><UserPlus className="w-4 h-4 text-primary" /> Criar os vendedores da planilha</h3>
        <p className="text-xs text-muted-foreground mt-1">Quem vendeu nos últimos 90 dias e ainda não tem usuário. O vínculo usa o nome exato da planilha, e a senha é criada na hora.</p>
      </div>
      {made.length > 0 && <div className="rounded-lg border border-primary/40 p-3 space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2"><b>Copie agora: as senhas não aparecem de novo</b><Button size="sm" variant="outline" className="h-8 gap-1 text-xs" onClick={() => void copy()}><Copy className="h-3.5 w-3.5" /> Copiar acessos</Button></div>
        {made.map((m) => <p key={m.email} className="break-words"><b>{m.name}</b><br />{m.email} · <span className="font-mono">{m.password}</span></p>)}
      </div>}
      {rows.length > 0 && <>
        <div className="flex gap-2">
          <Input aria-label="Final do e-mail da loja" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="Final do e-mail: sualoja.com.br" className="h-9 min-w-0 text-sm" />
          <Button size="sm" variant="outline" className="h-9 shrink-0 text-xs" disabled={!domain.includes(".") || busy} onClick={() => setRows((p) => p.map((r) => ({ ...r, email: r.email || suggestEmail(r.name, domain) })))}>Sugerir e-mails</Button>
        </div>
        {rows.map((r) => <div key={r.name} className="space-y-1">
          <div className="grid gap-2 sm:grid-cols-2 sm:items-center">
            <label className="flex items-center gap-2 text-xs min-w-0"><Checkbox checked={r.on} disabled={busy} onCheckedChange={(v) => set(r.name, { on: v === true })} /><span className="min-w-0 break-words"><b>{r.name}</b> <span className="text-muted-foreground">· {r.sales} venda{r.sales === 1 ? "" : "s"}</span></span></label>
            <Input type="email" aria-label={`E-mail de ${r.name}`} value={r.email} disabled={!r.on || busy} onChange={(e) => set(r.name, { email: e.target.value, error: undefined })} placeholder="E-mail de acesso" className="h-9 text-sm" />
          </div>
          {r.error && <p className="text-xs text-destructive">{r.error}</p>}
        </div>)}
        <Button className="gap-2" disabled={!ready || busy} onClick={() => void create()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />} Criar e vincular {chosen.length}</Button>
        {!ready && chosen.length > 0 && <p className="text-[11px] text-muted-foreground">Preencha um e-mail diferente para cada nome marcado.</p>}
      </>}
    </section>
  );
}
