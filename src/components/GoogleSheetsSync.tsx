import { useState, useEffect } from "react";
import { AnimatedCard } from "./AnimatedComponents";
import { Link2, Loader2, CheckCircle, AlertCircle, FileSpreadsheet } from "lucide-react";
import { sheetUrlToCsv, fetchSheetData, type SalesRow } from "@/lib/google-sheets";

interface GoogleSheetsSyncProps {
  onDataLoaded: (data: SalesRow[]) => Promise<void> | void;
}

const GoogleSheetsSync = ({ onDataLoaded }: GoogleSheetsSyncProps) => {
  const [url, setUrl] = useState("");
  const [gid, setGid] = useState("0");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<"idle" | "success" | "error">("idle");
  const [rowCount, setRowCount] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const [mappedCols, setMappedCols] = useState<string[]>([]);

  useEffect(() => {
    const savedUrl = localStorage.getItem("relatorios_sheets_url");
    const savedGid = localStorage.getItem("relatorios_sheets_gid");
    if (savedUrl) setUrl(savedUrl);
    if (savedGid) setGid(savedGid);
  }, []);

  const handleSync = async () => {
    localStorage.setItem("relatorios_sheets_url", url);
    localStorage.setItem("relatorios_sheets_gid", gid);

    const csvUrl = sheetUrlToCsv(url, gid);
    if (!csvUrl) {
      setStatus("error");
      setErrorMsg("URL inválida. Cole o link de compartilhamento do Google Sheets.");
      return;
    }
    setLoading(true);
    setStatus("idle");
    setErrorMsg("");
    try {
      const data = await fetchSheetData(csvUrl);
      
      // Aguarda o processamento real (salvamento no banco) antes de dar sucesso
      await Promise.resolve(onDataLoaded(data));

      setRowCount(data.length);
      // Determine which columns were mapped
      const cols: string[] = [];
      if (data[0]?.data) cols.push("Data");
      if (data[0]?.nota) cols.push("Nota");
      if (data[0]?.cliente) cols.push("Cliente");
      if (data[0]?.valorItens) cols.push("Valor");
      if (data[0]?.representante) cols.push("Representante");
      if (data[0]?.empresa) cols.push("Empresa");
      if (data[0]?.formaPagto) cols.push("Pagamento");
      if (data[0]?.ncm) cols.push("NCM");
      setMappedCols(cols);
      setStatus("success");
    } catch (e: any) {
      setStatus("error");
      setErrorMsg(e.message || "Erro ao processar dados da planilha.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AnimatedCard delay={0.05} hover={false} className="rounded-lg border border-border bg-card p-5">
      <div className="flex items-center gap-3 mb-4">
        <div className="p-2 rounded-md bg-primary/10">
          <FileSpreadsheet className="w-5 h-5 text-primary" />
        </div>
        <div>
          <h3 className="text-sm font-mono font-bold text-foreground">Sincronizar Google Sheets</h3>
          <p className="text-xs text-muted-foreground">Cole o link compartilhado da planilha (somente leitura)</p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="flex-1 relative">
          <Link2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://docs.google.com/spreadsheets/d/..."
            className="w-full pl-10 pr-4 py-2.5 bg-secondary border border-border rounded-md text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>
        <input
          type="text"
          value={gid}
          onChange={(e) => setGid(e.target.value)}
          placeholder="gid (aba)"
          className="w-20 px-3 py-2.5 bg-secondary border border-border rounded-md text-sm text-foreground text-center font-mono placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
          title="ID da aba (gid). Padrão: 0"
        />
        <button
          onClick={handleSync}
          disabled={loading || !url.trim()}
          className="px-5 py-2.5 rounded-md bg-primary text-primary-foreground font-mono text-sm font-bold hover:bg-primary/90 transition-colors disabled:opacity-50 flex items-center gap-2"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
          Sincronizar
        </button>
      </div>

      {status === "success" && (
        <div className="flex items-center gap-3 p-3 rounded-md bg-chart-up/5 border border-chart-up/20">
          <CheckCircle className="w-5 h-5 text-chart-up flex-shrink-0" />
          <div>
            <p className="text-sm text-foreground font-mono">
              <span className="font-bold text-chart-up">{rowCount}</span> registros processados
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Colunas mapeadas: {mappedCols.join(", ") || "Nenhuma"}
            </p>
          </div>
        </div>
      )}

      {status === "error" && (
        <div className="flex items-center gap-3 p-3 rounded-md bg-destructive/5 border border-destructive/20">
          <AlertCircle className="w-5 h-5 text-destructive flex-shrink-0" />
          <p className="text-sm text-destructive">{errorMsg}</p>
        </div>
      )}
    </AnimatedCard>
  );
};

export default GoogleSheetsSync;
