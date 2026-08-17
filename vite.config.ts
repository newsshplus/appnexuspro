import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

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

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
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
  plugins: [react(), legacyChunkRecoveryPlugin(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
