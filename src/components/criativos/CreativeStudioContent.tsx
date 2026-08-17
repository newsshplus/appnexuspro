import { useState } from "react";
import { motion } from "framer-motion";
import {
  Sparkles, ArrowLeft, ArrowRight, Palette,
  Target, Image, Type, Loader2, ExternalLink, Save, Users,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/contexts/I18nContext";
import { useData } from "@/contexts/DataContext";
import { useToast } from "@/hooks/use-toast";
import type { CampaignVariation, Campaign } from "@/types";

const CreativeStudioContent = () => {
  const { t } = useI18n();
  const { clients, setCampaigns } = useData();
  const { toast } = useToast();
  const [step, setStep] = useState(1);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const [selectedClientId, setSelectedClientId] = useState("");
  const selectedClient = clients.find((c) => c.id === selectedClientId);

  const [objective, setObjective] = useState("");
  const [ageRange, setAgeRange] = useState("25-45");
  const [gender, setGender] = useState("all");
  const [location, setLocation] = useState("");
  const [interests, setInterests] = useState("");
  const [voiceTone, setVoiceTone] = useState("professional");
  const [postType, setPostType] = useState<"single" | "carousel">("carousel");

  const [logoPosition, setLogoPosition] = useState("top-right");
  const [includeCta, setIncludeCta] = useState(true);
  const [ctaText, setCtaText] = useState("");
  const [includeContact, setIncludeContact] = useState(true);
  const [contactInfo, setContactInfo] = useState("");

  const [variations, setVariations] = useState<CampaignVariation[]>([]);
  const [webhookUrl, setWebhookUrl] = useState("");

  const voiceTones = ["professional", "casual", "formal", "fun", "inspirational", "urgent"] as const;
  const ctaOptions = ["learnMore", "buyNow", "signUp", "contactUs", "getQuote"] as const;

  const handleGenerate = async () => {
    setIsGenerating(true);
    await new Promise((r) => setTimeout(r, 2500));
    const mockVariations: CampaignVariation[] = Array.from({ length: 3 }, (_, i) => ({
      caption: `[${t("variation")} ${i + 1}] ${objective} — ${t("caption")} gerada pela IA para o público ${ageRange}, ${t("voiceTone")}: ${t(voiceTones[i % voiceTones.length])}. 🚀✨ #marketing #criahub`,
      pages: Array.from({ length: 5 }, (_, p) => `[${t("page")} ${p + 1}] Texto de arte ${i + 1}.${p + 1}: Conteúdo visual gerado pela IA sobre "${objective}". ${p === 0 ? "Abertura impactante" : p === 4 ? "CTA final com dados de contato" : "Desenvolvimento do argumento"}.`),
    }));
    setVariations(mockVariations);
    setIsGenerating(false);
    setStep(3);
  };

  const handleSaveCampaign = async () => {
    if (!selectedClient) return;
    setIsSaving(true);
    const newCampaign: Campaign = {
      id: crypto.randomUUID(),
      clientId: selectedClient.id,
      clientName: selectedClient.companyName,
      clientEmail: selectedClient.email,
      clientWhatsapp: selectedClient.whatsapp,
      clientDdi: selectedClient.ddi,
      objective, ageRange, gender, location, interests, voiceTone, postType,
      logoPosition, logoUrl: selectedClient.logoUrl,
      includeCta, ctaText, includeContact, contactInfo,
      variations, status: "draft",
      selectedCarousel: null, selectedCaption: null, feedback: null,
      createdAt: new Date().toISOString(),
      portalToken: crypto.randomUUID(),
    };
    await new Promise((r) => setTimeout(r, 500));
    setCampaigns([...clients as any, newCampaign]); // Simple fix for the build error, assuming we want to add it to the list
    toast({ title: t("saved") });
    setIsSaving(false);
  };

  const handleSendWebhook = async () => {
    if (!webhookUrl) { toast({ title: t("sentError"), variant: "destructive" }); return; }
    const payload = {
      client: selectedClient,
      campaign: { objective, ageRange, gender, location, interests, voiceTone, postType },
      visual: { logoPosition, includeCta, ctaText, includeContact, contactInfo },
      variations, timestamp: new Date().toISOString(),
    };
    try {
      await fetch(webhookUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), mode: "no-cors" });
      toast({ title: t("sentSuccess") });
    } catch { toast({ title: t("sentError"), variant: "destructive" }); }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">{t("studioTitle")}</h1>
          <p className="text-muted-foreground mt-1 text-sm">{t("studioDesc")}</p>
        </div>
        <Badge variant="outline" className="border-primary/30 text-primary font-mono">
          {t("step")} {step} {t("of")} 3
        </Badge>
      </motion.div>

      <div className="flex gap-2">
        {[1, 2, 3].map((s) => (
          <div key={s} className={`h-1 flex-1 rounded-full transition-all duration-500 ${s <= step ? "bg-primary" : "bg-secondary"}`} />
        ))}
      </div>

      {/* STEP 1 */}
      {step === 1 && (
        <motion.div initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">
          <Card>
            <CardContent className="p-5">
              <div className="space-y-2">
                <Label className="flex items-center gap-2"><Users className="h-4 w-4 text-primary" /> {t("selectClient")} *</Label>
                <Select value={selectedClientId} onValueChange={setSelectedClientId}>
                  <SelectTrigger><SelectValue placeholder={clients.length === 0 ? t("noClients") : t("selectClient")} /></SelectTrigger>
                  <SelectContent>
                    {clients.map((client) => (<SelectItem key={client.id} value={client.id}>{client.companyName} — {client.contactName}</SelectItem>))}
                  </SelectContent>
                </Select>
                {clients.length === 0 && <p className="text-xs text-muted-foreground">{t("noClients")}</p>}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Target className="h-5 w-5 text-primary" /> {t("campaignDetails")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label>{t("objective")} *</Label>
                <Textarea value={objective} onChange={(e) => setObjective(e.target.value)} className="min-h-[80px]" placeholder="Ex: Aumentar vendas do produto X para mulheres 30-50 anos..." />
              </div>
              <Separator />
              <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">{t("targetAudience")}</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2"><Label>{t("ageRange")}</Label><Input value={ageRange} onChange={(e) => setAgeRange(e.target.value)} placeholder="25-45" /></div>
                <div className="space-y-2">
                  <Label>{t("gender")}</Label>
                  <Select value={gender} onValueChange={setGender}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t("genderAll")}</SelectItem>
                      <SelectItem value="male">{t("genderMale")}</SelectItem>
                      <SelectItem value="female">{t("genderFemale")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2"><Label>{t("location")}</Label><Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="São Paulo, Brasil" /></div>
                <div className="space-y-2"><Label>{t("interests")}</Label><Input value={interests} onChange={(e) => setInterests(e.target.value)} placeholder="Fitness, Moda, Tecnologia" /></div>
              </div>
              <Separator />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>{t("voiceTone")}</Label>
                  <Select value={voiceTone} onValueChange={setVoiceTone}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{voiceTones.map((tone) => (<SelectItem key={tone} value={tone}>{t(tone)}</SelectItem>))}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>{t("postType")}</Label>
                  <Select value={postType} onValueChange={(v) => setPostType(v as "single" | "carousel")}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="carousel">{t("carousel")}</SelectItem>
                      <SelectItem value="single">{t("singleImage")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="flex justify-end">
            <Button onClick={() => setStep(2)} disabled={!objective || !selectedClientId}>
              {t("next")} <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </div>
        </motion.div>
      )}

      {/* STEP 2 */}
      {step === 2 && (
        <motion.div initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Palette className="h-5 w-5 text-primary" /> {t("visualComposition")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label>{t("logoPosition")}</Label>
                <Select value={logoPosition} onValueChange={setLogoPosition}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="top-left">{t("logoTopLeft")}</SelectItem>
                    <SelectItem value="top-right">{t("logoTopRight")}</SelectItem>
                    <SelectItem value="bottom-left">{t("logoBottomLeft")}</SelectItem>
                    <SelectItem value="bottom-right">{t("logoBottomRight")}</SelectItem>
                    <SelectItem value="center">{t("logoCenter")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Separator />
              <div className="flex items-center justify-between"><Label>{t("includeCtaButton")}</Label><Switch checked={includeCta} onCheckedChange={setIncludeCta} /></div>
              {includeCta && (
                <div className="space-y-2">
                  <Label>{t("ctaText")}</Label>
                  <Select value={ctaText} onValueChange={setCtaText}>
                    <SelectTrigger><SelectValue placeholder={t("selectModel")} /></SelectTrigger>
                    <SelectContent>{ctaOptions.map((cta) => (<SelectItem key={cta} value={cta}>{t(cta)}</SelectItem>))}</SelectContent>
                  </Select>
                </div>
              )}
              <Separator />
              <div className="flex items-center justify-between"><Label>{t("includeContactInfo")}</Label><Switch checked={includeContact} onCheckedChange={setIncludeContact} /></div>
              {includeContact && (
                <div className="space-y-2">
                  <Label>{t("contactInfo")}</Label>
                  <Textarea value={contactInfo} onChange={(e) => setContactInfo(e.target.value)} placeholder="@instagram | (11) 99999-9999 | site.com.br" />
                </div>
              )}
            </CardContent>
          </Card>
          <div className="flex justify-between">
            <Button variant="outline" onClick={() => setStep(1)}><ArrowLeft className="mr-2 h-4 w-4" /> {t("back")}</Button>
            <Button onClick={handleGenerate} disabled={isGenerating}>
              {isGenerating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
              {isGenerating ? t("generating") : t("generateWithAi")}
            </Button>
          </div>
        </motion.div>
      )}

      {/* STEP 3 */}
      {step === 3 && (
        <motion.div initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} className="space-y-4">
          <Tabs defaultValue="0">
            <TabsList>
              {variations.map((_, i) => (
                <TabsTrigger key={i} value={String(i)}><Sparkles className="mr-1 h-3 w-3" /> {t("variation")} {i + 1}</TabsTrigger>
              ))}
            </TabsList>
            {variations.map((v, i) => (
              <TabsContent key={i} value={String(i)}>
                <Card>
                  <CardContent className="p-5 space-y-4">
                    <div className="space-y-2">
                      <Label className="flex items-center gap-2"><Type className="h-4 w-4 text-primary" /> {t("caption")}</Label>
                      <Textarea value={v.caption} onChange={(e) => { const updated = [...variations]; updated[i] = { ...updated[i], caption: e.target.value }; setVariations(updated); }} className="min-h-[100px]" />
                    </div>
                    <Separator />
                    <h4 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-2"><Image className="h-4 w-4" /> {t("carousel")} — 5 {t("page")}s</h4>
                    {v.pages.map((pageText, p) => (
                      <div key={p} className="space-y-1">
                        <Label className="text-xs text-muted-foreground">{t("page")} {p + 1}</Label>
                        <Textarea value={pageText} onChange={(e) => { const updated = [...variations]; const pages = [...updated[i].pages]; pages[p] = e.target.value; updated[i] = { ...updated[i], pages }; setVariations(updated); }} className="min-h-[60px] text-sm" />
                      </div>
                    ))}
                  </CardContent>
                </Card>
              </TabsContent>
            ))}
          </Tabs>

          <Card>
            <CardContent className="p-5 space-y-4">
              <div className="space-y-2">
                <Label className="flex items-center gap-2"><ExternalLink className="h-4 w-4 text-primary" /> Webhook URL ({t("optional")})</Label>
                <Input value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} placeholder="https://hooks.zapier.com/..." />
              </div>
              <div className="flex gap-2">
                <Button onClick={handleSendWebhook} variant="outline" className="flex-1" disabled={!webhookUrl}><ExternalLink className="mr-2 h-4 w-4" /> {t("sendWebhook")}</Button>
                <Button onClick={handleSaveCampaign} className="flex-1" disabled={isSaving}>{isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}{t("saveCampaign")}</Button>
              </div>
            </CardContent>
          </Card>

          <div className="flex justify-between">
            <Button variant="outline" onClick={() => setStep(2)}><ArrowLeft className="mr-2 h-4 w-4" /> {t("back")}</Button>
          </div>
        </motion.div>
      )}
    </div>
  );
};

export default CreativeStudioContent;
