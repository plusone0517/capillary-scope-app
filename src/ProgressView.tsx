// 経過（経時観察）。お客様の画面で、同じお客様の記録を古い順に並べて、回ごとの変化を見る。
// 血管：画像の並び・本数の推移・形の出方。肌・頭皮：画像の並び・項目ごとの評価の並び。
// まとめ方は progress.ts。

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, type ObservationListItem } from "./api";
import { scoreLetter } from "./examItems";
import { capillaryPatternByCode, patternNumberByCode } from "./patterns";
import { capillaryProgress, scoreChange, siteProgress } from "./progress";
import { TrendChart } from "./TrendChart";
import { japanDate } from "./visits";

type Tab = "capillary" | "skin" | "scalp";
const TAB_LABEL: Record<Tab, string> = { capillary: "血管", skin: "肌", scalp: "頭皮" };

const shortDate = (iso: string) => {
  const [y, m, d] = japanDate(iso).split("-");
  return `${y!.slice(2)}/${Number(m)}/${Number(d)}`;
};

const th = "px-2 py-1 text-sm font-medium text-[var(--dim)] whitespace-nowrap";
const td = "px-2 py-1 text-center text-base tabular-nums";

function ImageStrip({
  visits,
  onOpen,
  caption,
}: {
  visits: { id: string; observedAt: string; imageUrl: string | null }[];
  onOpen?: (id: string) => void;
  caption?: (id: string) => string | null;
}) {
  return (
    <ul aria-label="画像の並び" className="flex gap-2 overflow-x-auto pb-1">
      {visits.map((v, i) => {
        const body = (
          <>
            {v.imageUrl ? (
              <img src={v.imageUrl} alt={`${shortDate(v.observedAt)} の画像`} className="h-24 w-32 rounded-[var(--radius)] object-cover" />
            ) : (
              <span className="flex h-24 w-32 items-center justify-center rounded-[var(--radius)] bg-[var(--paper)] text-sm text-[var(--dim)]">
                画像なし
              </span>
            )}
            <span className={`text-sm ${i === visits.length - 1 ? "font-bold text-[var(--heading)]" : "text-[var(--dim)]"}`}>
              {shortDate(v.observedAt)}
              {caption?.(v.id) ? `　${caption(v.id)}` : ""}
            </span>
          </>
        );
        return (
          <li key={v.id} className="shrink-0">
            {onOpen ? (
              <button type="button" onClick={() => onOpen(v.id)} className="flex min-h-11 flex-col items-start gap-1">
                {body}
              </button>
            ) : (
              <div className="flex flex-col items-start gap-1">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function CapillaryProgress({ observations, onOpen }: { observations: ObservationListItem[]; onOpen: (id: string) => void }) {
  const p = capillaryProgress(observations);
  const density = new Map(p.visits.map((v) => [v.id, v.densityPerMm]));
  return (
    <div className="flex flex-col gap-3">
      <ImageStrip
        visits={p.visits.map((v) => ({ id: v.id, observedAt: v.observedAt, imageUrl: v.primaryImageUrl }))}
        onOpen={onOpen}
        caption={(id) => (density.get(id) != null ? `${density.get(id)}本/mm` : null)}
      />
      <TrendChart
        rows={observations.map((o) => ({ id: o.id, observedAt: o.observedAt, value: o.densityPerMm }))}
        onOpen={onOpen}
      />
      {p.rows.length > 0 && (
        <div className="overflow-x-auto">
          <table data-testid="progress-patterns" className="border-collapse">
            <caption className="text-left text-base font-bold text-[var(--heading)]">形の出方</caption>
            <thead>
              <tr>
                <th className={`${th} text-left`} />
                {p.visits.map((v) => (
                  <th key={v.id} className={th}>{shortDate(v.observedAt)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {p.rows.map((r) => {
                const pattern = capillaryPatternByCode[r.code];
                return (
                  <tr key={r.code} className="border-t border-[var(--border)]">
                    <th scope="row" className="px-2 py-1 text-left text-base font-normal text-[var(--text)] whitespace-nowrap">
                      No.{patternNumberByCode[r.code] ?? "―"} {pattern?.name ?? r.code}
                    </th>
                    {r.seen.map((seen, i) => (
                      <td
                        key={p.visits[i]!.id}
                        className={td}
                        style={{ color: pattern?.clinical ? "var(--alert)" : "var(--accent)" }}
                        aria-label={seen ? "あり" : "なし"}
                      >
                        {seen ? "●" : <span className="text-[var(--border-strong)]">・</span>}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function SiteProgressTable({ customerId, target }: { customerId: string; target: "skin" | "scalp" }) {
  const list = useQuery({ queryKey: ["siteExams", customerId], queryFn: () => api.listSiteExams({ customerId }) });
  const p = siteProgress(list.data?.exams ?? [], target);
  return (
    <div className="flex flex-col gap-3">
      <ImageStrip visits={p.visits.map((v) => ({ id: v.id, observedAt: v.observedAt, imageUrl: v.sites[0]?.imageUrl || null }))} />
      <div className="overflow-x-auto">
        <table data-testid="progress-site" className="border-collapse">
          <thead>
            <tr>
              <th className={`${th} text-left`} />
              {p.visits.map((v) => (
                <th key={v.id} className={th}>{shortDate(v.observedAt)}</th>
              ))}
              {p.visits.length >= 2 && <th className={th}>変化</th>}
            </tr>
          </thead>
          <tbody>
            {p.rows.map((r) => {
              const change = scoreChange(r.scores);
              return (
                <tr key={r.item.id} className="border-t border-[var(--border)]">
                  <th scope="row" className="px-2 py-1 text-left text-base font-normal text-[var(--text)] whitespace-nowrap">
                    {r.item.label.replace(/（.*）/, "")}
                  </th>
                  {r.scores.map((s, i) => (
                    <td key={p.visits[i]!.id} className={`${td} font-bold text-[var(--heading)]`}>
                      {s === null ? "―" : scoreLetter(s)}
                    </td>
                  ))}
                  {p.visits.length >= 2 && (
                    <td className={`${td} text-[var(--dim)]`}>
                      {change === null ? "―" : change === 0 ? "同じ" : change > 0 ? `${Math.round(change)}段上` : `${Math.round(-change)}段下`}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ProgressView({
  customerId,
  observations,
  onOpenReport,
}: {
  customerId: string;
  observations: ObservationListItem[];
  onOpenReport: (id: string) => void;
}) {
  const sites = useQuery({ queryKey: ["siteExams", customerId], queryFn: () => api.listSiteExams({ customerId }) });
  const exams = sites.data?.exams ?? [];
  const tabs: Tab[] = [
    ...(observations.length > 0 ? (["capillary"] as const) : []),
    ...(exams.some((e) => e.target === "skin") ? (["skin"] as const) : []),
    ...(exams.some((e) => e.target === "scalp") ? (["scalp"] as const) : []),
  ];
  const [picked, setPicked] = useState<Tab | null>(null);
  const tab = picked && tabs.includes(picked) ? picked : tabs[0];
  if (!tab) return null;
  return (
    <section
      aria-label="経過"
      data-testid="progress"
      className="flex flex-col gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 shadow-[var(--shadow-card)]"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-bold text-[var(--heading)]">経過</h2>
        {tabs.length > 1 && (
          <div role="tablist" aria-label="経過の対象" className="nav-group">
            {tabs.map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                data-on={tab === t}
                data-tone="navy"
                className="nav-btn"
                onClick={() => setPicked(t)}
              >
                {TAB_LABEL[t]}
              </button>
            ))}
          </div>
        )}
      </div>
      {tab === "capillary" ? (
        <CapillaryProgress observations={observations} onOpen={onOpenReport} />
      ) : (
        <SiteProgressTable customerId={customerId} target={tab} />
      )}
    </section>
  );
}
