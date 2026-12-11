import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { crossMatchData, formatQualityReport, getManualValidationSkus, CrossMatchOptions, CrossMatchResult, getActiveSkus } from "@/lib/data-crosslayer";
import { ComprasChinaData } from "@/pages/ComprasChinaPage";

/** Hook para executar cruzamento de dados e gerar relatórios */
export function useCrossDataMatch(options: CrossMatchOptions = {}) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["cross-data-match", options],
    queryFn: () => crossMatchData(options),
  });
  const emptyResult: CrossMatchResult = {
    productMatches: [], sourceData: {},
    qualityReport: { isolatedSkus: [], confirmedSkus: [], suggestedSkus: [], potentialDuplicates: [], potentialDuplicateOrders: [], missingFromCritical: [] },
    statistics: { totalSkusAnalyzed: 0, skusWithMatches: 0, skusConfirmed: 0, skusSuggested: 0, skusIsolated: 0, potentialDuplicates: 0, potentialDuplicateOrders: 0 },
  };
  const result = data || emptyResult;
  const reportText = useMemo(() => formatQualityReport(result.qualityReport), [result.qualityReport]);
  const manualValidation = useMemo(() => getManualValidationSkus(result), [result]);
  
  return {
    // Resultado do cruzamento
    productMatches: result.productMatches,
    statistics: result.statistics,
    
    // Relatório formatado
    qualityReport: result.qualityReport,
    reportText, // texto legível para display
    
    // SKUs que requerem validação manual
    manualValidationSkus: manualValidation,
    
    // Dados brutos de cada fonte
    sourceData: result.sourceData,
    
    // Métodos auxiliares
    getActiveSkus: () => getActiveSkus(result),
    loading: isLoading, error, refetch,

    // Relatório executado em
    lastRun: new Date().toISOString(),
    
    // Opções usadas
    options,
  };
}

/** Hook focado em relatórios de qualidade */
export function useCrossQualityReport(options: CrossMatchOptions = {}) {
  const { qualityReport, reportText, manualValidationSkus } = useCrossDataMatch(options);
  
  return {
    reportText,
    isolatedSkusCount: qualityReport.isolatedSkus.length,
    confirmedSkusCount: qualityReport.confirmedSkus.length,
    suggestedSkusCount: qualityReport.suggestedSkus.length,
    potentialDuplicatesCount: qualityReport.potentialDuplicates.length,
    potentialDuplicateOrdersCount: qualityReport.potentialDuplicateOrders.length,
    manualValidationSkus,
    
    // Resumo executivo
    executiveSummary: {
      totalAnalyzed: qualityReport.isolatedSkus.length + qualityReport.confirmedSkus.length + qualityReport.suggestedSkus.length,
      withMatches: qualityReport.confirmedSkus.length + qualityReport.suggestedSkus.length,
      needValidation: qualityReport.isolatedSkus.length + qualityReport.potentialDuplicates.length + qualityReport.potentialDuplicateOrders.length,
      criticalIssues: qualityReport.isolatedSkus.length + qualityReport.potentialDuplicates.length,
    },
  };
}

/** Hook focado em correspondências de produto */
export function useProductMatches(options: CrossMatchOptions = {}) {
  const { productMatches, statistics } = useCrossDataMatch(options);
  
  return {
    // Matches por nível
    confirmedMatches: productMatches.filter(m => m.level === "confirmed"),
    suggestedMatches: productMatches.filter(m => m.level === "suggested"),
    unconfirmedMatches: productMatches.filter(m => m.level === "unconfirmed"),
    
    // Estatísticas
    totalSkusAnalyzed: statistics.totalSkusAnalyzed,
    skusWithMatches: statistics.skusWithMatches,
    confirmedCount: statistics.skusConfirmed,
    suggestedCount: statistics.skusSuggested,
    isolatedCount: statistics.skusIsolated,
    duplicateCount: statistics.potentialDuplicates,
    
    // Top matches (mais confiáveis)
    topMatches: productMatches
      .filter(m => m.confidence >= 80)
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, 10),
    
    // Mapeamento SKU -> level
    skuLevelMap: productMatches.reduce((acc, match) => {
      acc[match.sku] = match.level;
      return acc;
    }, {} as Record<string, "confirmed" | "suggested" | "unconfirmed">),
  };
}