/** Extrai a mensagem real de um erro de Edge Function (o SDK só diz "non-2xx status code"). */
export async function edgeErrorMessage(error: any): Promise<string> {
  const fallback = String(error?.message || "Falha ao chamar a função do servidor.");
  try {
    const res = error?.context;
    if (res && typeof res.json === "function") {
      const body = await res.clone().json();
      const detail = body?.error || body?.message || body?.results?.find?.((r: any) => r?.erro)?.erro;
      if (detail) return String(detail);
    }
    if (res?.status === 401 || res?.status === 403) return "Acesso negado pelo servidor (401/403). Entre novamente ou publique a função com verify_jwt desativado.";
    if (res?.status && res.status >= 500) return `O servidor interrompeu a função (${res.status}), normalmente por tempo ou memória excedidos. Tente um período menor e veja os logs da função no servidor.`;
    if (res?.status === 404) return "Função não publicada no servidor (404). Publique a função e tente de novo.";
  } catch { /* corpo ilegível */ }
  return fallback;
}
