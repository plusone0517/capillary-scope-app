// 確認用プレビューの入口（本番の入口は src/main.tsx）。
import React from "react";
import ReactDOM from "react-dom/client";
import "../styles.css";
import "../theme.css";
import { HomePage } from "../pages/HomePage";
import { SharedReportPage } from "../SharedReportPage";

// 確認用：?r=レポートのID#t=preview-token-for-ui-check で、QRで開くレポートの画面を出す。
const sharedId = new URLSearchParams(window.location.search).get("r");

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {sharedId ? <SharedReportPage pathname={`/r/${sharedId}`} hash={window.location.hash} /> : <HomePage />}
  </React.StrictMode>,
);
