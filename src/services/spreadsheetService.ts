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

  const { data: response, error } = await supabase.functions.invoke('process-spreadsheets', {
    body: { fileBase64: base64, filename: file.name, type },
  });

  if (error) throw error;
  if (response?.error) throw new Error(response.error);
  return response;
}
