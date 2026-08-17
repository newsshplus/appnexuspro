import { useState, useEffect } from "react";
import { AnimatedCard } from "./AnimatedComponents";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Save, Loader2, FileSpreadsheet, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const FIELD_DEFINITIONS = [
  { key: "data", label: "Data", description: "Data do pedido/nota" },
  { key: "nota", label: "Nota/Pedido", description: "Número da NF ou pedido" },
  { key: "cliente", label: "Cliente", description: "Nome do cliente" },
  { key: "status", label: "Status", description: "Status do pedido (Faturada, etc.)" },
  { key: "representante", label: "Vendedor/Representante", description: "Nome do vendedor" },
  { key: "formaPagto", label: "Forma de Pagamento", description: "Método de pagamento" },
  { key: "tipoFrete", label: "Tipo Frete", description: "FOB ou CIF" },
  { key: "valorFrete", label: "Valor Frete", description: "Valor do frete cobrado" },
  { key: "valorItens", label: "Valor Total", description: "Valor total com frete" },
  { key: "valorSemFrete", label: "Valor S/Frete", description: "Valor sem frete (referência principal)" },
  { key: "valorUnitario", label: "Valor Unitário", description: "Preço unitário do item" },
  { key: "empresa", label: "Empresa", description: "Empresa vendedora (HF, Horus)" },
  { key: "matrizFilial", label: "Matriz/Filial", description: "Indicador matriz ou filial" },
  { key: "categoria", label: "Categoria", description: "Categoria da venda" },
  { key: "tipoCliente", label: "Tipo Cliente", description: "PJ ou PF" },
  { key: "transportadora", label: "Transportadora", description: "Nome da transportadora" },
  { key: "requisicaoParceiro", label: "Requisição Parceiro (Magento)", description: "Nº pedido Magento" },
  { key: "canal", label: "Canal", description: "Canal de venda" },
  { key: "cidade", label: "Cidade", description: "Cidade do cliente" },
  { key: "estado", label: "Estado/UF", description: "Estado do cliente" },
  { key: "sku", label: "SKU/Código", description: "Código do produto" },
  { key: "descricao", label: "Descrição", description: "Descrição do produto" },
  { key: "quantidade", label: "Quantidade", description: "Quantidade de itens" },
  { key: "ncm", label: "NCM", description: "Código NCM do produto" },
  { key: "icmsUfDestino", label: "ICMS UF Destino", description: "Valor ICMS destino" },
  { key: "observacoes", label: "Observações", description: "Notas adicionais" },
];

const COLUMNS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").concat(
  "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map(c => "A" + c)
);

const columnToIndex = (col: string) => {
  if (!col) return undefined;
  const idx = COLUMNS.indexOf(col.toUpperCase());
  return idx >= 0 ? idx : undefined;
};

const indexToColumn = (idx: number | undefined) => {
  if (idx === undefined || idx < 0) return "";
  return COLUMNS[idx] || "";
};

const SETTINGS_KEY = "column_mapping";

const ColumnMappingPanel = () => {
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadMapping();
  }, []);

  const loadMapping = async () => {
    setLoading(true);
    const { data } = await supabase
      .from("system_settings")
      .select("value")
      .eq("key", SETTINGS_KEY)
      .single();
    if (data?.value) {
      try {
        setMapping(JSON.parse(data.value));
      } catch { /* ignore */ }
    }
    setLoading(false);
  };

  const handleSave = async () => {
    setSaving(true);
    const cleanMapping: Record<string, string> = {};
    Object.entries(mapping).forEach(([k, v]) => {
      if (v && v.trim()) cleanMapping[k] = v.trim().toUpperCase();
    });
    await supabase.from("system_settings").upsert(
      { key: SETTINGS_KEY, value: JSON.stringify(cleanMapping) },
      { onConflict: "key" }
    );
    setSaving(false);
    toast({ title: "Mapeamento de colunas salvo com sucesso" });
  };

  const handleReset = () => {
    setMapping({});
    toast({ title: "Mapeamento resetado para padrão (detecção automática)" });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <AnimatedCard delay={0.02} className="rounded-xl border border-border bg-card p-6">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-md bg-primary/10">
            <FileSpreadsheet className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h3 className="text-sm font-mono font-bold text-foreground">Mapeamento de Colunas</h3>
            <p className="text-xs text-muted-foreground">
              Defina qual coluna da planilha corresponde a cada campo. Deixe vazio para detecção automática.
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={handleReset} className="gap-1.5 font-mono text-xs">
            <RotateCcw className="w-3.5 h-3.5" /> Resetar
          </Button>
          <Button size="sm" onClick={handleSave} disabled={saving} className="gap-1.5 font-mono text-xs">
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Salvar
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {FIELD_DEFINITIONS.map((field) => (
          <div key={field.key} className="flex items-center gap-2 p-2.5 rounded-lg bg-secondary/50 border border-border">
            <div className="flex-1 min-w-0">
              <p className="text-xs font-mono font-bold text-foreground truncate">{field.label}</p>
              <p className="text-[10px] text-muted-foreground truncate">{field.description}</p>
            </div>
            <Select
              value={mapping[field.key] || "auto"}
              onValueChange={(v) => setMapping(prev => ({ ...prev, [field.key]: v === "auto" ? "" : v }))}
            >
              <SelectTrigger className="w-20 h-8 text-xs font-mono">
                <SelectValue placeholder="Auto" />
              </SelectTrigger>
              <SelectContent className="max-h-60">
                <SelectItem value="auto">Auto</SelectItem>
                {COLUMNS.slice(0, 30).map((col) => (
                  <SelectItem key={col} value={col}>
                    {col} ({COLUMNS.indexOf(col)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ))}
      </div>

      <div className="mt-4 p-3 rounded-lg bg-muted/50 border border-border">
        <p className="text-xs text-muted-foreground font-mono">
          <strong>Nota:</strong> Colunas configuradas aqui sobrepõem a detecção automática por cabeçalho.
          Se a planilha mudar de layout, basta atualizar aqui sem alterar código.
          A coluna "Valor S/Frete" é usada como referência principal para vendas, dashboards e comissões.
        </p>
      </div>
    </AnimatedCard>
  );
};

export default ColumnMappingPanel;
