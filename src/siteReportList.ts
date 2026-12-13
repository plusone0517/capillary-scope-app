// 肌・頭皮の「一覧」の並べ方（2026-12-13）。
//
// 肌・頭皮の記録は、お客様ごとに引く API（api.listSiteExams）しかないため、
// 一覧は「その対象の記録があるお客様」を来店のまとめ（api.listCustomerVisits）で
// 絞ってから、お客様ごとに記録を集める。ここは、その絞り込みと並べ替えだけを
// 切り出したもの（画面は CapillaryApp.tsx の SiteReportListScreen）。
// お名前の出し方は血管の一覧と同じ：開いただけでは並べず、検索したときと
// 「最近の観察を表示する」を押したときだけ出す。

import type { SiteExamRecord } from "./api";
import type { CustomerRecord } from "./customer";
import type { CustomerVisitSummary } from "./visits";

export type SiteListTarget = "skin" | "scalp";

/** 一覧で記録を集めるお客様の上限（お客様ごとの読み込みが重くならないように）。 */
export const SITE_LIST_CUSTOMER_LIMIT = 30;
/** 一覧に出すレポートの上限（血管の一覧と同じ 100 件）。 */
export const SITE_LIST_REPORT_LIMIT = 100;

/**
 * 記録を集めるお客様を選ぶ。その対象の記録がある方だけを、
 * 最後の来店が新しい順に並べて上限まで返す。
 */
export function pickSiteListCustomers(
  customers: CustomerRecord[],
  visits: Record<string, CustomerVisitSummary>,
  target: SiteListTarget,
  limit: number = SITE_LIST_CUSTOMER_LIMIT,
): CustomerRecord[] {
  return customers
    .filter((c) => (visits[c.id]?.counts[target] ?? 0) > 0)
    .sort((a, b) => {
      const byVisit = (visits[b.id]?.lastVisit ?? "").localeCompare(visits[a.id]?.lastVisit ?? "");
      return byVisit !== 0 ? byVisit : a.displayName.localeCompare(b.displayName, "ja");
    })
    .slice(0, limit);
}

export type SiteReportRow = { customer: CustomerRecord; exam: SiteExamRecord };

/** お客様ごとに集めた記録を、観察日時が新しい順の1つの一覧にする。 */
export function siteReportRows(
  groups: { customer: CustomerRecord; exams: SiteExamRecord[] }[],
  limit: number = SITE_LIST_REPORT_LIMIT,
): SiteReportRow[] {
  return groups
    .flatMap(({ customer, exams }) => exams.map((exam) => ({ customer, exam })))
    .sort((a, b) => b.exam.observedAt.localeCompare(a.exam.observedAt))
    .slice(0, limit);
}
