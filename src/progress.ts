// 経時観察（2026-12-12、ユーザーの指示「計時観察ができるように」）。
// 同じお客様の記録を古い順に並べて、回ごとの変化を見るためのまとめ。

import { patternNumberByCode } from "./patterns";
import { gradeScore, isScaled, scalpItems, skinItems, type ExamItem, type SiteGrades } from "./examItems";

/** 一度に並べる回の数（新しい方から）。 */
export const PROGRESS_VISITS = 8;

const ascending = <T extends { observedAt: string }>(rows: T[]) =>
  [...rows].sort((a, b) => a.observedAt.localeCompare(b.observedAt)).slice(-PROGRESS_VISITS);

export type CapillaryVisit = {
  id: string;
  observedAt: string;
  densityPerMm: number | null;
  patternCodes: string[];
  primaryImageUrl: string | null;
  loadPhoto?:()=>Promise<string|null>;
};

/**
 * 血管：回（古い順、新しい方から最大8回）と、どの回にどの形が出たか。
 * 形は、並べた回のどこかで一度でも出たものだけを、28種の番号順に。
 */
export function capillaryProgress(observations: CapillaryVisit[]) {
  const visits = ascending(observations);
  const codes = [...new Set(visits.flatMap((v) => v.patternCodes))].sort(
    (a, b) => (patternNumberByCode[a] ?? 99) - (patternNumberByCode[b] ?? 99),
  );
  return {
    visits,
    rows: codes.map((code) => ({ code, seen: visits.map((v) => v.patternCodes.includes(code)) })),
  };
}

export type SiteVisit = {
  id: string;
  target: "skin" | "scalp";
  observedAt: string;
  sites: { siteId: string; imageUrl: string; grades: SiteGrades }[];
};

/**
 * 肌・頭皮：その対象の回（古い順、最大8回）と、A〜F の項目ごとの、回ごとの平均の点（1〜6、評価が無ければ null）。
 * 場所をまたいだ平均（評価した場所だけ）。回によって撮った場所が違うことがある。
 */
export function siteProgress(exams: SiteVisit[], target: "skin" | "scalp") {
  const visits = ascending(exams.filter((e) => e.target === target));
  const items: ExamItem[] = (target === "skin" ? skinItems : scalpItems).filter(isScaled);
  return {
    visits,
    rows: items.map((item) => ({
      item,
      scores: visits.map((v) => {
        const s = v.sites.map((x) => gradeScore(item, x.grades[item.id])).filter((n): n is number => n !== null);
        return s.length ? s.reduce((a, b) => a + b, 0) / s.length : null;
      }),
    })),
  };
}

/** 初めの回と最後の回の差（点。評価が両方にあるときだけ）。 */
export function scoreChange(scores: (number | null)[]): number | null {
  const known = scores.filter((n): n is number => n !== null);
  if (known.length < 2) return null;
  return known[known.length - 1]! - known[0]!;
}
