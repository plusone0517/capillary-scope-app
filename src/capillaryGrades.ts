// 血管のレポートの「今回の評価」（A〜F の6段階）。肌・頭皮の評価と同じ見せ方にそろえる
// （2026-12-12、ユーザーの指示「ユーザーにみせるレポートだよ評価AからFでやろうよ」「三つともにいれる」
// 「本数にも付ける」）。点は A=6 … F=1（examItems の scoreLetter と同じ）。
// 保存はしない。表示のたびに、保存してある形・臨床フラグ・本数から出す（区切りを直せば、過去の回も
// 新しい区切りで出る）。区切りを変えたら CAPILLARY_GRADE_VERSION を上げる。
//
// ■ 形の整い（アプリ独自の区切り。研究で確かめた段階ではない）
//   A：No.1 正常だけ
//   B：健康な方にも多い形だけ（No.15 蛇行、No.21 交差型。EULAR の合意で「通常」に入る形
//      ＝ヘアピン・蛇行・1〜2回の交差。正常と一緒でもよい）
//   C／D／E：継続観察の形（上の2つ以外の watch の形）が1種／2種／3種以上
//   F：医療機関で確かめたい形（consult の形：No.10・12・13・14・26）があるか、臨床フラグが立っている
//
// ■ 本数（1mmあたり）（仮の区切り。2026-12-12 に次の資料で確かめて決めた）
//   - 7本/mm 以上＝強皮症のパターンではない側、3本/mm 以下（形の異常などと合わせて）＝強皮症のパターン
//     （Smith ほか 2019 の Fast Track。Gracia Tello ほか 2024、Rheumatology 63:3315 の本文で確認。
//     EULAR の合意の本文は直接開けていない）。
//   - 健康な150人を USB のダーモスコープで数えた値は平均 6.68 本/mm、4.75〜9.25 本/mm
//     （Gorasiya ほか 2022、Indian Dermatol Online J 13:600。本文で確認）。
//   - このスコープでの値はまだ集まっていない。機器・数え方で値が大きく違うので、値が集まったら見直す。
//   A：8.0以上／B：7.0〜7.9／C：6.0〜6.9／D：5.0〜5.9／E：3.1〜4.9／F：3.0以下

import { shapeGuideByCode } from "./reportGuide";
import { capillaryPatternByCode } from "./patterns";
import { scoreLetter } from "./examItems";

export const CAPILLARY_GRADE_VERSION = "cap-grade-2026-12-23a";

/** 健康な方にも多い形（B に入る形）。 */
export const COMMON_HEALTHY_SHAPES = ["tortuous", "crossing"] as const;

export type CapillaryGrade = {
  /** A=6 … F=1。評価できないときは null。 */
  score: number | null;
  /** 評価の文字の横に添える言葉。 */
  detail: string;
};

export const SHAPE_GRADE_TEXT: Record<string, string> = {
  A: "まっすぐに折り返す形がそろっています",
  B: "曲がりや交差が見られます",
  C: "継続して見たい形が1種",
  D: "継続して見たい形が2種",
  E: "継続して見たい形が3種以上",
  F: "医療機関で確かめたい形がある",
};

/** 形の整い。形の記録が無く、臨床フラグも無いときは null。 */
export function shapeGrade(patterns: string[], flagCount: number): CapillaryGrade {
  const known = patterns.filter((code) => shapeGuideByCode[code]);
  const consult = known.some((code) => shapeGuideByCode[code]!.level === "consult");
  if (consult || flagCount > 0) return { score: 1, detail: SHAPE_GRADE_TEXT.F! };
  if (known.length === 0) return { score: null, detail: "形の記録なし" };
  const watch = known.filter(
    (code) =>
      shapeGuideByCode[code]!.level === "watch" &&
      !(COMMON_HEALTHY_SHAPES as readonly string[]).includes(code),
  );
  const score =
    watch.length === 0 ? (known.every((c) => c === "normal") ? 6 : 5) : watch.length === 1 ? 4 : watch.length === 2 ? 3 : 2;
  // 健康な方にも多い形があるのに C〜E のときは、数に入れていないことを添える（見られた形の数と合わないように見えるため。
  // 2026-12-12、本物のAIの試験で「3つの形なのに2種」と読める文が出た）。
  const common = known.filter((code) => (COMMON_HEALTHY_SHAPES as readonly string[]).includes(code));
  const note =
    watch.length > 0 && common.length > 0
      ? `（${common.map((c) => capillaryPatternByCode[c]?.name ?? c).join("・")}はこの種類数に含めません）`
      : "";
  if (score === 5) {
    const curve=known.includes("tortuous"), crossed=known.includes("crossing");
    return { score, detail:curve && crossed ? "ゆるやかに曲がる部分と、交差して見える部分があります" :
      curve ? "血管がゆるやかに曲がっています" : "血管が交差して見える部分があります" };
  }
  return { score, detail: SHAPE_GRADE_TEXT[scoreLetter(score)]! + note };
}

/** 本数の区切り（下限。上から順に見る）。 */
export const DENSITY_BANDS: { min: number; score: number; text: string }[] = [
  { min: 8, score: 6, text: "8本以上" },
  { min: 7, score: 5, text: "7〜7.9本" },
  { min: 6, score: 4, text: "6〜6.9本" },
  { min: 5, score: 3, text: "5〜5.9本" },
  { min: 3.05, score: 2, text: "3.1〜4.9本" },
  { min: -Infinity, score: 1, text: "3本以下" },
];

/** 判定と説明は、小数第1位にそろえた同じ値と同じ表を使う。 */
export function densityBand(density: number | null | undefined) {
  if (density == null || !Number.isFinite(density) || density<0) return null;
  const value = Math.round(density * 10) / 10;
  const band = DENSITY_BANDS.find(b=>value>=b.min)!;
  return {value, band, letter:scoreLetter(band.score)};
}

/** 本数（1mmあたり）。記録が無いときは null。 */
export function densityGrade(density: number | null | undefined): CapillaryGrade {
  const reading=densityBand(density);
  if (!reading) return { score: null, detail: "記録なし" };
  return { score: reading.band.score, detail: `1mmあたり${reading.value}本` };
}

/**
 * AIにレポートの文章を書かせるときに渡す、今回の評価と、その評価の区切り（2026-12-12、ユーザーの指示「評価の根拠をコメントにいれて」）。
 * 区切りの出どころは src/gradeBasis.ts の注。
 */
export function capillaryGradeLines(patterns: string[], flagCount: number, density: number | null | undefined): string[] {
  const lines: string[] = [];
  const shape = shapeGrade(patterns, flagCount);
  if (shape.score !== null) {
    lines.push(
      `形の整い ${scoreLetter(shape.score)}（${shape.detail}。区切り：A まっすぐに折り返す形がそろっている／B ゆるやかな曲がりや交差が見える／C〜E それ以外の形の種類が1種・2種・3種以上／F 医療機関で確かめたい形がある）`,
    );
  }
  const count = densityGrade(density);
  if (count.score !== null) {
    lines.push(
      `本数 ${scoreLetter(count.score)}（${count.detail}。区切り：${DENSITY_BANDS.map((b) => `${scoreLetter(b.score)} ${b.text}`).join("／")}。7本以上は特別な変化の無い側の目安、3本以下は形とあわせて詳しく確かめる目安とされ、健康な方をUSBの拡大鏡で数えた研究では平均6.7本でした）`,
    );
  }
  return lines;
}
