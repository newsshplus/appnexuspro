import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { setupChunkErrorRecovery } from "@/lib/lazy-with-retry";
import { blockLovableBadge } from "@/lib/noLovableBadge";
blockLovableBadge();
setupChunkErrorRecovery();

createRoot(document.getElementById("root")!).render(<App />);
