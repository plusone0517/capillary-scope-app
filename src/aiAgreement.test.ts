import { describe, expect, it } from "vitest";
import { capillaryAgreement, LEGACY_VERSION, siteAgreement } from "./aiAgreement";
import { patternReviewOf } from "./patternReview";

describe("capillaryAgreement", () => {
  it("同じ指示でもモデルが違えば別集計にして、記録の無い回は推測しない", () => {
    const rows = capillaryAgreement([
      patternReviewOf(["normal"], ["normal"], {promptVersion:"v1", model:"model-A"})!,
      patternReviewOf(["normal"], ["crossing"], {promptVersion:"v1", model:"model-B"})!,
      patternReviewOf(["normal"], ["normal"], {promptVersion:"v1"})!,
    ]);
    expect(rows).toHaveLength(3);
    expect(rows.find(r => r.model === "model-A")?.unchangedRate).toBe(1);
    expect(rows.find(r => r.model === "model-B")?.unchangedRate).toBe(0);
    expect(rows.find(r => r.model === "モデル記録なし")?.records).toBe(1);
  });
  it("版ごとに、残した割合・拾えた割合・直しなしの割合を数える", () => {
    const rows = capillaryAgreement([
      patternReviewOf(["normal"], ["normal"])!,
      patternReviewOf(["tortuous", "giant"], ["tortuous", "crossing"])!,
      patternReviewOf(["normal"], ["normal"], { promptVersion: "capillary-2026-12-12a" })!,
    ]);
    expect(rows.map((r) => r.version)).toEqual(["capillary-2026-12-12a", LEGACY_VERSION]);
    const old = rows[1]!;
    expect(old.records).toBe(2);
    expect(old.keptRate).toBeCloseTo(2 / 3);
    expect(old.coveredRate).toBeCloseTo(2 / 3);
    expect(old.unchangedRate).toBe(0.5);
    expect(old.topRemoved).toEqual([{ code: "giant", count: 1 }]);
    expect(old.topAdded).toEqual([{ code: "crossing", count: 1 }]);
    expect(rows[0]!.unchangedRate).toBe(1);
  });

  it("AIが何も選ばなかった記録では、残した割合は出さない", () => {
    const [row] = capillaryAgreement([patternReviewOf([], ["normal"])!]);
    expect(row!.keptRate).toBeNull();
    expect(row!.coveredRate).toBe(0);
  });
});

describe("siteAgreement", () => {
  it("同じ段階の割合と、1段階以内の割合を数える。判断できない・未評価は数えない", () => {
    const [row] = siteAgreement([
      {
        target: "skin",
        ai: {
          promptVersion: "site-2026-12-01b",
          items: [
            { item: "texture", grade: "c" },
            { item: "pores", grade: "b" },
            { item: "redness", grade: "na" },
            { item: "dryness", grade: "a" },
          ],
        },
        grades: { texture: "c", pores: "d", redness: "b" },
      },
    ]);
    expect(row!.version).toBe("site-2026-12-01b");
    expect(row!.pairs).toBe(2);
    expect(row!.exactRate).toBe(0.5);
    expect(row!.nearRate).toBe(0.5);
  });

  it("AIを使っていない場所は数えない", () => {
    expect(siteAgreement([{ target: "scalp", ai: null, grades: { hair_count: "a" } }])).toEqual([]);
  });
});

import { selectDraftCodes } from "./aiAnalysis";

describe("selectDraftCodes", () => {
  const c = (code: string, bestConfidence: "high" | "medium" | "low", hitFrames: number) => ({
    code, bestConfidence, hitFrames, totalFrames: 4, reason: "", location: null, sourcePreviewUrl: "",
  });
  it("1枚にだけ low で出た形は、初めの選択に入れない", () => {
    expect(selectDraftCodes([c("normal", "high", 3), c("giant", "low", 1), c("crossing", "low", 2)])).toEqual([
      "normal",
      "crossing",
    ]);
  });
});
