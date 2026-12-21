import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { actorFromRequest, adminClient, audit, json, safeEqual } from "../_shared/telephony-private.ts";
import { withAuth } from "../_shared/guard.ts";
import { pickOrigin } from "../_shared/cors.ts";

const sb = adminClient();
const encoder = new TextEncoder();
const bridgeUrl = () => (Deno.env.get("SIP_BRIDGE_URL") || "").replace(/\/$/, "");
// Chamadas servidor→ponte podem usar um endereço interno (SIP_BRIDGE_INTERNAL_URL); o navegador usa sempre SIP_BRIDGE_URL (público).
const bridgeServerUrl = () => (Deno.env.get("SIP_BRIDGE_INTERNAL_URL") || "").replace(/\/$/, "") || bridgeUrl();
const bridgeKey = () => Deno.env.get("SIP_BRIDGE_API_KEY") || "";
const webhookSecret = () => Deno.env.get("SIP_BRIDGE_WEBHOOK_SECRET") || bridgeKey();
const encryptionKey = async () => {
  const raw = Deno.env.get("TELEPHONY_ENCRYPTION_KEY") || "";
  if (!raw) throw new Error("TELEPHONY_ENCRYPTION_KEY não configurada.");
  const bytes = Uint8Array.from(atob(raw), c => c.charCodeAt(0));
  if (bytes.length !== 32) throw new Error("A chave de cifragem deve ter 32 bytes em Base64.");
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
};
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function seal(value: unknown) {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, await encryptionKey(), encoder.encode(JSON.stringify(value)));
  return { ciphertext: b64(new Uint8Array(cipher)), nonce: b64(nonce), key_version: "v1" };
}
async function unseal(row: { ciphertext: string; nonce: string }) {
  const decode = (v: string) => Uint8Array.from(atob(v.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4-v.length%4)%4)), c => c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(row.nonce) }, await encryptionKey(), decode(row.ciphertext));
  return JSON.parse(new TextDecoder().decode(plain));
}
async function browserToken(callId: string, mode = "falar") {
  const secret = Deno.env.get("SIP_BRIDGE_API_KEY") || "";
  if (!secret) throw new Error("SIP_BRIDGE_API_KEY não configurada.");
  const body = b64(encoder.encode(JSON.stringify({ cid: callId, modo: mode, exp: Math.floor(Date.now()/1000)+300 })));
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(body)));
  return body + "." + [...sig].map(x => x.toString(16).padStart(2,"0")).join("");
}
async function bridge(path: string, init: RequestInit = {}) {
  if (!bridgeUrl() || !bridgeKey()) throw new Error("Ponte SIP ainda não configurada no servidor.");
  const response = await fetch(bridgeServerUrl() + path, { ...init, headers: { "Content-Type": "application/json", "X-API-Key": bridgeKey(), ...(init.headers || {}) }, signal: AbortSignal.timeout(12000) });
  const body = await response.text();
  if (!response.ok) throw new Error("Ponte SIP respondeu " + response.status + ": " + body.slice(0,240));
  return body ? JSON.parse(body) : {};
}
async function accountFor(id: string, userId: string, admin: boolean) {
  const { data, error } = await sb.from("nexuspro_telephony_sip_accounts").select("id,provider_key,assigned_user_id,account_label,extension,status,is_enabled,can_receive_calls,can_transfer").eq("id",id).maybeSingle();
  if (error || !data || (!admin && data.assigned_user_id !== userId)) throw new Error("Linha SIP não encontrada ou sem autorização.");
  return data;
}
Deno.serve(withAuth("public", async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: { "Access-Control-Allow-Origin": pickOrigin(req), "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" } });
  try {
    const body = await req.json().catch(() => ({}));
    if (body.action === "bridge_webhook" || req.headers.has("X-Sip-Chave")) {
      const provided = req.headers.get("X-Sip-Chave") || "";
      if (!webhookSecret() || !safeEqual(provided, webhookSecret())) return json({ error: "unauthorized" }, 401);
      const bridgeAccountId = String(body.conta || "");
      const { data: account } = await sb.from("nexuspro_telephony_sip_accounts").select("id,assigned_user_id,is_enabled,can_receive_calls").eq("id",bridgeAccountId).maybeSingle();
      if (!account?.is_enabled || !account.can_receive_calls) return json({ ok: true, ignored: true });
      const { data: call, error } = await sb.from("nexuspro_telephony_call_sessions").insert({ account_id: account.id, assigned_user_id: account.assigned_user_id, provider_call_id: String(body.callId || ""), direction: "inbound", remote_party: String(body.numero || body.de || ""), status: "ringing" }).select("id").single();
      if (error) throw error;
      await audit(sb, null, "incoming_call", { account_id: account.id, call_id: call.id });
      return json({ ok: true });
    }
    const actor = await actorFromRequest(req, sb);
    if (!actor) return json({ error: "Sessão inválida." }, 401);
    const admin = await (async () => { const { data } = await sb.from("user_roles").select("user_id").eq("user_id",actor.id).eq("role","admin").maybeSingle(); return !!data; })();
    if (body.action === "list") {
      let q = sb.from("nexuspro_telephony_sip_accounts").select("id,provider_key,assigned_user_id,account_label,extension,status,is_enabled,can_receive_calls,can_transfer").order("created_at");
      if (!admin) q = q.eq("assigned_user_id",actor.id);
      const { data, error } = await q; if (error) throw error; return json({ accounts: data || [] });
    }
    if (body.action === "save_account") {
      if (!admin) return json({ error: "Apenas administradores podem configurar linhas." }, 403);
      const assigned = String(body.assigned_user_id || "");
      const { data: seller } = await sb.from("user_roles").select("user_id").eq("user_id",assigned).eq("role","seller").maybeSingle();
      const { data: assignment } = await sb.from("seller_assignments").select("user_id").eq("user_id",assigned).limit(1).maybeSingle();
      if (!seller || !assignment) throw new Error("O utilizador seleccionado não é um vendedor activo.");
      const sip = body.sip || {};
      const webhookUrl = Deno.env.get("SIP_BRIDGE_WEBHOOK_URL") || "";
      if (!bridgeUrl() || !bridgeKey() || !webhookUrl.startsWith("https://")) throw new Error("Configure SIP_BRIDGE_URL, SIP_BRIDGE_API_KEY e SIP_BRIDGE_WEBHOOK_URL no servidor antes de cadastrar linhas.");
      for (const field of ["servidor","usuario","senha"]) if (!String(sip[field] || "").trim()) throw new Error("Preencha servidor, utilizador SIP e palavra-passe.");
      const row = { provider_key:"linha_virtual", assigned_user_id:assigned, account_label:String(body.account_label || "Linha Virtual").slice(0,80), extension:String(body.extension || sip.usuario).slice(0,40), status:"draft", is_enabled:false, can_receive_calls:!!body.can_receive_calls, can_transfer:!!body.can_transfer, created_by:actor.id };
      const { data: account, error } = await sb.from("nexuspro_telephony_sip_accounts").insert(row).select("id").single(); if (error) throw error;
      const secret = await seal({ servidor:String(sip.servidor), porta:Number(sip.porta || 5060), usuario:String(sip.usuario), senha:String(sip.senha), dominio:String(sip.dominio || sip.servidor) });
      const { error: secretError } = await sb.from("nexuspro_telephony_sip_credentials").insert({ account_id:account.id, ...secret, updated_by:actor.id }); if (secretError) throw secretError;
      try {
        await bridge("/contas", { method:"POST", body:JSON.stringify({ id:account.id, sip:{ servidor:String(sip.servidor), porta:Number(sip.porta || 5060), usuario:String(sip.usuario), senha:String(sip.senha), dominio:String(sip.dominio || sip.servidor) }, webhook: webhookUrl }) });
      } catch (e) {
        await sb.from("nexuspro_telephony_sip_accounts").update({ status:"error" }).eq("id",account.id);
        throw e;
      }
      await sb.from("nexuspro_telephony_sip_accounts").update({ status:"ready", is_enabled:true }).eq("id",account.id);
      await audit(sb,actor.id,"sip_account_created",{ account_id:account.id, assigned_user_id:assigned });
      return json({ ok:true, account_id:account.id });
    }
    if (body.action === "reassign_account") {
      if (!admin) return json({ error:"Apenas administradores podem trocar o utilizador da linha." },403);
      const account = await accountFor(String(body.account_id),actor.id,true);
      const target = String(body.assigned_user_id || "");
      if (!target) throw new Error("Escolha o novo utilizador.");
      if (target === account.assigned_user_id) return json({ ok:true, unchanged:true });
      const { data: seller } = await sb.from("user_roles").select("user_id").eq("user_id",target).eq("role","seller").maybeSingle();
      const { data: assignment } = await sb.from("seller_assignments").select("user_id").eq("user_id",target).limit(1).maybeSingle();
      if (!seller || !assignment) throw new Error("O utilizador seleccionado não é um vendedor activo.");
      const { data: live } = await sb.from("nexuspro_telephony_call_sessions").select("id").eq("account_id",account.id).in("status",["created","ringing","answered"]).limit(1);
      if (live?.length) throw new Error("A linha tem uma chamada em curso. Aguarde terminar para trocar o utilizador.");
      const { error } = await sb.from("nexuspro_telephony_sip_accounts").update({ assigned_user_id: target, updated_at: new Date().toISOString() }).eq("id",account.id);
      if (error) throw error;
      await audit(sb,actor.id,"sip_account_reassigned",{ account_id:account.id, from:account.assigned_user_id, to:target });
      return json({ ok:true });
    }
    if (body.action === "delete_account") {
      if (!admin) return json({ error:"Apenas administradores podem remover linhas." },403);
      const account = await accountFor(String(body.account_id),actor.id,true);
      await bridge("/contas/"+account.id,{method:"DELETE"});
      const { error } = await sb.from("nexuspro_telephony_sip_accounts").update({ status:"disabled", is_enabled:false }).eq("id",account.id); if(error) throw error;
      await sb.from("nexuspro_telephony_sip_credentials").delete().eq("account_id",account.id);
      await audit(sb,actor.id,"sip_account_disabled",{account_id:account.id});
      return json({ok:true});
    }
    if (body.action === "start_call") {
      const account = await accountFor(String(body.account_id),actor.id,admin);
      if (!account.is_enabled || account.status !== "ready") throw new Error("Esta linha não está activa.");
      const { data: secret, error } = await sb.from("nexuspro_telephony_sip_credentials").select("ciphertext,nonce").eq("account_id",account.id).single(); if(error || !secret) throw new Error("Credenciais SIP não encontradas.");
      const sip = await unseal(secret);
      const phone = String(body.phone || "").replace(/[^+\d]/g,"");
      if (phone.replace(/\D/g,"").length < 6) throw new Error("Introduza um número válido.");
      const created = await bridge("/api/sessions/nexuspro/calls",{method:"POST",body:JSON.stringify({sip,telefone:phone})});
      const callId = String(created?.call?.callId || ""); if(!callId) throw new Error("A ponte não devolveu o identificador da chamada.");
      const token = await browserToken(callId);
      const { data: call, error: callError } = await sb.from("nexuspro_telephony_call_sessions").insert({account_id:account.id,assigned_user_id:account.assigned_user_id,provider_call_id:callId,direction:"outbound",remote_party:phone,status:"created"}).select("id").single(); if(callError) throw callError;
      await audit(sb,actor.id,"outbound_call_started",{account_id:account.id,call_id:call.id});
      const wsBase = bridgeUrl().replace(/^http/,"ws");
      return json({call_id:call.id,provider_call_id:callId,websocket_url:wsBase+"/api/sessions/nexuspro/calls/"+callId+"/ws?token="+encodeURIComponent(token),hangup_url:wsBase+"/api/sessions/nexuspro/calls/"+callId});
    }
    if (body.action === "answer_inbound") {
      const account = await accountFor(String(body.account_id),actor.id,admin);
      if (!account.can_receive_calls) throw new Error("Esta linha não recebe chamadas.");
      const { data: call, error } = await sb.from("nexuspro_telephony_call_sessions").select("id,provider_call_id").eq("id",String(body.call_id)).eq("account_id",account.id).eq("direction","inbound").eq("status","ringing").single();
      if (error || !call?.provider_call_id) throw new Error("Chamada recebida não encontrada ou já atendida.");
      const token = await browserToken(String(call.provider_call_id));
      const wsBase = bridgeUrl().replace(/^http/,"ws");
      await sb.from("nexuspro_telephony_call_sessions").update({status:"answered",answered_at:new Date().toISOString()}).eq("id",call.id);
      await audit(sb,actor.id,"inbound_call_answered",{account_id:account.id,call_id:call.id});
      return json({call_id:call.id,provider_call_id:call.provider_call_id,websocket_url:wsBase+"/api/sessions/nexuspro/calls/"+call.provider_call_id+"/ws?token="+encodeURIComponent(token)});
    }
    if (body.action === "reject_inbound") {
      const account = await accountFor(String(body.account_id),actor.id,admin);
      const { data: call } = await sb.from("nexuspro_telephony_call_sessions").select("id,provider_call_id").eq("id",String(body.call_id)).eq("account_id",account.id).eq("direction","inbound").eq("status","ringing").maybeSingle();
      if (!call) return json({ok:true});
      try { await fetch(bridgeServerUrl()+"/api/sessions/nexuspro/calls/"+call.provider_call_id,{method:"DELETE",headers:{"X-API-Key":bridgeKey()}}); } catch (e) { console.error("[telephony-control] reject",e); }
      await sb.from("nexuspro_telephony_call_sessions").update({status:"cancelled",ended_at:new Date().toISOString()}).eq("id",call.id);
      await audit(sb,actor.id,"inbound_call_rejected",{account_id:account.id,call_id:call.id});
      return json({ok:true});
    }
    if (body.action === "transfer_targets") {
      // Colegas que podem receber a chamada (linhas ativas e prontas), sem expor credenciais.
      const { data: rows } = await sb.from("nexuspro_telephony_sip_accounts").select("id,account_label,extension,assigned_user_id").eq("is_enabled",true).eq("status","ready").eq("can_receive_calls",true).neq("id",String(body.account_id||""));
      const ids = [...new Set((rows||[]).map((r:any)=>r.assigned_user_id).filter(Boolean))];
      const { data: names } = ids.length ? await sb.from("seller_assignments").select("user_id,seller_name").in("user_id",ids) : { data: [] };
      const nameOf = new Map((names||[]).map((n:any)=>[n.user_id,n.seller_name]));
      return json({targets:(rows||[]).map((r:any)=>({id:r.id,label:nameOf.get(r.assigned_user_id)||r.account_label,extension:r.extension}))});
    }
    if (body.action === "transfer") {
      // Transferência cega (REFER) para o ramal de outro vendedor. Depende de o operador SIP aceitar REFER.
      const account = await accountFor(String(body.account_id),actor.id,admin);
      if (!account.can_transfer) throw new Error("Esta linha não tem permissão para transferir chamadas.");
      const { data: target } = await sb.from("nexuspro_telephony_sip_accounts").select("id,extension,is_enabled,status,can_receive_calls").eq("id",String(body.target_account_id)).single();
      if (!target || !target.is_enabled || target.status !== "ready" || !target.can_receive_calls) throw new Error("O destino não está disponível para receber chamadas.");
      if (!/^[0-9*#+]{2,20}$/.test(String(target.extension))) throw new Error("Ramal de destino inválido.");
      const { data: call } = await sb.from("nexuspro_telephony_call_sessions").select("id,provider_call_id,status").eq("id",String(body.call_id)).eq("account_id",account.id).single();
      if (!call?.provider_call_id || ["completed","missed","failed","cancelled"].includes(String(call.status))) throw new Error("A chamada precisa estar em curso para ser transferida.");
      const result = await bridge("/api/sessions/nexuspro/calls/"+call.provider_call_id+"/transferir",{method:"POST",body:JSON.stringify({destino:String(target.extension)})});
      if (!result?.ok) throw new Error("O operador não aceitou a transferência. Peça ao cliente para aguardar e ligue ao colega.");
      await sb.from("nexuspro_telephony_call_sessions").update({status:"completed",ended_at:new Date().toISOString()}).eq("id",call.id);
      await audit(sb,actor.id,"call_transferred",{account_id:account.id,call_id:call.id,target_account_id:target.id});
      return json({ok:true});
    }
    if (body.action === "hangup") {
      const account = await accountFor(String(body.account_id),actor.id,admin);
      const { data: secret } = await sb.from("nexuspro_telephony_sip_credentials").select("ciphertext,nonce").eq("account_id",account.id).single();
      const { data: call } = await sb.from("nexuspro_telephony_call_sessions").select("id,provider_call_id").eq("id",String(body.call_id)).eq("account_id",account.id).single();
      if (!secret || !call) throw new Error("Chamada não encontrada.");
      const token = await browserToken(String(call.provider_call_id));
      await fetch(bridgeServerUrl()+"/api/sessions/nexuspro/calls/"+call.provider_call_id,{method:"DELETE",headers:{"X-API-Key":bridgeKey()}});
      await sb.from("nexuspro_telephony_call_sessions").update({status:"completed",ended_at:new Date().toISOString()}).eq("id",call.id);
      return json({ok:true});
    }
    return json({error:"Acção desconhecida."},400);
  } catch (error) {
    console.error("[telephony-control]",error);
    return json({error:error instanceof Error ? error.message : "Falha na telefonia."},400);
  }
}));
