// 顧客台帳（管理の画面のいちばん上のタブ。2026-11-29、ユーザーの指示「管理画面をしっかり。サロンも顧客管理システムとして使う」）。
// 顧客ごとに、最終来店・来店回数・記録の種類・連絡先を一覧にする。押すとその方の画面が開く。
// 顧客の名前は、探したときか「全員を表示する」を押したときだけ出す（開いただけで名前を並べない決まり）。

import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api, describeFirebaseError } from "./api";
import { formatPhone, type CustomerRecord } from "./customer";
import { daysSince, japanDate, type CustomerVisitSummary } from "./visits";

type Sort = "last" | "name" | "count";
type Filter = "all" | "away" | "none";

/** しばらく来ていない方：最後の来店から何日以上か。 */
export const AWAY_DAYS = 90;

const button =
  "min-h-11 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-4 text-base text-[var(--text)]";
const buttonOn = "min-h-11 rounded-[var(--radius)] bg-[var(--heading)] px-4 text-base font-bold text-white";

export function CustomerLedger({
  onOpen,
  onRegister,
}: {
  onOpen: (customerId: string) => void;
  onRegister: () => void;
}) {
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [sort, setSort] = useState<Sort>("last");
  const [filter, setFilter] = useState<Filter>("all");
  const listing = search.trim() !== "" || showAll;
  const customers = useQuery({
    queryKey: ["customers", search],
    queryFn: () => api.listCustomers({ search }),
    enabled: listing,
  });
  const visits = useQuery({
    queryKey: ["customerVisits"],
    queryFn: () => api.listCustomerVisits(),
    enabled: listing,
  });
  const today = japanDate(new Date().toISOString());

  const rows = useMemo(() => {
    const v = visits.data?.visits ?? {};
    let list = (customers.data?.customers ?? []).map((c) => ({ c, v: v[c.id] as CustomerVisitSummary | undefined }));
    if (filter === "away") list = list.filter((r) => r.v && daysSince(r.v.lastVisit, today) >= AWAY_DAYS);
    if (filter === "none") list = list.filter((r) => !r.v);
    const nameKey = (c: CustomerRecord) => c.nameKana ?? c.displayName;
    list.sort((a, b) => {
      if (sort === "name") return nameKey(a.c).localeCompare(nameKey(b.c), "ja");
      if (sort === "count") return (b.v?.visitCount ?? 0) - (a.v?.visitCount ?? 0);
      return (b.v?.lastVisit ?? "").localeCompare(a.v?.lastVisit ?? "");
    });
    return list;
  }, [customers.data, visits.data, filter, sort, today]);

  const total = customers.data?.customers.length ?? 0;
  const awayCount = (customers.data?.customers ?? []).filter((c) => {
    const v = visits.data?.visits[c.id];
    return v && daysSince(v.lastVisit, today) >= AWAY_DAYS;
  }).length;

  return (
    <section aria-label="お客様台帳" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-[var(--heading)]">お客様台帳</h2>
        <button
          type="button"
          onClick={onRegister}
          className="min-h-12 rounded-[var(--radius)] bg-[var(--accent)] px-5 text-base font-bold text-white"
        >
          お客様を登録する
        </button>
      </div>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(input);
        }}
      >
        <label className="flex min-w-0 flex-col gap-1 text-base font-medium text-[var(--text)]" style={{ flex: "1 1 280px" }}>
          お名前・ふりがな・会員番号・電話番号・メールで探す
          <input
            aria-label="お客様台帳を探す"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className="min-h-12 w-full rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-lg text-[var(--text)]"
          />
        </label>
        <button type="submit" className={buttonOn}>
          探す
        </button>
        <button
          type="button"
          className={button}
          onClick={() => {
            setInput("");
            setSearch("");
            setShowAll((v) => !v);
          }}
        >
          {showAll && !search ? "一覧を閉じる" : "全員を表示する"}
        </button>
      </form>

      {!listing && (
        <p className="rounded-[var(--radius)] bg-[var(--paper)] p-4 text-base leading-relaxed text-[var(--dim)]">
          お客様と一緒に画面を見ることがあるため、開いただけでは名前を出していません。探すか「全員を表示する」を押してください。
        </p>
      )}

      {listing && (
        <>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="絞り込みと並べ替え">
            <span className="text-base text-[var(--dim)]">表示：</span>
            <button type="button" className={filter === "all" ? buttonOn : button} aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
              すべて（{total}人）
            </button>
            <button type="button" className={filter === "away" ? buttonOn : button} aria-pressed={filter === "away"} onClick={() => setFilter("away")}>
              {AWAY_DAYS}日以上来ていない方（{awayCount}人）
            </button>
            <button type="button" className={filter === "none" ? buttonOn : button} aria-pressed={filter === "none"} onClick={() => setFilter("none")}>
              記録がまだ無い方
            </button>
            <span className="ml-2 text-base text-[var(--dim)]">並べ方：</span>
            <select
              aria-label="並べ方"
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              className="min-h-11 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-base text-[var(--text)]"
              style={{ width: "auto" }}
            >
              <option value="last">最終来店が新しい順</option>
              <option value="count">来店回数が多い順</option>
              <option value="name">ふりがな順</option>
            </select>
          </div>

          {(customers.error || visits.error) && (
            <p role="alert" className="text-base font-bold" style={{ color: "#C1272D" }}>
              {describeFirebaseError(customers.error ?? visits.error)}
            </p>
          )}
          {(customers.isLoading || visits.isLoading) && <p className="text-base text-[var(--dim)]">読み込んでいます…</p>}

          {customers.data && visits.data && (
            <div className="overflow-x-auto rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
              <table data-testid="ledger-table" className="w-full text-base" style={{ borderCollapse: "collapse", minWidth: 760 }}>
                <thead>
                  <tr className="bg-[var(--paper)] text-left text-sm text-[var(--dim)]">
                    <th className="px-3 py-2 font-bold">お名前</th>
                    <th className="px-3 py-2 font-bold">最終来店</th>
                    <th className="px-3 py-2 font-bold">来店</th>
                    <th className="px-3 py-2 font-bold">記録</th>
                    <th className="px-3 py-2 font-bold">電話番号</th>
                    <th className="px-3 py-2 font-bold">会員番号</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-3 py-6 text-center text-[var(--dim)]">
                        当てはまる方はいません。
                      </td>
                    </tr>
                  )}
                  {rows.map(({ c, v }) => {
                    const days = v ? daysSince(v.lastVisit, today) : null;
                    return (
                      <tr
                        key={c.id}
                        data-testid="ledger-row"
                        className="cursor-pointer border-t border-[var(--border)] hover:bg-[var(--accent-bg)]"
                        onClick={() => onOpen(c.id)}
                      >
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            className="text-left font-bold text-[var(--accent-strong)] underline-offset-2 hover:underline"
                            style={{ padding: 0, minHeight: 0, background: "none", border: 0 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpen(c.id);
                            }}
                          >
                            {c.displayName} 様
                          </button>
                          {c.nameKana && <div className="text-sm text-[var(--dim)]">{c.nameKana}</div>}
                        </td>
                        <td className="px-3 py-2">
                          {v ? (
                            <>
                              {v.lastVisit.replace(/-/g, "/")}
                              <div className="text-sm" style={{ color: days !== null && days >= AWAY_DAYS ? "#C1272D" : "var(--dim)" }}>
                                {days}日前
                              </div>
                            </>
                          ) : (
                            <span className="text-[var(--dim)]">―</span>
                          )}
                        </td>
                        <td className="px-3 py-2">{v ? `${v.visitCount}回` : "0回"}</td>
                        <td className="px-3 py-2">
                          <span className="flex flex-wrap gap-1">
                            {v && v.counts.capillary > 0 && <Tag>血管 {v.counts.capillary}</Tag>}
                            {v && v.counts.skin > 0 && <Tag>肌 {v.counts.skin}</Tag>}
                            {v && v.counts.scalp > 0 && <Tag>頭皮 {v.counts.scalp}</Tag>}
                          </span>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{c.phone ? formatPhone(c.phone) : <span className="text-[var(--dim)]">―</span>}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{c.memberNumber ?? <span className="text-[var(--dim)]">―</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Tag({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-full bg-[var(--accent-bg)] px-2 py-0.5 text-sm font-bold text-[var(--accent-strong)]">{children}</span>
  );
}
