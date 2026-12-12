import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { SharedReportPage } from "./SharedReportPage";
import "./styles.css";
import "./theme.css";

// 開発版（GitHub の dev ブランチから出す確認用のアドレス）だけに出す印。本番のビルドには出ない。
// データ・AI・ルールは本番と同じものを使うので、それも書いておく。
const isDevStage = import.meta.env.VITE_APP_STAGE === "dev";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {window.location.pathname.startsWith("/r/") ? (
      <SharedReportPage pathname={window.location.pathname} hash={window.location.hash} />
    ) : (
      <App />
    )}
    {isDevStage && (
      <div
        className="no-print"
        data-testid="dev-stage"
        role="note"
        style={{
          position: "fixed",
          left: 8,
          bottom: 8,
          zIndex: 1000,
          pointerEvents: "none",
          background: "#B45309",
          color: "#fff",
          borderRadius: 8,
          padding: "4px 10px",
          fontSize: 14,
          fontWeight: 700,
          boxShadow: "0 2px 8px rgba(0,0,0,0.2)",
        }}
      >
        開発版（記録は本番と同じ）
      </div>
    )}
  </StrictMode>,
);
