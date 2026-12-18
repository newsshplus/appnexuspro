import { Component, ErrorInfo, ReactNode } from "react";
import { AlertTriangle, RefreshCw, House } from "lucide-react";
import { isChunkLoadError } from "@/lib/lazy-with-retry";

type Props = {
  children: ReactNode;
};

type State = {
  failed: boolean;
  chunkError: boolean;
  message?: string;
};

export class ChunkErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, chunkError: false };

  static getDerivedStateFromError(error: unknown): State {
    return { failed: true, chunkError: isChunkLoadError(error), message: error instanceof Error ? error.message : String(error) };
  }

  componentDidCatch(error: unknown, errorInfo: ErrorInfo) {
    console.error("[NexusPro] Falha ao renderizar/carregar módulo:", error, errorInfo);
  }

  render() {
    if (this.state.failed) {
      return (
        <main
          role="alert"
          className="min-h-screen bg-background flex flex-col items-center justify-center gap-4 px-5 py-10 text-center"
        >
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <div className="max-w-lg space-y-2">
            <h1 className="text-xl font-semibold text-foreground">
              Não foi possível abrir este módulo
            </h1>
            <p className="text-sm text-muted-foreground">
              {this.state.chunkError
                ? "O ficheiro desta área não carregou correctamente. Actualize o sistema para tentar carregar a versão mais recente."
                : "Ocorreu um erro inesperado nesta área. Pode tentar novamente ou voltar ao início sem ficar preso no carregamento."}
            </p>
            {this.state.message && (
              <p className="text-[11px] font-mono text-muted-foreground/80 break-words">Detalhe técnico: {this.state.message.slice(0, 300)}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
            >
              <RefreshCw className="h-4 w-4" />
              Recarregar módulo
            </button>
            <button
              type="button"
              onClick={() => window.location.assign("/")}
              className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
            >
              <House className="h-4 w-4" />
              Voltar ao início
            </button>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
