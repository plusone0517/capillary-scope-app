// アプリ本体の枠（ログイン後の画面）。
// 観察・レポート画面一式（CapillaryApp）を表示する。いちばん上のバー（ロゴ・メニュー・ログアウト）は
// CapillaryApp の AppNav が出す（2026-11-29、ユーザーの指示「一番うえで」で、別だったヘッダーをまとめた）。
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CapillaryApp } from "../CapillaryApp";

import { useState } from "react";

export function HomePage() {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <div className="app-shell">
      <QueryClientProvider client={queryClient}>
        <CapillaryApp />
      </QueryClientProvider>
    </div>
  );
}
