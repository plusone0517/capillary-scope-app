// AIの当たり具合（2026-12-12、ユーザーの指示「解析精度を改善」）。
// 保存した記録で、AIの初めの判定をスタッフがどれだけそのまま使ったかを、解析の指示の版ごとに数える。
// スタッフの最終の判定を「正解」とみなした比べ方で、ほんとうの正しさ（専門家の判定との一致）ではない。
// 版を変えたあと、同じ数え方で前の版と比べて、良くなったかを確かめるためのもの。

import { aiGradesOf, gradeScore, scalpItems, skinItems, type ExamItem, type SiteGrades } from "./examItems";
import type { PatternReview } from "./patternReview";

/** 版の記録がない、2026-12-12 より前の記録。 */
export const LEGACY_VERSION = "前の版";

export type CapillaryAgreement = {
  model: string;
  version: string;
  /** AIを使って保存した記録の数。 */
  records: number;
  /** AIが選んだ形のうち、スタッフが残した割合（0〜1）。AIが何も選ばなかったときは null。 */
  keptRate: number | null;
  /** 保存した形のうち、AIが選んでいた割合（0〜1）。保存した形が無いときは null。 */
  coveredRate: number | null;
  /** 直しが1つもなかった記録の割合（0〜1）。 */
  unchangedRate: number;
  /** スタッフがよく外した形（多い順、最大3件）。 */
  topRemoved: { code: string; count: number }[];
  /** スタッフがよく足した形（多い順、最大3件）。 */
  topAdded: { code: string; count: number }[];
};

const top = (counts: Map<string, number>) =>
  [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([code, count]) => ({ code, count }));

/** 版の並び：新しい版が先、前の版は最後。 */
const byVersion = (a: string, b: string) =>
  a === LEGACY_VERSION ? 1 : b === LEGACY_VERSION ? -1 : b.localeCompare(a);

export function capillaryAgreement(reviews: PatternReview[]): CapillaryAgreement[] {
  const groups = new Map<string, { version: string; model: string; rs: PatternReview[] }>();
  for (const r of reviews) {
    if (!r?.aiApplied) continue;
    const version = typeof r.promptVersion === "string" && r.promptVersion || LEGACY_VERSION;
    const model = typeof r.model === "string" && r.model.trim() || "モデル記録なし";
    const key = JSON.stringify([version, model]);
    const group = groups.get(key) ?? { version, model, rs: [] as PatternReview[] };
    group.rs.push(r);
    groups.set(key, group);
  }
  return [...groups.values()]
    .sort((a, b) => a.version === b.version ? a.model.localeCompare(b.model) : byVersion(a.version, b.version))
    .map(({ version, model, rs }) => {
      let ai = 0;
      let kept = 0;
      let added = 0;
      let unchanged = 0;
      const removedCounts = new Map<string, number>();
      const addedCounts = new Map<string, number>();
      for (const r of rs) {
        ai += r.aiCodes.length;
        kept += r.kept.length;
        added += r.added.length;
        if (r.added.length === 0 && r.removed.length === 0) unchanged += 1;
        for (const c of r.removed) removedCounts.set(c, (removedCounts.get(c) ?? 0) + 1);
        for (const c of r.added) addedCounts.set(c, (addedCounts.get(c) ?? 0) + 1);
      }
      return {
        version,
        model,
        records: rs.length,
        keptRate: ai > 0 ? kept / ai : null,
        coveredRate: kept + added > 0 ? kept / (kept + added) : null,
        unchangedRate: unchanged / rs.length,
        topRemoved: top(removedCounts),
        topAdded: top(addedCounts),
      };
    });
}

/** 肌・頭皮の1か所の記録（AIの答えと、スタッフが保存した評価）。 */
export type SiteAgreementInput = {
  target: "skin" | "scalp";
  ai: { items?: { item: string; grade: string }[]; promptVersion?: string } | null;
  grades: SiteGrades;
};

export type SiteAgreement = {
  version: string;
  /** AIが段階を出して、スタッフも評価を保存した項目の数。 */
  pairs: number;
  /** そのうち、同じ段階だった割合（0〜1）。 */
  exactRate: number | null;
  /** A〜F の項目で、差が1段階以内だった割合（0〜1）。 */
  nearRate: number | null;
  /** 項目ごとの、同じ段階だった割合（比べた数が多い順）。 */
  byItem: { item: ExamItem; pairs: number; exactRate: number }[];
};

export function siteAgreement(sites: SiteAgreementInput[]): SiteAgreement[] {
  type Acc = { pairs: number; exact: number; scaled: number; near: number; items: Map<string, { item: ExamItem; pairs: number; exact: number }> };
  const groups = new Map<string, Acc>();
  for (const s of sites) {
    if (!s.ai) continue;
    const items = s.target === "skin" ? skinItems : scalpItems;
    const ai = aiGradesOf(items, s.ai.items);
    const v = s.ai.promptVersion || LEGACY_VERSION;
    const acc = groups.get(v) ?? { pairs: 0, exact: 0, scaled: 0, near: 0, items: new Map() };
    groups.set(v, acc);
    for (const item of items) {
      const a = ai[item.id];
      const staff = s.grades[item.id];
      if (!a || !staff || !item.grades.some((g) => g.id === staff)) continue;
      const same = a === staff;
      acc.pairs += 1;
      if (same) acc.exact += 1;
      const sa = gradeScore(item, a);
      const ss = gradeScore(item, staff);
      if (sa !== null && ss !== null) {
        acc.scaled += 1;
        if (Math.abs(sa - ss) <= 1) acc.near += 1;
      }
      const key = `${s.target}:${item.id}`;
      const it = acc.items.get(key) ?? { item, pairs: 0, exact: 0 };
      it.pairs += 1;
      if (same) it.exact += 1;
      acc.items.set(key, it);
    }
  }
  return [...groups.entries()]
    .sort(([a], [b]) => byVersion(a, b))
    .filter(([, acc]) => acc.pairs > 0)
    .map(([version, acc]) => ({
      version,
      pairs: acc.pairs,
      exactRate: acc.exact / acc.pairs,
      nearRate: acc.scaled > 0 ? acc.near / acc.scaled : null,
      byItem: [...acc.items.values()]
        .sort((a, b) => b.pairs - a.pairs)
        .map((x) => ({ item: x.item, pairs: x.pairs, exactRate: x.exact / x.pairs })),
    }));
}
