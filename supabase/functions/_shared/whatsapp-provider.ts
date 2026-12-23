// Provider adapters used by all NexusPro WhatsApp outbound messages.
// Provider secrets are read server-side from whatsapp_inbox_secrets only.
export interface WhatsAppProviderSecrets { evolutionApiKey?:string; metaAccessToken?:string; metaPhoneNumberId?:string; metaApiVersion?:string }
export interface WhatsAppInteractiveButton { id:string; text:string; type?:"quick_reply"|"cta_url"|"cta_call"|"cta_copy"; value?:string }
export interface WhatsAppInteractiveListRow { id:string; title:string; description?:string }
export interface WhatsAppCarouselCard { imageUrl:string; title:string; body?:string; buttons:WhatsAppInteractiveButton[] }
export interface WhatsAppInteractive { kind:"buttons"|"list"|"carousel"|"interactive"|"product"; imageUrl?:string; url?:string; title?:string; body:string; footer?:string; buttonText?:string; buttons?:WhatsAppInteractiveButton[]; rows?:WhatsAppInteractiveListRow[]; cards?:WhatsAppCarouselCard[] }
export interface WhatsAppSendInput { provider:string; inbox:{id?:string;evolution_api_url?:string|null;instance_name?:string|null}; secrets:WhatsAppProviderSecrets; phone:string; content:string; mediaUrl?:string|null; mediaType?:string|null; mediaName?:string|null; interactive?:WhatsAppInteractive|null }
import { isMystery } from "./mystery.ts";
const timeout=()=>typeof AbortSignal.timeout==="function"?AbortSignal.timeout(25000):undefined;
const error=(message:string,status:number)=>new Response(JSON.stringify({error:message}),{status,headers:{"Content-Type":"application/json"}});
const mediaValue=(url:string)=>url.startsWith("data:")?url.split(",")[1]:url;
const post=(url:string,headers:Record<string,string>,payload:unknown)=>fetch(url,{method:"POST",headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(payload),signal:timeout()});
export async function sendWhatsAppMessage(input:WhatsAppSendInput):Promise<Response>{
 const {provider,inbox,secrets,phone,content,mediaUrl,mediaType,mediaName,interactive}=input;
 // Cliente oculto: confirma o envio sem falar com nenhum provedor.
 if(isMystery(phone))return new Response(JSON.stringify({key:{id:crypto.randomUUID().replace(/-/g,"").toUpperCase()}}),{status:200,headers:{"Content-Type":"application/json"}});
 const supportedProviders=["meta_cloud_api","astracall_api","chcall_api","go_evolution_api","evolution_api"];
 if(!supportedProviders.includes(provider))return error("Fornecedor WhatsApp não suportado.",422);
 if(interactive?.kind==="product"&&provider!=="meta_cloud_api"){
  // Sem card nativo com foto e botão: manda a foto do produto com nome, preço e link na legenda.
  const caption=[interactive.body,interactive.url].filter(Boolean).join("\n\n");
  return sendWhatsAppMessage({...input,interactive:null,content:caption,mediaUrl:interactive.imageUrl||null,mediaType:interactive.imageUrl?"image":null,mediaName:interactive.imageUrl?"produto.jpg":null});
 }
 if(provider==="meta_cloud_api"){
  const {metaAccessToken:token,metaPhoneNumberId:id,metaApiVersion:version}=secrets;
  if(!token||!id||!version||!/^v[0-9]+\.[0-9]+$/.test(version))return error("Credenciais da Meta Cloud API incompletas ou versão inválida.",409);
  const endpoint=`https://graph.facebook.com/${version}/${encodeURIComponent(id)}/messages`; let payload:any={messaging_product:"whatsapp",recipient_type:"individual",to:phone};
  if(interactive?.kind==="buttons")payload={...payload,type:"interactive",interactive:{type:"button",body:{text:interactive.body},action:{buttons:(interactive.buttons||[]).filter(b=>!b.type||b.type==="quick_reply").slice(0,3).map(b=>({type:"reply",reply:{id:b.id,title:b.text}}))}}};
  else if(interactive?.kind==="product"&&interactive.url)payload={...payload,type:"interactive",interactive:{type:"cta_url",...(interactive.imageUrl?{header:{type:"image",image:{link:interactive.imageUrl}}}:{}),body:{text:interactive.body.slice(0,1024)},...(interactive.footer?{footer:{text:interactive.footer.slice(0,60)}}:{}),action:{name:"cta_url",parameters:{display_text:(interactive.buttonText||"Ver produto").slice(0,20),url:interactive.url}}}};
  else if(interactive?.kind==="list")payload={...payload,type:"interactive",interactive:{type:"list",body:{text:interactive.body},action:{button:interactive.buttonText||"Ver opções",sections:[{title:interactive.title||"Opções",rows:(interactive.rows||[]).slice(0,10).map(r=>({id:r.id,title:r.title,description:r.description}))}]} }};
  else if(interactive)return error("Carrossel e botões de URL/chamada/cópia não estão disponíveis neste formato da API oficial Meta.",422);
  else if(mediaUrl){const type=["image","video","audio","document"].includes(mediaType||"")?String(mediaType):"document";const media=mediaUrl.startsWith("http")?{link:mediaUrl}:{id:mediaValue(mediaUrl)};payload={...payload,type,[type]:{...media,...(type==="document"?{filename:mediaName||"ficheiro"}:{}),...(content?{caption:content}:{})}};}
  else payload={...payload,type:"text",text:{preview_url:false,body:content}};
  return post(endpoint,{Authorization:`Bearer ${token}`},payload);
 }
 const base=String(inbox.evolution_api_url||"").replace(/\/+$/,"");const instance=String(inbox.instance_name||"").trim();const key=secrets.evolutionApiKey||"";
 if(!base||!instance||!key)return error("Configuração da API WhatsApp incompleta nesta caixa.",409);
 const headers={apikey:key,"X-API-Key":key,...(inbox.id?{"X-Client-Id":`bebrave-${inbox.id}`}:{})};const apiBase=base.endsWith("/api")?base:`${base}/api`;const session=`/sessions/${encodeURIComponent(instance)}/messages`;
 if(provider==="astracall_api"||provider==="chcall_api"){
  if(interactive){const cards=interactive.cards||[];
   if(interactive.kind==="carousel"&&cards.length)return post(apiBase+session+"/carousel",headers,{to:phone,body:interactive.body,cards:cards.map(c=>({imageUrl:c.imageUrl,title:c.title,body:c.body||"",buttons:(c.buttons||[]).map(b=>b.type==="cta_url"?{type:"cta_url",displayText:b.text,url:b.value}:{type:"quick_reply",displayText:b.text,id:b.id})}))});
   if(interactive.kind==="list")return post(apiBase+session+"/list",headers,{to:phone,body:interactive.body,buttonText:interactive.buttonText||"Opções",sections:[{title:interactive.title||"Opções",rows:(interactive.rows||[]).map(r=>({id:r.id,title:r.title,description:r.description||""}))}]});
   if(interactive.kind==="buttons"&&!(interactive.buttons||[]).some(b=>b.type&&b.type!=="quick_reply"))return post(apiBase+session+"/buttons",headers,{to:phone,text:interactive.body,buttons:(interactive.buttons||[]).map(b=>({id:b.id,text:b.text}))});
   return post(apiBase+session+"/interactive",headers,{to:phone,body:interactive.body,buttons:(interactive.buttons||[]).map(b=>b.type==="cta_url"?{type:"cta_url",displayText:b.text,url:b.value}:b.type==="cta_call"?{type:"cta_call",displayText:b.text,phoneNumber:b.value}:b.type==="cta_copy"?{type:"cta_copy",displayText:b.text,copyCode:b.value}:{type:"quick_reply",displayText:b.text,id:b.id})});
  }
  if(mediaUrl){const type=["image","video","audio","document","sticker"].includes(mediaType||"")?mediaType:"document";return post(apiBase+`/sessions/${encodeURIComponent(instance)}/messages/${type}`,headers,{to:phone,type,mimetype:mediaType||"application/octet-stream",base64:mediaValue(mediaUrl),media:mediaValue(mediaUrl),caption:content||"",fileName:mediaName||"ficheiro",ptt:type==="audio"});}
  return post(apiBase+session+"/text",headers,{to:phone,number:phone,text:content});
 }
 if(provider==="go_evolution_api"){const goHeaders={apikey:key,Authorization:`Bearer ${key}`,...(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(instance)?{instanceId:instance}:{})};if(interactive)return error("Mensagens interativas GoEvolution dependem da versão instalada e ainda não foram validadas.",422);if(mediaUrl){const type=["image","video","audio"].includes(mediaType||"")?mediaType:"document";return post(base+"/send/media",goHeaders,{number:phone,type,url:mediaValue(mediaUrl),fileName:mediaName||"ficheiro",caption:content||""});}return post(base+"/send/text",goHeaders,{number:phone,text:content});}
 if(interactive)return error("Mensagens interativas ainda não foram validadas para esta versão da Evolution API.",422);
 if(mediaUrl){const type=["image","video","audio"].includes(mediaType||"")?mediaType:"document";return type==="audio"?post(base+`/message/sendWhatsAppAudio/${encodeURIComponent(instance)}`,{apikey:key},{number:phone,audio:mediaValue(mediaUrl),ptt:true}):post(base+`/message/sendMedia/${encodeURIComponent(instance)}`,{apikey:key},{number:phone,mediatype:type,media:mediaValue(mediaUrl),fileName:mediaName||"ficheiro",caption:content||""});}
 return post(base+`/message/sendText/${encodeURIComponent(instance)}`,{apikey:key},{number:phone,text:content});
}
