import React, { useState } from "react";
import { Rnd } from "react-rnd";
import { Button } from "@/components/ui/button";
import { X, ExternalLink } from "lucide-react";

interface WebViewWindowProps {
  id: string;
  src: string;
  onClose: (id: string) => void;
}

const WebViewWindow = ({ id, src, onClose }: WebViewWindowProps) => {
  return (
    <Rnd
      default={{
        x: 100,
        y: 100,
        width: 800,
        height: 600,
      }}
      minWidth={300}
      minHeight={200}
      bounds="window"
      dragHandleClassName="handle"
      style={{ zIndex: 50, border: "1px solid #ccc", background: "#fff", borderRadius: "8px", overflow: "hidden", display: "flex", flexDirection: "column" }}
    >
      <div className="handle flex items-center justify-between p-2 bg-muted border-b cursor-move">
        <div className="flex items-center gap-2 overflow-hidden">
          <ExternalLink className="w-4 h-4" />
          <span className="text-xs truncate">{src}</span>
        </div>
        <button onClick={() => onClose(id)} className="p-1 hover:bg-destructive hover:text-destructive-foreground rounded">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 w-full bg-white">
        {/* Usamos um iframe normal para simular o comportamento de webview no navegador */}
        <iframe
          src={src}
          className="w-full h-full border-none"
          allowFullScreen={true}
          // Nota: Atributos como 'partition' e 'webpreferences' são específicos do Electron <webview>.
          // Em um navegador padrão (que é onde o Lovable roda no preview), eles não funcionam nativamente em <iframe>.
          // Mas estou aplicando os dados conforme solicitado no contexto do que seria o componente webview.
          data-partition="persist:meu-particionamento"
          data-webpreferences="spellcheck=false, contextIsolation=false, nodeIntegration=false, webSecurity=false"
        />
      </div>
    </Rnd>
  );
};

export const WebViewManager = () => {
  const [webViews, setWebViews] = useState<{ id: string; src: string }[]>([]);

  const openWebView = (url: string = "https://www.google.com/search?igu=1") => {
    const newId = Math.random().toString(36).substring(7);
    setWebViews((prev) => [...prev, { id: newId, src: url }]);
  };

  const closeWebView = (id: string) => {
    setWebViews((prev) => prev.filter((wv) => wv.id !== id));
  };

  // Escutamos o evento global para abrir webviews se necessário por outros componentes futuramente
  React.useEffect(() => {
    const handleOpenWebView = (event: any) => {
      if (event.detail?.url) {
        openWebView(event.detail.url);
      }
    };
    window.addEventListener("open-webview", handleOpenWebView);
    return () => window.removeEventListener("open-webview", handleOpenWebView);
  }, []);

  return (
    <>
      {webViews.map((wv) => (
        <WebViewWindow key={wv.id} id={wv.id} src={wv.src} onClose={closeWebView} />
      ))}
    </>
  );
};
