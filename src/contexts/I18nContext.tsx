import React, { createContext, useContext } from "react";

const translations: Record<string, Record<string, string>> = {
  "pt-BR": {
    studioTitle: "Estúdio Criativo",
    studioDesc: "Crie campanhas com IA para redes sociais",
    step: "Passo",
    of: "de",
    selectClient: "Selecionar Cliente",
    noClients: "Nenhum cliente cadastrado",
    addClient: "Adicionar cliente",
    campaignDetails: "Detalhes da Campanha",
    objective: "Objetivo",
    targetAudience: "Público-alvo",
    ageRange: "Faixa etária",
    gender: "Gênero",
    genderAll: "Todos",
    genderMale: "Masculino",
    genderFemale: "Feminino",
    location: "Localização",
    interests: "Interesses",
    voiceTone: "Tom de voz",
    professional: "Profissional",
    casual: "Casual",
    formal: "Formal",
    fun: "Divertido",
    inspirational: "Inspiracional",
    urgent: "Urgente",
    postType: "Tipo de post",
    carousel: "Carrossel",
    singleImage: "Imagem única",
    next: "Próximo",
    back: "Voltar",
    visualComposition: "Composição Visual",
    logoPosition: "Posição do logo",
    logoTopLeft: "Superior esquerdo",
    logoTopRight: "Superior direito",
    logoBottomLeft: "Inferior esquerdo",
    logoBottomRight: "Inferior direito",
    logoCenter: "Centro",
    includeCtaButton: "Incluir botão CTA",
    ctaText: "Texto do CTA",
    selectModel: "Selecionar modelo",
    learnMore: "Saiba mais",
    buyNow: "Comprar agora",
    signUp: "Inscreva-se",
    contactUs: "Fale conosco",
    getQuote: "Solicitar orçamento",
    includeContactInfo: "Incluir informações de contato",
    contactInfo: "Informações de contato",
    generating: "Gerando...",
    generateWithAi: "Gerar com IA",
    variation: "Variação",
    caption: "Legenda",
    page: "Página",
    webhookUrl: "URL do Webhook (opcional)",
    sendToProcessing: "Enviar para processamento",
    save: "Salvar Campanha",
    saved: "Campanha salva com sucesso!",
    sending: "Salvando...",
    sentSuccess: "Enviado com sucesso!",
    sentError: "Erro ao enviar. Verifique a URL.",
  },
};

interface I18nContextType {
  t: (key: string) => string;
  locale: string;
  copyLanguage: string;
  setCopyLanguage: (lang: string) => void;
}

const I18nContext = createContext<I18nContextType>({
  t: (key) => key,
  locale: "pt-BR",
  copyLanguage: "pt-PT",
  setCopyLanguage: () => {},
});

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const locale = "pt-BR";
  const [copyLanguage, setCopyLanguage] = React.useState("pt-PT");
  const t = (key: string) => translations[locale]?.[key] || key;

  return (
    <I18nContext.Provider value={{ t, locale, copyLanguage, setCopyLanguage }}>
      {children}
    </I18nContext.Provider>
  );
};

export const useI18n = () => useContext(I18nContext);
