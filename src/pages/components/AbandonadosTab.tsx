import { Navigate } from "react-router-dom";

/**
 * @deprecated Código legado.
 * Esta aba foi substituída pela interface unificada de carrinhos abandonados.
 * Realiza um redirecionamento seguro para a rota principal correta.
 */
export function AbandonadosTab() {
  return <Navigate to="/vendas?tab=carrinhos" replace />;
}
