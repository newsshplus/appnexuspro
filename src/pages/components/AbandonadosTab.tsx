import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

export function AbandonadosTab() {
  const navigate = useNavigate();

  useEffect(() => {
    navigate("/vendas?tab=carrinhos", { replace: true });
  }, [navigate]);

  return (
    <div className="flex items-center justify-center p-12 text-sm text-muted-foreground font-mono">
      Redirecionando para a nova interface unificada de carrinhos abandonados...
    </div>
  );
}
