// 肌・頭皮モード（試作）の、解析の項目と段階。
//
// 項目は 2026-11-29 にユーザーが了承したもの:
//   肌   … キメ（細かい〜粗い）、毛穴の目立ち、赤み、乾燥のサイン
//   頭皮 … 毛の本数、毛の太さ、太さのばらつき、頭皮の色
// 評価は A〜F の6段階（2026-11-29、ユーザーの指示「Fまでの6段階で進めて」。その前は3段階）。
// A がいちばん上。段階ごとに、見え方の言葉を決めてある。原因・病名は書かない。
// 頭皮の色だけは、順番を付けにくいので、色の種類を選ぶ（A〜F にしない）。
// 段階のID（a〜f、pale など）は記録に残す値。言葉を変えてもIDは変えない。

/** letter は A〜F の評価の文字（6段階の項目だけ）。label は、その段階の見え方の言葉。 */
export type ExamGrade = { id: string; label: string; letter?: string };
export type ExamItem = { id: string; label: string; grades: ExamGrade[] };

/** 「評価できない」（ぼけている・反射がかかっているなど）。どの項目でも選べる。 */
export const NOT_EVALUABLE = "na";

/** 6段階の評価のID（A がいちばん上）。 */
export const GRADE_IDS = ["a", "b", "c", "d", "e", "f"] as const;

const six = (...labels: [string, string, string, string, string, string]): ExamGrade[] =>
  GRADE_IDS.map((id, i) => ({ id, letter: id.toUpperCase(), label: labels[i]! }));

export const skinItems: ExamItem[] = [
  { id: "texture", label: "キメ", grades: six("とても細かい", "細かい", "ふつう", "やや粗い", "粗い", "とても粗い") },
  {
    id: "pores",
    label: "毛穴の目立ち",
    grades: six("ほとんど見えない", "目立たない", "少し見える", "やや目立つ", "目立つ", "全体に開いている"),
  },
  { id: "redness", label: "赤み", grades: six("ない", "ほとんどない", "ごくわずか", "少しある", "ある", "広くある") },
  {
    id: "dryness",
    label: "乾燥のサイン",
    grades: six("ない", "ほとんどない", "ごくわずか", "少しある", "ある", "広くある"),
  },
];

export const scalpItems: ExamItem[] = [
  {
    id: "hair_count",
    label: "毛の本数",
    grades: six("とても多い", "多い", "ふつう", "やや少ない", "少ない", "とても少ない"),
  },
  { id: "hair_width", label: "毛の太さ", grades: six("とても太い", "太い", "ふつう", "やや細い", "細い", "とても細い") },
  {
    id: "hair_variation",
    label: "太さのばらつき",
    grades: six("そろっている", "ほぼそろっている", "わずかにある", "ややある", "ある", "大きい"),
  },
  {
    // 頭皮の色は順番を付けにくいので、A〜F にしない（色の種類を選ぶ）。
    id: "scalp_color",
    label: "頭皮の色",
    grades: [
      { id: "pale", label: "白っぽい" },
      { id: "yellow", label: "黄みがある" },
      { id: "red", label: "赤みがある" },
    ],
  },
];

/** A〜F で評価する項目か。 */
export const isScaled = (item: ExamItem): boolean => item.grades.some((g) => g.letter);

/** A=6 … F=1。A〜F でない段階・評価できない・未選択は null。 */
export function gradeScore(item: ExamItem, gradeId: string | undefined): number | null {
  if (!isScaled(item) || !gradeId) return null;
  const i = (GRADE_IDS as readonly string[]).indexOf(gradeId);
  return i < 0 ? null : 6 - i;
}

/** 点（1〜6）から評価の文字へ（平均は四捨五入）。 */
export function scoreLetter(score: number): string {
  const n = Math.min(6, Math.max(1, Math.round(score)));
  return GRADE_IDS[6 - n]!.toUpperCase();
}

/** 画面・表・比較での言い方。「D（やや目立つ）」。A〜F でない項目は言葉だけ。 */
export function gradeText(item: ExamItem, gradeId: string): string {
  const g = item.grades.find((x) => x.id === gradeId);
  if (!g) return gradeId;
  return g.letter ? `${g.letter}（${g.label}）` : g.label;
}

// 3段階だったころの記録（low／mid／high）を、6段階に読み替える。
const LEGACY_GOOD_LOW: Record<string, string> = { low: "b", mid: "d", high: "e" };
const LEGACY_GOOD_HIGH: Record<string, string> = { low: "e", mid: "c", high: "b" };
const LEGACY: Record<string, Record<string, string>> = {
  texture: { low: "b", mid: "c", high: "e" },
  pores: LEGACY_GOOD_LOW,
  redness: LEGACY_GOOD_LOW,
  dryness: LEGACY_GOOD_LOW,
  hair_count: LEGACY_GOOD_HIGH,
  hair_width: LEGACY_GOOD_HIGH,
  hair_variation: LEGACY_GOOD_LOW,
};

/** 保存してある段階を、いまのIDにそろえる（3段階のころの記録を読むため）。 */
export function normalizeGrades(grades: SiteGrades | undefined): SiteGrades {
  const out: SiteGrades = {};
  for (const [item, grade] of Object.entries(grades ?? {})) out[item] = LEGACY[item]?.[grade] ?? grade;
  return out;
}

/** 項目ごとの、場所をまたいだ平均の点（評価した場所だけ）。1か所も評価していなければ null。 */
export function itemAverages(
  items: ExamItem[],
  sites: string[],
  all: Record<string, SiteGrades>,
): { item: ExamItem; score: number | null }[] {
  return items.filter(isScaled).map((item) => {
    const scores = sites.map((s) => gradeScore(item, all[s]?.[item.id])).filter((n): n is number => n !== null);
    return { item, score: scores.length ? scores.reduce((x, y) => x + y, 0) / scores.length : null };
  });
}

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

/**
 * 前回の平均（今回と同じ場所どうしで比べるためのもの）。
 * その項目を今回評価した場所が、前回もすべて評価してあるときだけ出す（場所がそろわないときは null）。
 */
export function pairedPreviousAverages(
  items: ExamItem[],
  sites: string[],
  now: Record<string, SiteGrades>,
  before: Record<string, SiteGrades>,
): (number | null)[] {
  return items.filter(isScaled).map((item) => {
    const scored = sites.filter((s) => gradeScore(item, now[s]?.[item.id]) !== null);
    if (scored.length === 0) return null;
    const prev = scored.map((s) => gradeScore(item, before[s]?.[item.id]));
    if (prev.some((n) => n === null)) return null;
    return (prev as number[]).reduce((x, y) => x + y, 0) / prev.length;
  });
}

/*
 * AIの判定を、初めの評価として入れる（2026-11-29、ユーザーの指示「初見はAIで判定、人間が差分だけ修正。主観が入らないように」）。
 * 肌・頭皮だけ。血管の28種の候補は、これまでどおり選んだ状態にしない。
 */

/** AIの答えのうち、項目と段階が分かっているもの（「判断できない」と、知らないIDは除く）。 */
export function aiGradesOf(
  items: ExamItem[],
  aiItems: { item: string; grade: string }[] | undefined | null,
): SiteGrades {
  const out: SiteGrades = {};
  for (const x of aiItems ?? []) {
    const item = items.find((i) => i.id === x.item);
    if (item && x.grade !== NOT_EVALUABLE && item.grades.some((g) => g.id === x.grade)) out[item.id] = x.grade;
  }
  return out;
}

export type GradeSource = "ai" | "corrected" | "staff";

/**
 * その項目の評価が、どこから来たか。
 * ai＝AIの判定のまま／corrected＝AIの判定をスタッフが直した／staff＝AIが判定しなかった項目をスタッフが選んだ。
 * 選んでいない項目は null。
 */
export function gradeSource(itemId: string, grades: SiteGrades | undefined, ai: SiteGrades): GradeSource | null {
  const value = grades?.[itemId];
  if (!value) return null;
  if (!ai[itemId]) return "staff";
  return ai[itemId] === value ? "ai" : "corrected";
}

/** 記録に残す、評価の出どころのまとめ（スタッフが直した項目と、スタッフだけで選んだ項目）。 */
export function reviewOf(items: ExamItem[], grades: SiteGrades | undefined, ai: SiteGrades) {
  const corrected: { item: string; ai: string; staff: string }[] = [];
  const staffOnly: string[] = [];
  for (const item of items) {
    const source = gradeSource(item.id, grades, ai);
    if (source === "corrected") corrected.push({ item: item.id, ai: ai[item.id]!, staff: grades![item.id]! });
    if (source === "staff") staffOnly.push(item.id);
  }
  return { aiApplied: Object.keys(ai).length > 0, corrected, staffOnly };
}
