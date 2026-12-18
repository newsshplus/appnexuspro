import { useCallback, useEffect, useState } from "react";
import { UsersRound, Plus, Trash2, RefreshCw, Inbox, Route } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";

type Team = { id:string; name:string; inbox_id:string|null; routing_keywords:string[]; is_default:boolean; is_active:boolean; distribution_mode?:string; sla_minutes?:number };
type Member = { team_id:string; user_id:string; is_active:boolean };
type Profile = { id:string; full_name:string|null; display_name:string|null; email:string|null };
type InboxRow = { id:string; name:string };

export default function WhatsAppTeamsPage() {
  const { isAdmin } = useAuth();
  const [teams,setTeams] = useState<Team[]>([]);
  const [members,setMembers] = useState<Member[]>([]);
  const [profiles,setProfiles] = useState<Profile[]>([]);
  const [inboxes,setInboxes] = useState<InboxRow[]>([]);
  const [name,setName] = useState("");
  const [inboxId,setInboxId] = useState("global");
  const [keywords,setKeywords] = useState("");
  const [isDefault,setIsDefault] = useState(false);
  const [memberChoices,setMemberChoices] = useState<Record<string,string>>({});
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [t,m,p,i] = await Promise.all([
        (supabase as any).from("whatsapp_teams").select("*").order("sort_order").order("name"),
        (supabase as any).from("whatsapp_team_members").select("team_id,user_id,is_active").eq("is_active",true),
        (supabase as any).from("profiles").select("id,full_name,display_name,email").order("full_name"),
        (supabase as any).from("whatsapp_inboxes").select("id,name").order("name"),
      ]);
      for (const result of [t,m,p,i]) if (result.error) throw result.error;
      setTeams(t.data||[]); setMembers(m.data||[]); setProfiles(p.data||[]); setInboxes(i.data||[]);
    } catch (error:any) { toast.error("Não foi possível carregar equipas e filas: "+error.message); }
    finally { setLoading(false); }
  },[]);
  useEffect(()=>{ if(isAdmin) void load(); },[isAdmin,load]);

  const createTeam = async () => {
    const cleanName=name.trim();
    if(!cleanName) return toast.error("Indique o nome do sector ou equipa.");
    const routing_keywords=keywords.split(",").map(x=>x.trim()).filter(Boolean);
    setSaving(true);
    try {
      const {error}=await (supabase as any).from("whatsapp_teams").insert({
        name:cleanName, inbox_id:inboxId==="global"?null:inboxId, routing_keywords, is_default:isDefault,
        sort_order:teams.length,
      });
      if(error) throw error;
      toast.success("Sector criado. Adicione os utilizadores que vão receber esta fila.");
      setName("");setKeywords("");setIsDefault(false);await load();
    } catch(error:any){toast.error("Não foi possível criar o sector: "+error.message);}
    finally{setSaving(false);}
  };
  const addMember = async (teamId:string) => {
    const userId=memberChoices[teamId];
    if(!userId) return toast.error("Escolha um utilizador para a equipa.");
    try {
      const {error}=await (supabase as any).from("whatsapp_team_members").upsert({team_id:teamId,user_id:userId,is_active:true},{onConflict:"team_id,user_id"});
      if(error) throw error;
      const team=teams.find(item=>item.id===teamId);
      const targetInboxes=team?.inbox_id?inboxes.filter(item=>item.id===team.inbox_id):inboxes;
      if(targetInboxes.length){
        const {error:permissionError}=await (supabase as any).from("whatsapp_inbox_permissions").upsert(
          targetInboxes.map(item=>({user_id:userId,inbox_id:item.id,can_read:true,can_send:true})),
          {onConflict:"user_id,inbox_id"}
        );
        if(permissionError) throw permissionError;
      }
      setMemberChoices(v=>({...v,[teamId]:""}));await load();toast.success("Utilizador adicionado à fila e recebeu acesso às caixas correspondentes.");
    } catch(error:any){toast.error("Não foi possível adicionar: "+error.message);}
  };
  const removeMember = async (teamId:string,userId:string) => {
    const {error}=await (supabase as any).from("whatsapp_team_members").delete().eq("team_id",teamId).eq("user_id",userId);
    if(error) toast.error("Não foi possível retirar o utilizador: "+error.message); else {await load();toast.success("Utilizador retirado da fila.");}
  };
  const removeTeam = async (id:string) => {
    if(!window.confirm("Eliminar este sector e a sua fila? As conversas permanecem guardadas, mas deixam de estar associadas a este sector.")) return;
    const {error}=await (supabase as any).from("whatsapp_teams").delete().eq("id",id);
    if(error) toast.error("Não foi possível eliminar o sector: "+error.message); else {await load();toast.success("Sector eliminado.");}
  };
  if(!isAdmin) return <div className="p-6 text-sm text-muted-foreground">Apenas administradores podem configurar equipas e filas do WhatsApp.</div>;
  const profileName=(id:string)=>{const p=profiles.find(x=>x.id===id);return p?.full_name||p?.display_name||p?.email||id.slice(0,8);};
  return <div className="mx-auto w-full max-w-6xl space-y-6 p-4 md:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-semibold flex items-center gap-2"><UsersRound className="h-6 w-6 text-primary"/>Equipas e filas WhatsApp</h1><p className="text-sm text-muted-foreground mt-1">Crie sectores, associe utilizadores e defina para onde o chatbot deve encaminhar cada pedido.</p></div><Button variant="outline" onClick={()=>void load()} disabled={loading}><RefreshCw className="mr-2 h-4 w-4"/>Actualizar</Button></div>
    <Card><CardHeader><CardTitle>Novo sector ou equipa</CardTitle><CardDescription>Exemplos: Tele-vendas, E-commerce, Financeiro e SAC. As palavras-chave determinam o encaminhamento automático do chatbot.</CardDescription></CardHeader>
      <CardContent className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2"><Label>Nome do sector</Label><Input value={name} onChange={e=>setName(e.target.value)} placeholder="Ex.: Tele-vendas"/></div>
        <div className="space-y-2"><Label>Caixa de entrada</Label><Select value={inboxId} onValueChange={setInboxId}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="global">Todas as caixas</SelectItem>{inboxes.map(i=><SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-2 md:col-span-2"><Label>Palavras-chave para encaminhamento</Label><Input value={keywords} onChange={e=>setKeywords(e.target.value)} placeholder="comprar, orçamento, preço, vendedor (separadas por vírgula)"/><p className="text-xs text-muted-foreground">Quando a mensagem do cliente contiver uma destas expressões e o chatbot pedir atendimento humano, a conversa entra nesta fila.</p></div>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={isDefault} onCheckedChange={v=>setIsDefault(v===true)}/>Usar como fila padrão para pedidos sem sector identificado</label>
        <div className="md:col-span-2"><Button onClick={()=>void createTeam()} disabled={saving}><Plus className="mr-2 h-4 w-4"/>Criar sector e fila</Button></div>
      </CardContent>
    </Card>
    <div className="grid gap-4 lg:grid-cols-2">
      {teams.map(team=><Card key={team.id}><CardHeader className="pb-3"><div className="flex items-start justify-between gap-3"><div><CardTitle className="flex items-center gap-2"><UsersRound className="h-4 w-4"/>{team.name}</CardTitle><CardDescription className="mt-1 flex items-center gap-1"><Inbox className="h-3 w-3"/>{team.inbox_id?inboxes.find(i=>i.id===team.inbox_id)?.name||"Caixa": "Todas as caixas"}{team.is_default?" · Fila padrão":""}</CardDescription></div><Button size="icon" variant="ghost" onClick={()=>void removeTeam(team.id)} aria-label="Eliminar sector"><Trash2 className="h-4 w-4 text-destructive"/></Button></div></CardHeader>
        <CardContent className="space-y-3"><div className="flex items-center gap-2 text-xs"><Label className="text-xs">Prazo p/ atender (min) antes de passar ao próximo e ao bolsão</Label><Input key={team.id+":"+(team.sla_minutes??10)} type="number" min={1} max={1440} defaultValue={team.sla_minutes??10} className="h-7 w-20 text-xs" onBlur={async e=>{const n=Math.round(Number(e.target.value)); if(!Number.isFinite(n)||n<1||n>1440||n===(team.sla_minutes??10)) return; const {error}=await (supabase as any).from("whatsapp_teams").update({sla_minutes:n}).eq("id",team.id); if(error){toast.error(error.message+" — rode docs/ESCALONAMENTO_WHATSAPP.sql no banco.");return;} toast.success("Prazo do setor "+team.name+": "+n+" min"); void load();}}/></div><div className="flex items-center gap-2 text-xs"><Label className="text-xs">Distribuição</Label><Select value={team.distribution_mode||"queue"} onValueChange={async v=>{const {error}=await (supabase as any).from("whatsapp_teams").update({distribution_mode:v}).eq("id",team.id); if(error){toast.error(error.message+" — rode docs/DISTRIBUICAO_WHATSAPP.sql no banco.");return;} toast.success(v==="round_robin"?"Rodízio automático ativado":"Fila livre ativada"); void load();}}><SelectTrigger className="h-7 w-56 text-xs"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="queue">Fila (quem quiser assume)</SelectItem><SelectItem value="round_robin">Rodízio (menos conversas abertas)</SelectItem></SelectContent></Select></div>
          <div className="flex items-start gap-2 text-xs text-muted-foreground"><Route className="h-3.5 w-3.5 mt-0.5 shrink-0"/>{team.routing_keywords.length?team.routing_keywords.join(", "):"Sem palavras-chave. Só recebe pedidos genéricos se for a fila padrão."}</div>
          <div className="space-y-2"><Label>Utilizadores na fila ({members.filter(m=>m.team_id===team.id).length})</Label>{members.filter(m=>m.team_id===team.id).map(m=><div key={m.user_id} className="flex items-center justify-between rounded-md border px-3 py-2 text-sm"><span>{profileName(m.user_id)}</span><Button size="sm" variant="ghost" onClick={()=>void removeMember(team.id,m.user_id)}><Trash2 className="h-3.5 w-3.5"/></Button></div>)}
            <div className="flex gap-2"><Select value={memberChoices[team.id]||""} onValueChange={v=>setMemberChoices(x=>({...x,[team.id]:v}))}><SelectTrigger><SelectValue placeholder="Seleccionar utilizador"/></SelectTrigger><SelectContent>{profiles.filter(p=>!members.some(m=>m.team_id===team.id&&m.user_id===p.id)).map(p=><SelectItem key={p.id} value={p.id}>{p.full_name||p.display_name||p.email||p.id}</SelectItem>)}</SelectContent></Select><Button onClick={()=>void addMember(team.id)} disabled={!memberChoices[team.id]}><Plus className="h-4 w-4"/></Button></div>
          </div>
        </CardContent>
      </Card>)}
    </div>
    {!loading&&teams.length===0&&<Card><CardContent className="p-8 text-center text-sm text-muted-foreground">Ainda não existem sectores. Crie o primeiro acima.</CardContent></Card>}
  </div>;
}
