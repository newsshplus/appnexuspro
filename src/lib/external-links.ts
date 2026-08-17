export const normalizeExternalProductUrl = (rawUrl?: string | null) => {
  if (!rawUrl) return "";
  const trimmedUrl = rawUrl.trim();

  try {
    const url = new URL(/^https?:\/\//i.test(trimmedUrl) ? trimmedUrl : `https://${trimmedUrl}`);
    const host = url.hostname.replace(/^www\./, "");

    // Google Shopping links (tbm=shop / ibp=oshop / udm=28) are increasingly
    // returning ERR_BLOCKED_BY_RESPONSE when opened from an embedded context.
    // Fall back to a plain Google Search — users can click the "Shopping" tab
    // themselves, but the page always loads.
    if (host === "google.com" && url.pathname === "/search") {
      const q = url.searchParams.get("q");
      const isShopping =
        url.searchParams.get("tbm") === "shop" ||
        url.searchParams.get("ibp") === "oshop" ||
        url.searchParams.get("udm") === "28";

      if (isShopping && q) {
        const clean = new URL("https://www.google.com/search");
        clean.searchParams.set("q", q);
        clean.searchParams.set("hl", url.searchParams.get("hl") || "pt-BR");
        clean.searchParams.set("gl", url.searchParams.get("gl") || "br");
        return clean.toString();
      }
    }

    return url.toString();
  } catch {
    return rawUrl;
  }
};

export const openExternalProductUrl = (rawUrl?: string | null) => {
  const normalizedUrl = normalizeExternalProductUrl(rawUrl);
  if (!normalizedUrl) return;

  // Use a synthetic anchor click instead of window.open(...,"noopener").
  // Popups opened with noopener from a COOP-restricted parent (Lovable preview
  // iframe) can trigger ERR_BLOCKED_BY_RESPONSE on Google. An anchor click
  // navigates cleanly via the browser's normal top-level flow.
  const a = document.createElement("a");
  a.href = normalizedUrl;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  document.body.appendChild(a);
  a.click();
  a.remove();
};
