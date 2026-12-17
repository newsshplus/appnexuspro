/** Extrai a mensagem real de um erro de Edge Function (o SDK só diz "non-2xx status code"). */
function explainConnectionError(message: string): string {
  if (/name resolution|dns error|failed to lookup|ENOTFOUND|EAI_AGAIN/i.test(message)) {
    return "O servidor do sistema não conseguiu localizar o endereço da loja (falha de DNS). Confira a URL cadastrada e peça ao responsável pelo servidor para verificar a resolução DNS e o acesso à internet. Limpar o cache do navegador não resolve essa falha.";
  }
  return message;
}

export async function edgeErrorMessage(error: any): Promise<string> {
  const fallback = String(error?.message || "Falha ao chamar a função do servidor.");
  try {
    const res = error?.context;
    if (res && typeof res.text === "function") {
      const text = await res.clone().text();
      let body: any;
      try { body = JSON.parse(text); } catch { /* resposta pode não ser JSON */ }
      const detail = body?.details || body?.error || body?.message || body?.results?.find?.((r: any) => r?.erro)?.erro;
      if (detail) return explainConnectionError(typeof detail === "string" ? detail : JSON.stringify(detail));
      if (text && !/^\s*</.test(text)) return explainConnectionError(text.slice(0, 1000));
    }
  } catch { /* corpo ilegível */ }
  const status = error?.context?.status;
  if (status === 401 || status === 403) return `Acesso negado pelo servidor (HTTP ${status}). Entre novamente; se persistir, confira as permissões da integração.`;
  if (status >= 500) return `O servidor não concluiu a função (HTTP ${status}). A causa não foi informada; confira os logs da função no servidor. A sincronização não foi confirmada.`;
  if (status === 404) return "Função não publicada no servidor (HTTP 404). Publique a função e tente de novo.";
  return explainConnectionError(fallback);
}
