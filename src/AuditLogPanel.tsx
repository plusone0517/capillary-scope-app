// 操作ログの画面（管理 › 操作ログ）。だれが・いつ・何をしたかを新しい順に出す。
// 管理者は全サロン、サロンの責任者は自分のサロンのログだけ（ルールで決まる）。
// お客様の名前は、「ログを表示する」を押したときだけ出す（開いただけで名前を並べない決まり）。

import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api, describeFirebaseError } from "./api";
import {
  auditCategory,
  auditCsv,
  auditLabel,
  CATEGORY_LABEL,
  type AuditCategory,
} from "./auditLog";

const button =
  "min-h-11 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-4 text-base text-[var(--text)]";
const buttonOn = "min-h-11 rounded-[var(--radius)] bg-[var(--heading)] px-4 text-base font-bold text-white";
const select =
  "min-h-11 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-base text-[var(--text)]";

const PERIODS = [
  { days: 1, label: "24時間" },
  { days: 7, label: "7日" },
  { days: 30, label: "30日" },
  { days: 90, label: "90日" },
];
const MAX = 500;

function formatAt(iso: string): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AuditLogPanel({ onOpenCustomer }: { onOpenCustomer: (id: string) => void }) {
  const [shown, setShown] = useState(false);
  const [days, setDays] = useState(7);
  const [category, setCategory] = useState<AuditCategory | "all">("all");
  const [actor, setActor] = useState("all");
  const [customerText, setCustomerText] = useState("");

  const logs = useQuery({
    queryKey: ["auditLogs", days],
    queryFn: () => api.listAuditLogs({ sinceDays: days, max: MAX }),
    enabled: shown,
  });
  const customers = useQuery({
    queryKey: ["customers", ""],
    queryFn: () => api.listCustomers({ search: "" }),
    enabled: shown,
  });
  // 旧いログには名前が入っていないので、スタッフの登録から名前を引く。
  const staff = useQuery({
    queryKey: ["staff"],
    queryFn: () => api.listStaff(),
    enabled: shown,
  });
  const staffNames = useMemo(() => {
    const m = new Map<string, string>();
    for (const st of staff.data?.staff ?? []) m.set(st.uid, st.displayName || st.email);
    return m;
  }, [staff.data]);
  const actorOf = (l: { actorUid: string; actorName: string | null }) => l.actorName || staffNames.get(l.actorUid) || "";
  const names = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of customers.data?.customers ?? []) m.set(c.id, c.displayName);
    return m;
  }, [customers.data]);

  const all = logs.data?.logs ?? [];
  const actors = useMemo(() => {
    const m = new Map<string, string>();
    for (const l of all) m.set(l.actorUid, actorOf(l) || l.actorUid);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], "ja"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, staffNames]);
  const rows = all.filter((l) => {
    if (category !== "all" && auditCategory(l.action) !== category) return false;
    if (actor !== "all" && l.actorUid !== actor) return false;
    if (customerText.trim()) {
      const n = l.patientId ? names.get(l.patientId) ?? "" : "";
      if (!n.replace(/\s/g, "").includes(customerText.replace(/\s/g, ""))) return false;
    }
    return true;
  });

  const download = () => {
    const blob = new Blob([auditCsv(rows.map((l) => ({ ...l, actorName: actorOf(l) || null })))], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `操作ログ_${new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" })}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <section aria-label="操作ログ" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-[var(--heading)]">操作ログ</h2>
        {shown && (
          <button type="button" className={button} onClick={download} disabled={rows.length === 0}>
            CSVで保存する
          </button>
        )}
      </div>
      <p className="text-base leading-relaxed text-[var(--dim)]">
        だれが・いつ・何をしたか（ログイン、お客様の画面やレポートを開いた、登録・変更・削除など）の記録です。あとから書き換えたり消したりはできません。
      </p>

      {!shown ? (
        <button type="button" className={`${buttonOn} self-start`} onClick={() => setShown(true)}>
          ログを表示する
        </button>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3" role="group" aria-label="ログの絞り込み">
            <div className="flex flex-col gap-1">
              <span className="text-sm text-[var(--dim)]">期間</span>
              <div className="flex gap-1">
                {PERIODS.map((p) => (
                  <button
                    key={p.days}
                    type="button"
                    aria-pressed={days === p.days}
                    className={days === p.days ? buttonOn : button}
                    onClick={() => setDays(p.days)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex flex-col gap-1 text-sm text-[var(--dim)]">
              操作の種類
              <select
                aria-label="操作の種類"
                className={select}
                style={{ width: "auto" }}
                value={category}
                onChange={(e) => setCategory(e.target.value as AuditCategory | "all")}
              >
                <option value="all">すべて</option>
                {(Object.keys(CATEGORY_LABEL) as AuditCategory[]).map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABEL[c]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm text-[var(--dim)]">
              スタッフ
              <select
                aria-label="スタッフで絞る"
                className={select}
                style={{ width: "auto" }}
                value={actor}
                onChange={(e) => setActor(e.target.value)}
              >
                <option value="all">全員</option>
                {actors.map(([uid, name]) => (
                  <option key={uid} value={uid}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-sm text-[var(--dim)]" style={{ flex: "1 1 200px" }}>
              お客様の名前で絞る
              <input
                aria-label="お客様の名前で絞る"
                value={customerText}
                onChange={(e) => setCustomerText(e.target.value)}
                className="min-h-11 w-full rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-base text-[var(--text)]"
              />
            </label>
          </div>

          {logs.error && (
            <p role="alert" className="text-base font-bold" style={{ color: "#C1272D" }}>
              {describeFirebaseError(logs.error)}
            </p>
          )}
          {logs.isLoading && <p className="text-base text-[var(--dim)]">読み込んでいます…</p>}
          {logs.data && (
            <>
              <p data-testid="log-count" className="text-base text-[var(--dim)]">
                {rows.length}件
                {all.length >= MAX && `（新しい${MAX}件までを読み込んでいます。期間を短くすると、もれなく見られます）`}
              </p>
              <div className="overflow-x-auto rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
                <table data-testid="log-table" className="w-full text-base" style={{ borderCollapse: "collapse", minWidth: 720 }}>
                  <thead>
                    <tr className="bg-[var(--paper)] text-left text-sm text-[var(--dim)]">
                      <th className="px-3 py-2 font-bold">日時</th>
                      <th className="px-3 py-2 font-bold">スタッフ</th>
                      <th className="px-3 py-2 font-bold">操作</th>
                      <th className="px-3 py-2 font-bold">お客様</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 && (
                      <tr>
                        <td colSpan={4} className="px-3 py-6 text-center text-[var(--dim)]">
                          この期間のログはありません。
                        </td>
                      </tr>
                    )}
                    {rows.map((l) => {
                      const cat = auditCategory(l.action);
                      const name = l.patientId ? names.get(l.patientId) : undefined;
                      return (
                        <tr key={l.id} data-testid="log-row" className="border-t border-[var(--border)]">
                          <td className="whitespace-nowrap px-3 py-2">{formatAt(l.at)}</td>
                          <td className="px-3 py-2">{actorOf(l) || <span className="text-[var(--dim)]">（名前の記録なし）</span>}</td>
                          <td className="px-3 py-2" style={cat === "delete" ? { color: "#C1272D", fontWeight: 700 } : undefined}>
                            {auditLabel(l.action)}
                          </td>
                          <td className="px-3 py-2">
                            {!l.patientId ? (
                              <span className="text-[var(--dim)]">―</span>
                            ) : name ? (
                              <button
                                type="button"
                                className="text-left font-bold text-[var(--accent-strong)] underline-offset-2 hover:underline"
                                style={{ padding: 0, minHeight: 0, background: "none", border: 0 }}
                                onClick={() => onOpenCustomer(l.patientId!)}
                              >
                                {name} 様
                              </button>
                            ) : (
                              <span className="text-[var(--dim)]">（見られない、または削除されたお客様）</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
