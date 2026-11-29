import { describe, expect, it } from "vitest";
import { patternReviewOf, patternSource } from "./patternReview";

describe("血管の形：AIの判定からスタッフが直したところ", () => {
  it("残した・足した・外したを分ける", () => {
    expect(patternReviewOf(["normal", "tortuous", "short"], ["normal", "short", "crossing"])).toEqual({
      aiApplied: true,
      aiCodes: ["normal", "tortuous", "short"],
      kept: ["normal", "short"],
      added: ["crossing"],
      removed: ["tortuous"],
    });
  });

  it("AIを使っていなければ記録しない・印も付けない", () => {
    expect(patternReviewOf(null, ["normal"])).toBeNull();
    expect(patternSource("normal", null)).toBeNull();
    expect(patternSource("normal", ["normal"])).toBe("ai");
    expect(patternSource("x", ["normal"])).toBe("added");
  });
});
