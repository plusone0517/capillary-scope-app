// 肌・頭皮のレポートの文面のテスト。
import { describe, expect, it } from "vitest";
import { scalpItems, skinItems } from "./examItems";
import { scalpSites } from "./scalpSites";
import { allGuideTexts, buildSiteReportGuide, gradeLabel } from "./siteReportGuide";
import { skinSites } from "./skinSites";

const skin = (grades: Record<string, Record<string, string>>, sites = skinSites) =>
  buildSiteReportGuide({ kind: "skin", sites, items: skinItems, grades });

describe("肌・頭皮のレポートの文面", () => {
  it("診断・原因・効能を言い切る言葉を使わない", () => {
    for (const text of allGuideTexts()) {
      expect(text, text).not.toMatch(/原因|診断|病|症|治|改善|良くな|効果|効く|予防|老化|炎症|アレルギー|敏感肌/);
    }
  });

  it("目立つ点が無いときは「今の状態を保ちましょう」。ヒントは出さない", () => {
    const calm = { texture: "low", pores: "low", redness: "low", dryness: "low" };
    const g = skin({ t_zone: calm, u_zone: calm, nose: calm });
    expect(g.level).toBe("keep");
    expect(g.headline).toBe("今の状態を保ちましょう");
    expect(g.text).toBe("今回見た3か所では、キメ、毛穴、赤み、乾燥のサインのどれも、落ち着いた様子でした。");
    expect(g.hints).toEqual([]);
  });

  it("評価していない項目があるときは、「どれも」と言わない", () => {
    const g = skin({ t_zone: { redness: "low" } }, [skinSites[0]!]);
    expect(g.level).toBe("keep");
    expect(g.text).toBe("今回見た1か所で評価した項目は、落ち着いた様子でした。");
    const na = skin({ t_zone: { texture: "low", pores: "low", redness: "low", dryness: "na" } }, [skinSites[0]!]);
    expect(na.text).toBe("今回見た1か所で評価した項目は、落ち着いた様子でした。");
  });

  it("見られた点を、場所ごとの文にする。ヒントは重なりを除いて出す", () => {
    const g = skin({
      t_zone: { texture: "mid", pores: "mid", redness: "mid", dryness: "low" },
      u_zone: { texture: "high", pores: "low", redness: "low", dryness: "high" },
      nose: { texture: "na", pores: "high", redness: "na", dryness: "na" },
    });
    expect(g.level).toBe("watch");
    expect(g.headline).toBe("継続して観察しましょう");
    expect(g.text).toBe(
      "Tゾーンでは、やや目立つ毛穴と、少しの赤みが見られました。Uゾーンでは、粗めのキメと、乾燥のサインが見られました。鼻では、目立つ毛穴が見られました。",
    );
    expect(g.hints).toEqual([
      "朝と夜、こすらずにやさしく洗いましょう。熱いお湯は避けます。",
      "日中は、紫外線対策をしましょう。",
      "洗顔のあとは、早めに保湿しましょう。",
    ]);
    expect(g.next).toBe("次回も同じ場所を撮って、今回と比べます。");
  });

  it("赤みが「ある」ときは、相談の案内を落とさない", () => {
    const g = skin({ t_zone: { texture: "high", pores: "high", redness: "high", dryness: "high" } }, [skinSites[0]!]);
    expect(g.hints).toEqual([
      "洗顔のあとは、早めに保湿しましょう。",
      "日中は、紫外線対策をしましょう。",
      "朝と夜、こすらずにやさしく洗いましょう。熱いお湯は避けます。",
      "赤みが続くときは、皮膚科で相談できます。",
    ]);
  });

  it("画像のある場所だけを数える。何も選んでいないときは、記録したことだけを書く", () => {
    const g = skin({}, [skinSites[1]!]);
    expect(g.text).toBe("今回は、1か所の画像を記録しました。");
    expect(g.hints).toEqual([]);
  });

  it("頭皮：細い毛・ばらつき・赤みを書き、洗い方と相談の案内を出す", () => {
    const g = buildSiteReportGuide({
      kind: "scalp",
      sites: scalpSites,
      items: scalpItems,
      grades: {
        front: { hair_count: "low", hair_width: "low", hair_variation: "high", scalp_color: "pale" },
        top: { hair_count: "mid", hair_width: "mid", hair_variation: "low", scalp_color: "red" },
        back: { hair_count: "high", hair_width: "high", hair_variation: "low", scalp_color: "pale" },
      },
    });
    expect(g.text).toBe(
      "生えぎわでは、少なめの毛の本数と、細めの毛と、大きめの毛の太さのばらつきが見られました。頭頂部では、赤みのある頭皮が見られました。",
    );
    expect(g.hints).toEqual([
      "シャンプーは、指の腹で頭皮にやさしくなじませて洗いましょう。",
      "毛の変化が気になるときは、皮膚科で相談できます。",
      "頭皮の赤みやかゆみが続くときは、皮膚科で相談できます。",
    ]);
  });

  it("表での言い方：選んでいない＝―、評価できない＝そのまま", () => {
    expect(gradeLabel(skinItems[1]!, "mid")).toBe("やや目立つ");
    expect(gradeLabel(skinItems[1]!, "na")).toBe("評価できない");
    expect(gradeLabel(skinItems[1]!, undefined)).toBe("―");
  });
});
