// 画面を開いたことを、操作ログに1回だけ残す（読み直し・再描画では残さない）。
import { useEffect, useRef } from "react";
import { api } from "./api";

type Args = Parameters<typeof api.logAccess>[0];

export function useAccessLog(args: Args | null): void {
  const done = useRef<string | null>(null);
  const key = args ? `${args.action}:${args.targetId}` : null;
  useEffect(() => {
    if (!args || !key || done.current === key) return;
    done.current = key;
    void api.logAccess(args);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
