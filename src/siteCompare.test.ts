// 肌・頭皮の、前回との比較のテスト。
import { describe, expect, it } from "vitest";
import { skinItems } from "./examItems";
import { compareSites } from "./siteCompare";
import { skinSites } from "./skinSites";

describe("前回との比較（肌・頭皮）", () => {
  it("変わった項目は「前回の段階 → 今回の段階」、同じ項目は数だけ", () => {
    const [t] = compareSites({
      sites: [skinSites[0]!],
      items: skinItems,
      before: { t_zone: { texture: "mid", pores: "high", redness: "low", dryness: "low" } },
      after: { t_zone: { texture: "mid", pores: "mid", redness: "low", dryness: "mid" } },
    });
    expect(t!.changes).toEqual([
      { itemLabel: "毛穴の目立ち", before: "目立つ", after: "やや目立つ" },
      { itemLabel: "乾燥のサイン", before: "ない", after: "少しある" },
    ]);
    expect(t!.sameCount).toBe(2);
  });

  it("どちらかで評価していない項目（評価できない・選んでいない・画像なし）は比べない", () => {
    const [t, u] = compareSites({
      sites: [skinSites[0]!, skinSites[1]!],
      items: skinItems,
      before: { t_zone: { texture: "na", pores: "high" } },
      after: { t_zone: { texture: "low", pores: "high", redness: "mid" }, u_zone: { pores: "low" } },
    });
    expect(t).toMatchObject({ changes: [], sameCount: 1 });
    expect(u).toMatchObject({ changes: [], sameCount: 0 });
  });
});
