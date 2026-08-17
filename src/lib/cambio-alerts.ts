export const DEFAULT_CAMBIO_VARIATION_THRESHOLD = "0.03";
export const DEFAULT_CAMBIO_TARGET_RATE = "";
export const DEFAULT_CAMBIO_ALERT_MODE: CambioAlertMode = "both";

export type CambioAlertMode = "variation" | "target" | "both";

export const normalizeCambioThresholdInput = (value?: string | null) =>
  (value ?? "").trim().replace(",", ".");

export const parseCambioThreshold = (value?: string | null) => {
  const normalized = normalizeCambioThresholdInput(value);
  const parsed = Number.parseFloat(normalized);

  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed;
  }

  return Number.parseFloat(DEFAULT_CAMBIO_VARIATION_THRESHOLD);
};

export const parseCambioTarget = (value?: string | null): number | null => {
  const normalized = normalizeCambioThresholdInput(value);
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

export const isCambioAlertMode = (v: unknown): v is CambioAlertMode =>
  v === "variation" || v === "target" || v === "both";
