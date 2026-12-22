import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import "./cliente.css";

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/cliente-sw.js", { scope: "/cliente" }).catch(() => undefined);

createRoot(document.getElementById("root")!).render(<BrowserRouter basename="/cliente"><App /></BrowserRouter>);
