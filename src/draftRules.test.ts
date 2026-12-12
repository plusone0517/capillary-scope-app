import { describe, expect, it } from "vitest";
import { findBannedPhrases, rewriteInstruction } from "../functions/src/draftRules";
import { siteCareRules } from "../functions/src/siteCare";

describe("findBannedPhrases", () => {
  it("結果を約束する言い方を拾う", () => {
    expect(findBannedPhrases(["続けると改善が期待できます。"], "capillary")).toEqual(["改善"]);
    expect(findBannedPhrases(["血行を促すために歩きましょう。"], "capillary")).toEqual(["血行・巡りが良くなる"]);
    expect(findBannedPhrases(["巡りが良くなります。"], "capillary")).toEqual(["良くなる", "血行・巡りが良くなる"]);
    expect(findBannedPhrases(["このお茶は効果があります。"], "capillary")).toEqual(["効果・効き目"]);
    expect(findBannedPhrases(["原因はストレスです。"], "capillary")).toEqual(["原因の言い切り"]);
    expect(findBannedPhrases(["病気の可能性があります。"], "capillary")).toEqual(["病気の判断"]);
    expect(findBannedPhrases(["すぐに治ります。"], "capillary")).toEqual(["治る"]);
    expect(findBannedPhrases(["医療機関で診断を受けましょう。"], "capillary")).toEqual(["診断"]);
  });

  it("ふつうのレポートの文は拾わない", () => {
    const ok = [
      "今回は継続して観察しましょう。1mmあたり8本でした。",
      "蛇行した形が見られ、巡りに関わる傾向として見る形です。研究では、糖尿病のある方に多いと報告されています。",
      "医療機関への受診をおすすめします。治療中の方は、主治医にこのレポートをお見せください。",
      "夜は湯船につかり、体を冷やさないようにしましょう。次回も同じ指で比べます。",
      "Tゾーンでは毛穴がやや目立ち、ほおは乾燥のサインが少し見られました。",
      "続くときは皮膚科で相談できます。",
      "健康診断の数値でも確かめておきましょう。",
    ];
    expect(findBannedPhrases(ok, "site")).toEqual([]);
  });

  it("肌・頭皮だけの言葉は、肌・頭皮のときだけ拾う", () => {
    expect(findBannedPhrases(["老化のサインです。"], "site")).toEqual(["老化"]);
    expect(findBannedPhrases(["老化のサインです。"], "capillary")).toEqual([]);
    expect(findBannedPhrases(["敏感肌の傾向です。炎症があります。"], "site")).toEqual(["炎症", "敏感肌"]);
  });

  it("書き直しの指示に、前の下書きと拾った言い方が入る", () => {
    const t = rewriteInstruction('{"summary":"改善します"}', ["改善"]);
    expect(t).toContain('{"summary":"改善します"}');
    expect(t).toContain("「改善」");
  });
});

import { shapeGuideByCode, CAPILLARY_INTRO } from "./reportGuide";
import { allGuideTexts } from "./siteReportGuide";

describe("アプリの決まった文面は拾わない", () => {
  it("血管の形の説明・毛細血管について", () => {
    const texts = [CAPILLARY_INTRO, ...Object.values(shapeGuideByCode).flatMap((g) => Object.values(g).filter((v): v is string => typeof v === "string"))];
    const hits = texts.flatMap((t) => findBannedPhrases([t], "capillary").map((h) => `${h}: ${t}`));
    expect(hits).toEqual([]);
  });
  it("肌・頭皮の決まった文面", () => {
    const hits = allGuideTexts().flatMap((t) => findBannedPhrases([t], "site").map((h) => `${h}: ${t}`));
    expect(hits).toEqual([]);
  });
});

describe("肌・頭皮のお手入れの範囲（siteCare）", () => {
  it("指示の文そのものが、使わない言い方に引っかからない", () => {
    expect(findBannedPhrases([...siteCareRules("skin"), ...siteCareRules("scalp")], "site")).toEqual([]);
  });
  it("頭皮の毛には、お手入れを書かず相談の案内だけにする", () => {
    const scalp = siteCareRules("scalp").join("\n");
    expect(scalp).toContain("お手入れは書かず");
    expect(scalp).toContain("乾かし方");
    expect(scalp).toContain("書かない");
  });
});
