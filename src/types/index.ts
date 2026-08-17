export interface CampaignVariation {
  caption: string;
  pages: string[];
}

export interface Campaign {
  id: string;
  clientId: string;
  clientName: string;
  clientEmail: string;
  clientWhatsapp: string;
  clientDdi: string;
  objective: string;
  ageRange: string;
  gender: string;
  location: string;
  interests: string;
  voiceTone: string;
  postType: string;
  logoPosition: string;
  logoUrl?: string;
  includeCta: boolean;
  ctaText: string;
  includeContact: boolean;
  contactInfo: string;
  variations: CampaignVariation[];
  status: "draft" | "sent" | "approved" | "rejected";
  selectedCarousel: number | null;
  selectedCaption: number | null;
  feedback: string | null;
  createdAt: string;
  portalToken: string;
}

export interface Client {
  id: string;
  companyName: string;
  contactName: string;
  email: string;
  whatsapp: string;
  ddi: string;
  logoUrl?: string;
}
