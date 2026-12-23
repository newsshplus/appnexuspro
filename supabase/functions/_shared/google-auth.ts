// Acesso às APIs do Google pela conta de serviço. A mesma conta atende o GA4 e a planilha Compras China.
export type ServiceAccount = { client_email?: string; private_key?: string; token_uri?: string };

const tokens = new Map<string, { value: string; expiresAt: number }>();
export const forgetGoogleTokens = () => tokens.clear();

const encodeBase64Url = (value: string | Uint8Array) => {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
};

const decodePem = (pem: string) => {
  const base64 = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const binary = atob(base64);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
};

export async function googleToken(account: ServiceAccount, scope: string, denied: string): Promise<string> {
  const id = `${account.client_email}|${scope}`, saved = tokens.get(id);
  if (saved && saved.expiresAt > Date.now() + 60_000) return saved.value;
  if (!account.client_email || !account.private_key) {
    throw new Error("A conta de serviço Google está incompleta.");
  }

  // Endereço fixo: o arquivo enviado não escolhe para onde a assinatura vai.
  const tokenUri = "https://oauth2.googleapis.com/token";

  const now = Math.floor(Date.now() / 1000);
  const header = encodeBase64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = encodeBase64Url(JSON.stringify({
    iss: account.client_email,
    scope,
    aud: tokenUri,
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = header + "." + claims;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    decodePem(account.private_key.replace(/\\n/g, "\n")),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned),
  ));
  const assertion = unsigned + "." + encodeBase64Url(signature);
  const tokenResponse = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const tokenData = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok || typeof tokenData.access_token !== "string") {
    console.error("[google] Falha na troca OAuth:", tokenResponse.status, tokenData.error || "sem detalhe");
    throw new Error(denied);
  }
  tokens.set(id, { value: tokenData.access_token, expiresAt: Date.now() + Math.max(60, Number(tokenData.expires_in || 3600)) * 1000 });
  return tokenData.access_token;
}
