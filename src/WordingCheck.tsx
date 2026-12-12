// レポートの文章の欄の下に、レポートで使わない言い方（治る・改善・効果・原因の言い切り など）を出す（2026-12-12）。
// AIの下書きにもスタッフが書いた文にも使う。保存は止めない（スタッフが直す）。決まりは functions/src/draftRules.ts と同じ。
import { findBannedPhrases } from "../functions/src/draftRules";

export function WordingCheck({ texts, kind }: { texts: string[]; kind: "capillary" | "site" }) {
  const hits = findBannedPhrases(texts, kind);
  if (hits.length === 0) return null;
  return (
    <p role="alert" data-testid="wording-check" className="text-base font-medium text-[var(--alert)]">
      レポートで使わない言い方があります：{hits.map((h) => `「${h}」`).join("")}
    </p>
  );
}
