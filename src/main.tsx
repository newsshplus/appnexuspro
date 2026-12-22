import { setupChunkErrorRecovery } from "@/lib/lazy-with-retry";
import { blockLovableBadge } from "@/lib/noLovableBadge";
blockLovableBadge();
setupChunkErrorRecovery();

// /cliente é o aplicativo do cliente da loja: carrega só o que é dele, sem o sistema interno.
if (/^\/cliente(\/|$)/.test(window.location.pathname)) void import("./cliente/main");
else void import("./erp");
