import { supabase } from "@/integrations/supabase/client";

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  let binary = "";
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function processSpreadsheet(file: File, type: 'purchase' | 'sale') {
  const buffer = await file.arrayBuffer();
  const base64 = arrayBufferToBase64(buffer);

  // Retry logic: the edge function may timeout on large files
  const MAX_RETRIES = 2;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const { data: response, error } = await supabase.functions.invoke('process-spreadsheets', {
        body: { fileBase64: base64, filename: file.name, type },
      });

      if (error) {
        const msg = error.message || '';
        // On timeout, wait and retry — the backend may have partially processed
        if (/timeout|504|abort/i.test(msg) && attempt < MAX_RETRIES) {
          await new Promise(r => setTimeout(r, 3000 * (attempt + 1)));
          lastError = error instanceof Error ? error : new Error(msg);
          continue;
        }
        throw error;
      }
      if (response?.error) throw new Error(response.error);
      return response;
    } catch (err) {
      if (attempt < MAX_RETRIES) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/timeout|504|abort/i.test(msg)) {
          await new Promise(r => setTimeout(r, 3000 * (attempt + 1)));
          lastError = err instanceof Error ? err : new Error(msg);
          continue;
        }
      }
      throw err;
    }
  }

  throw lastError || new Error('Falha ao processar planilha após múltiplas tentativas');
}
