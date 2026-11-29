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
      before: { t_zone: { texture: "c", pores: "e", redness: "a", dryness: "a" } },
      after: { t_zone: { texture: "c", pores: "d", redness: "a", dryness: "d" } },
    });
    expect(t!.changes).toEqual([
      { itemLabel: "毛穴の目立ち", before: "E（目立つ）", after: "D（やや目立つ）" },
      { itemLabel: "乾燥のサイン", before: "A（ない）", after: "D（少しある）" },
    ]);
    expect(t!.sameCount).toBe(2);
  });

  it("どちらかで評価していない項目（評価できない・選んでいない・画像なし）は比べない", () => {
    const [t, u] = compareSites({
      sites: [skinSites[0]!, skinSites[1]!],
      items: skinItems,
      before: { t_zone: { texture: "na", pores: "e" } },
      after: { t_zone: { texture: "b", pores: "e", redness: "d" }, u_zone: { pores: "b" } },
    });
    expect(t).toMatchObject({ changes: [], sameCount: 1 });
    expect(u).toMatchObject({ changes: [], sameCount: 0 });
  });
});
