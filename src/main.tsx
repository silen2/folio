import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "katex/dist/katex.min.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/chrome.css";
import "./styles/welcome.css";
import "./styles/workspace.css";
import "./styles/editors.css";
import "./styles/editor-markdown.css";
import "./styles/editor-json.css";
import "./styles/editor-csv.css";
import "./styles/editor-text.css";
import "./styles/editor-compare.css";
import "./styles/overlays.css";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
