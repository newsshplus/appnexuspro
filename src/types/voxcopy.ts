export type AppStep = "setup" | "agents" | "combination" | "editor" | "audio";

export interface Agent {
  id: string;
  name: string;
  personality: string;
  style: string;
  tone: string;
  examplePhrase: string;
  isActive: boolean;
}

export interface CopyVariation {
  id: string;
  agentId: string;
  agentName: string;
  headline: string;
  body: string;
  cta: string;
}

export interface CombinedCreative {
  id: string;
  name: string;
  headline: string;
  body: string;
  cta: string;
  sourceAgents: string[];
  isFavorite: boolean;
  createdAt: string;
}

export interface GeneratedAudio {
  id: string;
  text: string;
  voiceId: string;
  voiceName: string;
  audioUrl: string;
  createdAt: string;
}

export interface NeuralVoice {
  id: string;
  name: string;
  gender: string;
  style: string;
}

export const DEFAULT_AGENTS: Agent[] = [
  {
    id: "copywriter-direto",
    name: "Copywriter Direto",
    personality: "Vai direto ao ponto. Sem rodeios.",
    style: "Direto",
    tone: "Assertivo",
    examplePhrase: "Pare de perder tempo. Comece agora.",
    isActive: true,
  },
  {
    id: "storyteller",
    name: "Storyteller",
    personality: "Conta histórias envolventes que conectam emocionalmente.",
    style: "Narrativo",
    tone: "Emocional",
    examplePhrase: "Imagine acordar amanhã com tudo resolvido...",
    isActive: true,
  },
  {
    id: "provocador",
    name: "Provocador",
    personality: "Desafia crenças e provoca reflexão.",
    style: "Provocativo",
    tone: "Desafiador",
    examplePhrase: "E se tudo o que te disseram estiver errado?",
    isActive: true,
  },
  {
    id: "tecnico",
    name: "Técnico Especialista",
    personality: "Usa dados, provas e autoridade técnica.",
    style: "Técnico",
    tone: "Autoritário",
    examplePhrase: "Estudos mostram que 87% dos profissionais...",
    isActive: true,
  },
];

export const NEURAL_VOICES: NeuralVoice[] = [
  { id: "pt-pt-male-1", name: "Ricardo", gender: "Masculino", style: "Profissional" },
  { id: "pt-pt-female-1", name: "Inês", gender: "Feminino", style: "Calorosa" },
  { id: "pt-br-male-1", name: "Lucas", gender: "Masculino", style: "Casual" },
  { id: "pt-br-female-1", name: "Ana", gender: "Feminino", style: "Energética" },
  { id: "en-male-1", name: "James", gender: "Male", style: "Corporate" },
];
