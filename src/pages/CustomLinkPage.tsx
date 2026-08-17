import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import AppSidebar from "@/components/AppSidebar";
import { Loader2, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";

const CustomLinkPage = () => {
  const { linkId } = useParams<{ linkId: string }>();
  const [url, setUrl] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [loading, setLoading] = useState(true);
  const [iframeLoaded, setIframeLoaded] = useState(false);

  const parsedUrl = useMemo(() => {
    if (!url) return null;
    try {
      return new URL(url);
    } catch {
      return null;
    }
  }, [url]);

  const isSameOrigin = useMemo(() => {
    if (!parsedUrl || typeof window === "undefined") return false;
    return parsedUrl.origin === window.location.origin;
  }, [parsedUrl]);

  useEffect(() => {
    const load = async () => {
      if (!linkId) return;
      const { data } = await (supabase as any)
        .from("custom_links")
        .select("url, label")
        .eq("id", linkId)
        .single();
      if (data) {
        setUrl(data.url);
        setLabel(data.label);
      }
      setLoading(false);
    };
    load();
  }, [linkId]);

  useEffect(() => {
    setIframeLoaded(false);
  }, [url]);

  // If URL is same origin, open in new tab to avoid nested app
  useEffect(() => {
    if (!loading && url && isSameOrigin) {
      window.open(url, "_blank");
    }
  }, [loading, url, isSameOrigin]);

  return (
    <div className="flex min-h-screen bg-background">
      <AppSidebar />
      <main className="flex-1 flex flex-col overflow-hidden">
        {loading ? (
          <div className="flex-1 flex items-center justify-center">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
          </div>
        ) : !url ? (
          <div className="flex-1 flex items-center justify-center text-muted-foreground">
            Link não encontrado
          </div>
        ) : isSameOrigin ? (
          <div className="flex-1 flex items-center justify-center text-muted-foreground gap-2">
            <span>Link aberto em nova aba.</span>
            <Button variant="outline" size="sm" asChild>
              <a href={url} target="_blank" rel="noreferrer">Abrir novamente</a>
            </Button>
          </div>
        ) : (
          <>
            <div className="absolute top-2 right-2 z-20">
              <Button type="button" variant="ghost" size="icon" className="h-7 w-7 rounded-full bg-background/60 backdrop-blur-sm border border-border/40 opacity-40 hover:opacity-100 transition-opacity" asChild title="Abrir em nova aba">
                <a href={url} target="_blank" rel="noreferrer">
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </Button>
            </div>
            <div className="flex-1 relative">
              {!iframeLoaded && (
                <div className="absolute inset-0 flex items-center justify-center bg-background/80 backdrop-blur-[1px] z-10">
                  <Loader2 className="w-8 h-8 animate-spin text-primary" />
                </div>
              )}
              <iframe
                src={url}
                title={label}
                className="w-full h-full border-0"
                sandbox="allow-forms allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads allow-storage-access-by-user-activation"
                allow="fullscreen; clipboard-read; clipboard-write"
                referrerPolicy="strict-origin-when-cross-origin"
                onLoad={() => setIframeLoaded(true)}
              />
            </div>
          </>
        )}
      </main>
    </div>
  );
};

export default CustomLinkPage;
