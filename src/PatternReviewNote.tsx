// 28種の形の、AIの判定からスタッフが直したところの表示（patternReview.ts）。

import { capillaryPatternByCode, patternNumberByCode } from "./patterns";
import { patternReviewOf, patternSource } from "./patternReview";

/** 選択中の形の横に付ける小さな印（AI／追加）。 */
export function PatternSourceMark({ code, aiCodes }: { code: string; aiCodes: string[] | null | undefined }) {
  const source = patternSource(code, aiCodes);
  if (!source) return null;
  return (
    <span
      data-testid="pattern-source"
      data-source={source}
      className="rounded-full px-2 py-0.5 text-xs font-bold"
      style={
        source === "ai"
          ? { background: "var(--accent)", color: "#ffffff" }
          : { border: "1px solid var(--accent)", color: "var(--accent)", background: "var(--surface)" }
      }
    >
      {source === "ai" ? "AI" : "追加"}
    </span>
  );
}

/** AIの判定から、スタッフが外した形・足した形のまとめ。 */
export function PatternReviewNote({ aiCodes, patterns }: { aiCodes: string[] | null | undefined; patterns: string[] }) {
  const review = patternReviewOf(aiCodes, patterns);
  if (!review) return null;
  const name = (code: string) => `No.${patternNumberByCode[code] ?? "―"} ${capillaryPatternByCode[code]?.name ?? code}`;
  if (review.added.length === 0 && review.removed.length === 0) {
    return (
      <p data-testid="pattern-review" className="text-base text-[var(--dim)]">
        AIの判定のままです（{review.aiCodes.length}件）。違うところがあれば、外したり足したりしてください。
      </p>
    );
  }
  return (
    <div data-testid="pattern-review" className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base leading-relaxed">
      <p className="font-bold text-[var(--heading)]">
        AIの判定からスタッフが直した形：{review.added.length + review.removed.length}件
      </p>
      {review.removed.length > 0 && <p className="text-[var(--dim)]">外した：{review.removed.map(name).join("、")}</p>}
      {review.added.length > 0 && <p className="text-[var(--dim)]">足した：{review.added.map(name).join("、")}</p>}
    </div>
  );
}
