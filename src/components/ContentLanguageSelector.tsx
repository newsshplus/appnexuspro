import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Globe } from "lucide-react";

const CONTENT_LANGUAGES = [
  { value: "pt-PT", label: "🇵🇹 Português (PT)" },
  { value: "pt-BR", label: "🇧🇷 Português (BR)" },
  { value: "en", label: "🇬🇧 English" },
  { value: "es", label: "🇪🇸 Español" },
  { value: "fr", label: "🇫🇷 Français" },
  { value: "de", label: "🇩🇪 Deutsch" },
];

interface ContentLanguageSelectorProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
}

export function ContentLanguageSelector({ value, onChange, label }: ContentLanguageSelectorProps) {
  return (
    <div className="space-y-2">
      <label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
        <Globe className="h-3.5 w-3.5" />
        {label || "Idioma do conteúdo"}
      </label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="w-full sm:w-[220px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {CONTENT_LANGUAGES.map((l) => (
            <SelectItem key={l.value} value={l.value}>{l.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
