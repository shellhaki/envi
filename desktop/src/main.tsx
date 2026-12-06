import React from "react";
import ReactDOM from "react-dom/client";
import Panel from "./Panel";
import Window from "./Window";
import { applyTheme } from "./shared";
import "./styles.css";

// One page serves both windows: the menu bar panel loads it as index.html#panel.
const isPanel = location.hash === "#panel";
document.documentElement.dataset.window = isPanel ? "panel" : "main";
applyTheme();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>{isPanel ? <Panel /> : <Window />}</React.StrictMode>,
);
