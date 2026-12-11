import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Formata número em pt-BR com 2 casas (sem prefixo de moeda). */
export function formatBrl(v: number | null | undefined): string {
  return Number(v ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Formata número inteiro/decimal em pt-BR. */
export function formatNumber(v: number | null | undefined): string {
  return Number(v ?? 0).toLocaleString("pt-BR");
}
