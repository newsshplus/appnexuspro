import { Component, ErrorInfo, ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { isChunkLoadError } from "@/lib/lazy-with-retry";

type Props = {
  children: ReactNode;
};

type State = {
  chunkError: boolean;
};

export class ChunkErrorBoundary extends Component<Props, State> {
  state: State = { chunkError: false };

  static getDerivedStateFromError(error: unknown): State | null {
    if (isChunkLoadError(error)) {
      return { chunkError: true };
    }

    return null;
  }

  componentDidCatch(error: unknown, errorInfo: ErrorInfo) {
    if (!isChunkLoadError(error)) {
      console.error(error, errorInfo);
    }
  }

  render() {
    if (this.state.chunkError) {
      return (
        <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-3 px-4 text-center">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">
            Atualizando a versão do sistema...
          </p>
        </div>
      );
    }

    return this.props.children;
  }
}