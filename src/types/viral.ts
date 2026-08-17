export type ViralStep = "onboarding" | "viral-finder" | "topics" | "ideas" | "duration" | "script" | "assets";

export interface ViralUserSettings {
  niche: string;
  avatar: string;
  objective: string;
  productType: string;
  videoStyle: string;
  defaultCTA: string;
}

export interface ViralVideo {
  id: string;
  title: string;
  analysis: string;
  emotions?: string[];
  triggers?: string[];
  avgDuration?: string;
}

export interface TopicIdea {
  id: string;
  title: string;
  promise: string;
  viralPotential: "Alta" | "Média" | "Baixa";
  difficulty: string;
  emotion?: string;
}

export interface VideoIdea {
  id: string;
  title: string;
  hook: string;
  concept: string;
  format: string;
}

export interface ScriptSection {
  timestamp: string;
  text: string;
  visual: string;
  tone: string;
}

export interface VideoScript {
  title: string;
  hook: string;
  sections: ScriptSection[];
  finalCTA: string;
  duration: string;
}

export interface GeneratedAssets {
  thumbnailPrompt: string;
  caption: string;
  hashtags: string;
  description: string;
}
