import { useEffect, useState } from "react";
import { Download, Eye, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";

interface ExportPageButtonProps {
  targetId: string;
  filename?: string;
}

export const ExportPageButton = ({ targetId, filename = "relatorio" }: ExportPageButtonProps) => {
  const [exporting, setExporting] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const generatePdf = async () => {
    const element = document.getElementById(targetId);
    if (!element) {
      toast({ title: "Erro", description: "Conteúdo não encontrado", variant: "destructive" });
      return;
    }

    setExporting(true);
    toast({ title: "Gerando PDF...", description: "Aguarde, capturando a página completa." });

    try {
      const html2canvas = (await import("html2canvas")).default;
      const { jsPDF } = await import("jspdf");

      const canvas = await html2canvas(element, {
        scale: 2,
        useCORS: true,
        logging: false,
        backgroundColor: "#ffffff",
        windowWidth: element.scrollWidth,
      });

      const pdf = new jsPDF("p", "mm", "a4");
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = pdf.internal.pageSize.getHeight();
      const marginX = 0;
      const marginY = 0;
      const usableWidth = pdfWidth - 2 * marginX;
      const usableHeight = pdfHeight - 2 * marginY;
      const pageHeightInCanvasPx = Math.floor((canvas.width * usableHeight) / usableWidth);
      const overlapPx = Math.max(6, Math.floor(pageHeightInCanvasPx * 0.01));

      let srcY = 0;
      let pageNum = 0;

      while (srcY < canvas.height) {
        if (pageNum > 0) pdf.addPage();

        const remainingHeight = canvas.height - srcY;
        const sliceHeight = Math.min(pageHeightInCanvasPx, remainingHeight);
        const pageCanvas = document.createElement("canvas");
        pageCanvas.width = canvas.width;
        pageCanvas.height = Math.max(1, Math.ceil(sliceHeight));
        const ctx = pageCanvas.getContext("2d")!;
        ctx.drawImage(canvas, 0, srcY, canvas.width, sliceHeight, 0, 0, canvas.width, sliceHeight);

        const pageData = pageCanvas.toDataURL("image/png");
        const drawHeight = (sliceHeight * usableWidth) / canvas.width;
        pdf.addImage(pageData, "PNG", marginX, marginY, usableWidth, drawHeight, undefined, "FAST");

        if (remainingHeight <= pageHeightInCanvasPx) {
          break;
        }

        srcY += Math.max(1, Math.floor(sliceHeight - overlapPx));
        pageNum++;
      }

      const blob = pdf.output("blob");
      const url = URL.createObjectURL(blob);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPdfBlob(blob);
      setPreviewUrl(url);
      toast({ title: "Pré-visualização pronta", description: "Confira o PDF antes de baixar." });
    } catch (err: any) {
      console.error("Export error:", err);
      toast({ title: "Erro ao exportar", description: err.message, variant: "destructive" });
    } finally {
      setExporting(false);
    }
  };

  const handleDownload = () => {
    if (!pdfBlob) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(pdfBlob);
    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    link.download = `${filename}-${dateStr}.pdf`;
    link.click();
    toast({ title: "PDF exportado com sucesso!" });
    closePreview();
  };

  const handlePrint = () => {
    if (!previewUrl) return;
    const printWindow = window.open(previewUrl, "_blank");
    if (printWindow) {
      printWindow.addEventListener("load", () => {
        printWindow.print();
      });
    }
  };

  const closePreview = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPdfBlob(null);
  };

  return (
    <>
      <Button onClick={generatePdf} disabled={exporting} variant="outline" size="sm" className="gap-2 font-mono text-sm">
        {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
        {exporting ? "Gerando..." : "Visualizar PDF"}
      </Button>

      <Dialog open={!!previewUrl} onOpenChange={(open) => { if (!open) closePreview(); }}>
        <DialogContent className="max-w-4xl h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Pré-visualização do PDF</DialogTitle>
          </DialogHeader>
          <div className="flex-1 min-h-0">
            {previewUrl && (
              <iframe src={previewUrl} className="w-full h-full rounded border" title="PDF Preview" />
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={closePreview}>Cancelar</Button>
            <Button variant="outline" onClick={handlePrint} className="gap-2">
              <Printer className="w-4 h-4" /> Imprimir
            </Button>
            <Button onClick={handleDownload} className="gap-2">
              <Download className="w-4 h-4" /> Baixar PDF
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
