// 顧客台帳の、顧客ごとの来店のまとめ（2026-11-29、ユーザーの指示「管理画面をしっかり。サロンも顧客管理システムとして使う」）。
// 血管の観察と、肌・頭皮の記録を合わせて数える。同じ日の記録は1回の来店として数える。

export type VisitTarget = "capillary" | "skin" | "scalp";

export type VisitEvent = { patientId: string; at: string; target: VisitTarget };

export type CustomerVisitSummary = {
  /** 来店の回数（記録のあった日の数）。 */
  visitCount: number;
  /** 最初と最後の来店日（YYYY-MM-DD、日本の日付）。 */
  firstVisit: string;
  lastVisit: string;
  /** 対象ごとの記録の件数。 */
  counts: Record<VisitTarget, number>;
};

/** ISO の日時を、日本の日付（YYYY-MM-DD）にする。 */
export function japanDate(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso.slice(0, 10);
  return new Date(t + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

export function summarizeVisits(events: VisitEvent[]): Record<string, CustomerVisitSummary> {
  const out: Record<string, CustomerVisitSummary & { days: Set<string> }> = {};
  for (const e of events) {
    const day = japanDate(e.at);
    const cur =
      out[e.patientId] ??
      (out[e.patientId] = {
        visitCount: 0,
        firstVisit: day,
        lastVisit: day,
        counts: { capillary: 0, skin: 0, scalp: 0 },
        days: new Set<string>(),
      });
    cur.days.add(day);
    cur.counts[e.target] += 1;
    if (day < cur.firstVisit) cur.firstVisit = day;
    if (day > cur.lastVisit) cur.lastVisit = day;
  }
  const result: Record<string, CustomerVisitSummary> = {};
  for (const [id, v] of Object.entries(out)) {
    result[id] = { visitCount: v.days.size, firstVisit: v.firstVisit, lastVisit: v.lastVisit, counts: v.counts };
  }
  return result;
}

/** 最後の来店から何日たったか（today は YYYY-MM-DD）。 */
export function daysSince(lastVisit: string, today: string): number {
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${lastVisit}T00:00:00Z`)) / 86400000);
}
