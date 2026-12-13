// Provider adapters used by all NexusPro WhatsApp outbound messages.
// Credentials are read server-side from whatsapp_inbox_secrets only.
export interface WhatsAppProviderSecrets {
  evolutionApiKey?: string;
  metaAccessToken?: string;
  metaPhoneNumberId?: string;
  metaApiVersion?: string;
}

export interface WhatsAppSendInput {
  provider: string;
  inbox: {
    evolution_api_url?: string | null;
    instance_name?: string | null;
  };
  secrets: WhatsAppProviderSecrets;
  phone: string;
  content: string;
  mediaUrl?: string | null;
  mediaType?: string | null;
  mediaName?: string | null;
}

function requestTimeoutSignal(): AbortSignal | undefined {
  // Deno/Node provide AbortSignal.timeout; the jsdom test runtime may not.
  return typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(20000) : undefined;
}

function jsonResponseError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export async function sendWhatsAppMessage(input: WhatsAppSendInput): Promise<Response> {
  const { provider, inbox, secrets, phone, content, mediaUrl, mediaType, mediaName } = input;

  if (provider === "meta_cloud_api") {
    if (mediaUrl) {
      return jsonResponseError("O envio de mídia pela Meta Cloud API será disponibilizado na próxima etapa de integração de webhooks e mídia.", 422);
    }
    const token = secrets.metaAccessToken;
    const phoneNumberId = secrets.metaPhoneNumberId;
    const version = secrets.metaApiVersion;
    if (!token || !phoneNumberId || !version) {
      return jsonResponseError("Credenciais da Meta Cloud API incompletas nesta caixa.", 409);
    }
    if (!/^v[0-9]+\.[0-9]+$/.test(version)) {
      return jsonResponseError("Versão Graph API inválida na configuração desta caixa.", 409);
    }
    const endpoint = `https://graph.facebook.com/${version}/${encodeURIComponent(phoneNumberId)}/messages`;
    return fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: phone,
        type: "text",
        text: { preview_url: false, body: content },
      }),
      signal: requestTimeoutSignal(),
    });
  }

  if (provider !== "evolution_api") {
    return jsonResponseError(`Provider WhatsApp não suportado: ${provider || "não configurado"}`, 422);
  }

  const base = String(inbox.evolution_api_url || "").replace(/\/+$/, "");
  const instance = String(inbox.instance_name || "");
  if (!base || !instance || !secrets.evolutionApiKey) {
    return jsonResponseError("Configuração da Evolution API incompleta nesta caixa.", 409);
  }

  const headers = { "Content-Type": "application/json", apikey: secrets.evolutionApiKey };
  let endpoint = `${base}/message/sendText/${encodeURIComponent(instance)}`;
  let payload: Record<string, unknown> = { number: phone, text: content };

  if (mediaUrl) {
    const kind = mediaType === "audio" ? "audio" : "media";
    endpoint = `${base}/message/${kind === "audio" ? "sendWhatsAppAudio" : "sendMedia"}/${encodeURIComponent(instance)}`;
    const raw = String(mediaUrl);
    const b64 = raw.startsWith("data:") ? raw.split(",")[1] : raw;
    payload = kind === "audio"
      ? { number: phone, audio: b64 }
      : { number: phone, mediatype: mediaType || "document", media: b64, fileName: mediaName || "arquivo", caption: content || "" };
  }

  return fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: requestTimeoutSignal(),
  });
}
