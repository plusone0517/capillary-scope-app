import { describe, expect, it } from "vitest";
import { findBannedPhrases } from "../functions/src/draftRules";
import { CAPILLARY_GRADE_BASIS, GRADE_BASIS_NOTE, SCALP_GRADE_BASIS, SKIN_GRADE_BASIS } from "./gradeBasis";
import { scalpItems, skinItems } from "./examItems";

describe("評価の根拠", () => {
  it("肌・頭皮は、A〜Fで評価する項目すべてに根拠がある", () => {
    const scaled = (items: typeof skinItems) => items.filter((i) => i.grades.some((g) => g.letter)).map((i) => i.label);
    expect(SKIN_GRADE_BASIS.map((l) => l.item)).toEqual(scaled(skinItems));
    expect(SCALP_GRADE_BASIS.map((l) => l.item)).toEqual(scaled(scalpItems));
    expect(CAPILLARY_GRADE_BASIS.map((l) => l.item)).toEqual(["形の整い", "本数"]);
  });
  it("結果の約束・病名・原因の言い切りを書かない", () => {
    for (const [kind, lines] of [
      ["capillary", CAPILLARY_GRADE_BASIS],
      ["site", SKIN_GRADE_BASIS],
      ["site", SCALP_GRADE_BASIS],
    ] as const) {
      expect(findBannedPhrases([...lines.map((l) => l.text), GRADE_BASIS_NOTE], kind)).toEqual([]);
    }
    const all = [...CAPILLARY_GRADE_BASIS, ...SKIN_GRADE_BASIS, ...SCALP_GRADE_BASIS].map((l) => l.text).join("");
    expect(all).not.toMatch(/強皮症|糖尿病|老化|治る|改善|診断/);
  });
});
