import { useEffect, useState } from "react";
import { FileText } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

type Msg = { id: string; media_url: string | null; media_type?: string | null; media_name?: string | null; content?: string | null };
const cache = new Map<string, { url: string; at: number }>();
/** Endereço público do servidor (o link assinado volta só com o caminho). */
const origin = () => new URL(supabase.storage.from("x").getPublicUrl("x").data.publicUrl).origin;

const NOTE = /^\[(?:image|imagem|audio|áudio|video|vídeo|document|documento|sticker|mídia)[^\]]*\]$/i;
/** Texto embaixo da mídia: legenda, fala transcrita ou o que a IA leu na foto. */
export function mediaCaption(content?: string | null): string {
  const t = String(content || "").trim();
  if (!t || NOTE.test(t)) return "";
  return t.replace(/^\[áudio transcrito\]\s*/i, "🎤 ").replace(/\[foto lida: ([^\]|]*)(?:\|([^\]]*))?\]/i, (_m, a, b) => `🔎 IA viu na foto: ${String(b || a).trim()}`);
}

/** Foto, áudio, vídeo ou documento da conversa. Arquivos privados são abertos com link temporário. */
export function MessageMedia({ msg }: { msg: Msg }) {
  const stored = !!msg.media_url?.startsWith("storage://");
  const [url, setUrl] = useState<string | null>(stored ? null : msg.media_url);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!stored) { setUrl(msg.media_url); return; }
    const hit = cache.get(msg.id);
    if (hit && Date.now() - hit.at < 50 * 60_000) { setUrl(hit.url); return; }
    let alive = true;
    supabase.functions.invoke("whatsapp-media", { body: { message_id: msg.id } }).then(({ data, error }) => {
      if (!alive) return;
      if (error || !data?.path) { setFailed(true); return; }
      const full = origin() + data.path;
      cache.set(msg.id, { url: full, at: Date.now() });
      setUrl(full);
    });
    return () => { alive = false; };
  }, [msg.id, msg.media_url, stored]);

  const caption = mediaCaption(msg.content);
  const label = { image: "Foto", audio: "Áudio", video: "Vídeo" }[msg.media_type || ""] || msg.media_name || "Documento";
  return (
    <>
      {failed ? <p className="text-xs italic opacity-80">{label}: não foi possível abrir o arquivo.</p>
        : !url ? <p className="text-xs italic opacity-80">Abrindo {label.toLowerCase()}…</p>
        : msg.media_type === "image" ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={caption || "Foto da conversa"} onError={() => setFailed(true)} className="rounded-lg max-w-full sm:max-w-xs mb-1" /></a>
        : msg.media_type === "audio" ? <audio controls src={url} className="w-full max-w-[14rem] mb-1" />
        : msg.media_type === "video" ? <video controls src={url} className="rounded-lg max-w-full sm:max-w-xs mb-1" />
        : <a href={url} target="_blank" rel="noreferrer" className="flex items-center gap-2 underline mb-1"><FileText className="w-4 h-4" />{label}</a>}
      {caption && <p className="whitespace-pre-wrap">{caption}</p>}
    </>
  );
}
