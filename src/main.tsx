import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { LiveOverlayView } from "./views/LiveOverlayView";
import "./index.css";
import { applySavedAppearance } from "./utils/appearance";

applySavedAppearance();

const isOverlayMode = window.location.search.includes("mode=overlay");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {isOverlayMode ? <LiveOverlayView /> : <App />}
  </React.StrictMode>,
);
