import { supabase } from "@/integrations/supabase/client";
import type { Agent, CopyVariation } from "@/types/voxcopy";

export async function generateCopyVariations(
  agents: Agent[],
  briefing: string,
  model?: string,
  language?: string
): Promise<CopyVariation[]> {
  const activeAgents = agents.filter((a) => a.isActive);
  if (activeAgents.length === 0) throw new Error("Ative pelo menos um agente.");

  const langMap: Record<string, string> = {
    "pt-PT": "Escreve em Português de Portugal.",
    "pt-BR": "Escreva em Português do Brasil.",
    "en": "Write in English.",
    "es": "Escribe en Español.",
    "fr": "Écris en Français.",
    "de": "Schreibe auf Deutsch.",
  };

  const agentsDesc = activeAgents
    .map((a) => `- ${a.name}: ${a.personality} | Estilo: ${a.style} | Tom: ${a.tone}`)
    .join("\n");

  const { data, error } = await supabase.functions.invoke("generate-content", {
    body: {
      topic: briefing,
      platform: "Multi-plataforma",
      format: "Copy publicitário",
      tone: "Vários (definidos pelos agentes)",
      language_instruction: langMap[language || "pt-PT"] || langMap["pt-PT"],
      audience: "Definido no briefing",
      objective: "Conversão e engajamento",
      model: model || undefined,
      mode: "expand",
    },
  });

  if (error) throw error;
  if (data?.error) throw new Error(data.error);

  // Map to variations per agent
  return activeAgents.map((agent, i) => ({
    id: `var-${agent.id}-${Date.now()}`,
    agentId: agent.id,
    agentName: agent.name,
    headline: data?.hook || `Headline do ${agent.name}`,
    body: data?.copy || `Copy gerada pelo agente ${agent.name} sobre: ${briefing}`,
    cta: data?.cta || "Saiba mais →",
  }));
}

export async function mixCopyVariations(
  variations: CopyVariation[],
  model?: string,
  language?: string
): Promise<{ headline: string; body: string; cta: string; sourceAgents: string[] }> {
  const combinedText = variations
    .map((v) => `[${v.agentName}]\nTítulo: ${v.headline}\nTexto: ${v.body}\nCTA: ${v.cta}`)
    .join("\n\n---\n\n");

  const { data, error } = await supabase.functions.invoke("generate-content", {
    body: {
      topic: `Combine as melhores partes destas variações de copy num texto único e coeso:\n\n${combinedText}`,
      platform: "Multi-plataforma",
      format: "Copy publicitário",
      tone: "Misto (melhor de cada agente)",
      language_instruction: language === "pt-BR" ? "Escreva em Português do Brasil." : "Escreve em Português de Portugal.",
      audience: "Definido no briefing original",
      objective: "Copy final otimizada para conversão",
      model: model || undefined,
      mode: "expand",
    },
  });

  if (error) throw error;
  if (data?.error) throw new Error(data.error);

  return {
    headline: data?.hook || "Headline combinada",
    body: data?.copy || "Copy combinada",
    cta: data?.cta || "Agir agora →",
    sourceAgents: variations.map((v) => v.agentName),
  };
}

export async function refineCopy(
  text: string,
  instruction: string,
  language?: string
): Promise<string> {
  const { data, error } = await supabase.functions.invoke("generate-content", {
    body: {
      topic: `Refina este texto seguindo a instrução.\n\nTexto original:\n${text}\n\nInstrução: ${instruction}`,
      platform: "Multi-plataforma",
      format: "Copy publicitário",
      tone: "Mantém o tom original",
      language_instruction: language === "pt-BR" ? "Escreva em Português do Brasil." : "Escreve em Português de Portugal.",
      audience: "Público geral",
      objective: "Refinamento de copy",
      model: undefined,
      mode: "expand",
    },
  });

  if (error) throw error;
  if (data?.error) throw new Error(data.error);

  return data?.copy || text;
}
