// 肌・頭皮の観察（試作）の、前回との比較。
// 事実だけを並べる（どの項目が、前回の段階から今回の段階へ変わったか）。良し悪しは書かない。

import { NOT_EVALUABLE, type ExamItem, type SiteGrades } from "./examItems";
import type { GuideSite } from "./skinSites";

export type SiteChange = { itemLabel: string; before: string; after: string };

export type SiteComparison = {
  site: GuideSite;
  /** 段階が変わった項目。 */
  changes: SiteChange[];
  /** 前回も今回も評価していて、段階が同じだった項目の数。 */
  sameCount: number;
};

const label = (item: ExamItem, grade: string) => item.grades.find((g) => g.id === grade)?.label ?? grade;
const evaluated = (grade: string | undefined): grade is string => Boolean(grade) && grade !== NOT_EVALUABLE;

/** 場所ごとに、前回と今回の段階を比べる。前回か今回のどちらかで評価していない項目は、比べない。 */
export function compareSites(args: {
  sites: GuideSite[];
  items: ExamItem[];
  before: Record<string, SiteGrades>;
  after: Record<string, SiteGrades>;
}): SiteComparison[] {
  return args.sites.map((site) => {
    const changes: SiteChange[] = [];
    let sameCount = 0;
    for (const item of args.items) {
      const b = args.before[site.id]?.[item.id];
      const a = args.after[site.id]?.[item.id];
      if (!evaluated(b) || !evaluated(a)) continue;
      if (a === b) sameCount++;
      else changes.push({ itemLabel: item.label, before: label(item, b), after: label(item, a) });
    }
    return { site, changes, sameCount };
  });
}
