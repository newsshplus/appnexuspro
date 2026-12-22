import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

const legacyChunkFallback = `
const recover = () => {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set("__chunk_recovery", String(Date.now()));
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
};

recover();

export default function ChunkRecoveryFallback() {
  setTimeout(recover, 0);
  return null;
}
`;

const legacyChunkRecoveryPlugin = (): Plugin => ({
  name: "nexus-legacy-chunk-recovery",
  generateBundle() {
    [
      "IAHub-B-aSwMfW.js",
      "VendasHub-CKnxdfsO.js",
      "IAHub-BKCeAvZg.js",
      "VendasHub-CteF5aDs.js",
    ].forEach((fileName) => {
      this.emitFile({
        type: "asset",
        fileName: `assets/${fileName}`,
        source: legacyChunkFallback,
      });
    });
  },
});

// Remove do HTML qualquer script/link do selo "Edit with ..." (ex.: gptengineer.js), mesmo que a plataforma o reinsira no index.html.
const stripThirdPartyBadgePlugin = (): Plugin => ({
  name: "nexus-strip-third-party-badge",
  enforce: "pre",
  transformIndexHtml(html) {
    return html.replace(/<script[^>]*(gptengineer|gpteng\.co|lovable)[^>]*>\s*<\/script>\s*/gi, "").replace(/<link[^>]*(gptengineer|gpteng\.co|lovable)[^>]*>\s*/gi, "");
  },
});

// https://vitejs.dev/config/
export default defineConfig(() => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
    headers: {
      "X-Frame-Options": "ALLOWALL",
      "Content-Security-Policy": "frame-ancestors *",
    },
  },
  plugins: [react(), legacyChunkRecoveryPlugin(), stripThirdPartyBadgePlugin()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          // Base comum: precisa vir primeiro, para o aplicativo do cliente (/cliente) não baixar telas internas.
          'base': ['\0vite/preload-helper.js', 'react', 'react/jsx-runtime', 'react-dom', 'react-dom/client', 'react-router-dom', '@tanstack/react-query', '@tanstack/react-virtual', 'src/lib/lazy-with-retry.ts', 'src/integrations/supabase/config.ts',
            ...['arrow-left', 'bell', 'external-link', 'heart', 'house', 'message-circle', 'minus', 'package', 'plus', 'search', 'share', 'shopping-cart', 'trash-2', 'user'].map((i) => `lucide-react/dist/esm/icons/${i}.js`)],
          // Heavy vendor libs - split from main index chunk
          'vendor-charts': ['recharts', 'recharts-scale'],
          'vendor-pdf': ['jspdf', 'jspdf-autotable', 'pdfjs-dist'],
          'vendor-xlsx': ['xlsx'],
          'vendor-animation': ['framer-motion', 'embla-carousel-react'],
          'vendor-ui': ['@radix-ui/react-dialog', '@radix-ui/react-select', '@radix-ui/react-tabs', '@radix-ui/react-dropdown-menu'],
          // Heavy pages - isolate them from index
          'score-page': ['src/pages/ScorePage.tsx'],
          'relatorios-page': ['src/pages/RelatoriosPage.tsx'],
          'fiscal-page': ['src/pages/FiscalPage.tsx'],
          'admin-page': ['src/pages/AdminPage.tsx'],
          'transportadoras-page': ['src/pages/TransportadorasPage.tsx'],
          'metas-page': ['src/pages/MetasPage.tsx'],
          'advanced-bi-page': ['src/pages/AdvancedBIPage.tsx'],
          'catalogo-page': ['src/pages/CatalogoPage.tsx'],
          'ecommerce-dashboard': ['src/components/EcommerceDashboard.tsx'],
          'ecommerce-unified': ['src/pages/ecommerce/EcommerceUnified.tsx'],
          'ia-hub': ['src/pages/hubs/IAHub.tsx'],
          'vendas-hub': ['src/pages/hubs/VendasHub.tsx'],
          'operacoes-hub': ['src/pages/hubs/OperacoesHub.tsx'],
          'conta-hub': ['src/pages/hubs/ContaHub.tsx'],
        },
      },
    },
    chunkSizeWarningLimit: 1000,
  },
}));
