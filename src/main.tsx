import { isDemo, isFramed } from "./lib/demoMode"; // first: swaps the storage before anything reads it
import React from "react";
import ReactDOM from "react-dom/client";
import "./lib/i18n";
import { initAnalytics, setSuperProperties } from "./lib/analytics";
import { analyticsEnv } from "./lib/analyticsOptions";
import { startAppUpdate } from "./lib/appUpdate";
import i18n from "./lib/i18n";
import App from "./App.tsx";
import "./index.css";

initAnalytics();
if (!isDemo) startAppUpdate();
else if (!isFramed) document.title = i18n.t("demo.title");
setSuperProperties({
  app: "tumbleweed",
  surface: isDemo ? "demo" : "app",
  env: analyticsEnv({ devSite: __DEV_SITE_BUILD__, devServer: import.meta.env.DEV }),
  locale: i18n.language,
});
i18n.on("languageChanged", (lng) => setSuperProperties({ locale: lng }));

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
