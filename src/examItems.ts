// 肌・頭皮モード（試作）の、解析の項目と段階。
//
// 項目は 2026-11-29 にユーザーが了承したもの:
//   肌   … キメ（細かい〜粗い）、毛穴の目立ち、赤み、乾燥のサイン
//   頭皮 … 毛の本数、毛の太さ、太さのばらつき、頭皮の色
// 段階の言葉は見たままを言うだけにして、良し悪し・原因・病名は書かない。
// 段階のID（low／mid／high など）は記録に残す値。言葉を変えてもIDは変えない。

export type ExamGrade = { id: string; label: string };
export type ExamItem = { id: string; label: string; grades: ExamGrade[] };

/** 「評価できない」（ぼけている・反射がかかっているなど）。どの項目でも選べる。 */
export const NOT_EVALUABLE = "na";

const three = (low: string, mid: string, high: string): ExamGrade[] => [
  { id: "low", label: low },
  { id: "mid", label: mid },
  { id: "high", label: high },
];

export const skinItems: ExamItem[] = [
  { id: "texture", label: "キメ", grades: three("細かい", "ふつう", "粗い") },
  { id: "pores", label: "毛穴の目立ち", grades: three("目立たない", "やや目立つ", "目立つ") },
  { id: "redness", label: "赤み", grades: three("ない", "少しある", "ある") },
  { id: "dryness", label: "乾燥のサイン", grades: three("ない", "少しある", "ある") },
];

export const scalpItems: ExamItem[] = [
  { id: "hair_count", label: "毛の本数", grades: three("少ない", "ふつう", "多い") },
  { id: "hair_width", label: "毛の太さ", grades: three("細い", "ふつう", "太い") },
  { id: "hair_variation", label: "太さのばらつき", grades: three("少ない", "ややある", "大きい") },
  {
    id: "scalp_color",
    label: "頭皮の色",
    grades: [
      { id: "pale", label: "白っぽい" },
      { id: "yellow", label: "黄みがある" },
      { id: "red", label: "赤みがある" },
    ],
  },
];

export type SiteGrades = Record<string, string>;

/** その場所の項目が、すべて選ばれているか（「評価できない」も選んだうちに入る）。 */
export function siteComplete(items: ExamItem[], grades: SiteGrades | undefined): boolean {
  return items.every((item) => Boolean(grades?.[item.id]));
}

/** 選んだ項目の数（全部の場所の合計）。 */
export function gradedCount(items: ExamItem[], sites: string[], all: Record<string, SiteGrades>): number {
  let count = 0;
  for (const site of sites) for (const item of items) if (all[site]?.[item.id]) count++;
  return count;
}

/** 候補のうち、まだ選んでいない項目だけを入れる（人が選んだものは変えない）。 */
export function applyCandidates(grades: SiteGrades | undefined, candidates: Record<string, string>): SiteGrades {
  const out: SiteGrades = { ...(grades ?? {}) };
  for (const [item, grade] of Object.entries(candidates)) if (!out[item]) out[item] = grade;
  return out;
}
