import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

async function getSystemSetting(key: string): Promise<string | null> {
  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const { data } = await supabase.from("system_settings").select("value").eq("key", key).single();
    return data?.value || null;
  } catch { return null; }
}

async function generateWithNext(prompt: string, model: string): Promise<{ imageUrl: string; description: string }> {
  const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
  if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY not configured");

  const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: model || "google/gemini-2.5-flash-image",
      messages: [{ role: "user", content: prompt }],
      modalities: ["image", "text"],
    }),
  });

  if (response.status === 429) throw new Error("Rate limit exceeded. Please try again in a few seconds.");
  if (response.status === 402) throw new Error("AI credits exhausted.");
  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`AI API error [${response.status}]: ${errText}`);
  }

  const data = await response.json();
  const imageUrl = data.choices?.[0]?.message?.images?.[0]?.image_url?.url;
  const description = data.choices?.[0]?.message?.content || "";
  if (!imageUrl) throw new Error("No image was generated. Try a different prompt.");
  return { imageUrl, description };
}

function toBase64DataUrl(bytes: Uint8Array, contentType: string): string {
  let binary = "";
  const chunkSize = 8192;

  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }

  return `data:${contentType};base64,${btoa(binary)}`;
}

async function ensureEmbeddableImage(imageUrl: string): Promise<string> {
  if (imageUrl.startsWith("data:image/")) return imageUrl;

  const response = await fetch(imageUrl);
  if (!response.ok) {
    throw new Error("Generated image could not be loaded for preview");
  }

  const contentType = response.headers.get("content-type") || "image/png";
  const buffer = await response.arrayBuffer();
  return toBase64DataUrl(new Uint8Array(buffer), contentType);
}

async function generateWithPollinations(prompt: string, model: string): Promise<{ imageUrl: string; description: string }> {
  const m = model || "flux";
  const encoded = encodeURIComponent(prompt);
  const imageUrl = `https://image.pollinations.ai/prompt/${encoded}?model=${m}&width=1024&height=1024&nologo=true&enhance=true`;
  // Pre-fetch to ensure it works
  const check = await fetch(imageUrl, { method: "HEAD" });
  if (!check.ok) throw new Error("Pollinations failed to generate image");
    return { imageUrl: await ensureEmbeddableImage(imageUrl), description: "Generated via Pollinations.ai" };
}

async function generateWithStability(prompt: string, apiKey: string, model: string): Promise<{ imageUrl: string; description: string }> {
  const engineId = model || "stable-diffusion-xl-1024-v1-0";
  const response = await fetch(`https://api.stability.ai/v1/generation/${engineId}/text-to-image`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      text_prompts: [{ text: prompt, weight: 1 }],
      cfg_scale: 7,
      width: 1024,
      height: 1024,
      steps: 30,
      samples: 1,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Stability AI error [${response.status}]: ${errText}`);
  }

  const data = await response.json();
  const base64 = data.artifacts?.[0]?.base64;
  if (!base64) throw new Error("Stability AI returned no image");
    return { imageUrl: `data:image/png;base64,${base64}`, description: "Generated via Stability AI" };
}

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const { prompt, style, platform, language, provider, model } = body;

    if (!prompt || typeof prompt !== "string" || prompt.trim().length < 3) {
      return new Response(JSON.stringify({ error: "Prompt is required (min 3 chars)" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const styleHints: Record<string, string> = {
      promotional: "bold colors, eye-catching sale/promo aesthetic, modern marketing design",
      educational: "clean, professional infographic style, structured layout",
      engagement: "fun, vibrant, social media native aesthetic with emojis and bold text",
      branding: "elegant, minimal, premium brand identity feel",
    };

    const platformHints: Record<string, string> = {
      instagram: "square 1:1 format optimized for Instagram feed",
      facebook: "landscape format optimized for Facebook",
      tiktok: "vertical format optimized for TikTok",
      linkedin: "professional landscape format for LinkedIn",
    };

    const langMap: Record<string, string> = {
      "pt-BR": "Brazilian Portuguese",
      "pt-PT": "European Portuguese",
      "en": "English",
      "es": "Spanish",
      "fr": "French",
      "de": "German",
      "it": "Italian",
    };

    const fullPrompt = [
      `Create a stunning social media cover image for the following content:`,
      `"${prompt.trim()}"`,
      styleHints[style] ? `Style: ${styleHints[style]}` : "",
      platformHints[platform] ? `Format: ${platformHints[platform]}` : "",
      langMap[language] ? `Any text in the image should be in ${langMap[language]}` : "",
      "The image should be visually striking, modern, and professional.",
      "Include bold typography if text is needed. High contrast, clean composition.",
      "Do NOT include any watermarks or logos.",
    ].filter(Boolean).join("\n");

    const selectedProvider = provider || "pollinations";
    let result: { imageUrl: string; description: string };

    switch (selectedProvider) {
      case "pollinations":
        result = await generateWithPollinations(fullPrompt, model || "");
        break;
      case "stability": {
        const apiKey = await getSystemSetting("stability_api_key");
        if (!apiKey) throw new Error("Stability AI API key not configured. Add it in Admin > IA > APIs Externas.");
        result = await generateWithStability(fullPrompt, apiKey, model || "");
        break;
      }
      case "lovable":
      default:
        result = await generateWithNext(fullPrompt, model || "");
        break;
    }

    const embeddableImageUrl = await ensureEmbeddableImage(result.imageUrl);

    return new Response(JSON.stringify({ imageUrl: embeddableImageUrl, description: result.description, provider: selectedProvider }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Unknown error";
    console.error("Cover image generation error:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
