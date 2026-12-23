// レポートの書き方（今回の目安・形ごとの文）のテスト。
import { describe, expect, it } from "vitest";
import { capillaryPatterns } from "./patterns";
import { buildReportGuide, shapeGuideByCode, type ReportGuideInput } from "./reportGuide";

const input = (over: Partial<ReportGuideInput> = {}): ReportGuideInput => ({
  patterns: [],
  flagLabels: [],
  density: null,
  prevDensity: null,
  comparable: true,
  ...over,
});

describe("形ごとの文", () => {
  it("28種すべてに、見え方・この一覧での見方・生活のヒントがあり、余分な形は無い", () => {
    expect(Object.keys(shapeGuideByCode).sort()).toEqual(capillaryPatterns.map((p) => p.code).sort());
    for (const [code, g] of Object.entries(shapeGuideByCode)) {
      expect(g.seen.length, code).toBeGreaterThan(5);
      expect(g.view.length, code).toBeGreaterThan(5);
      expect(g.tip.length, code).toBeGreaterThan(5);
    }
  });

  it("目安は、臨床フラグの形＝医療機関へ相談、正常＝今の状態を保つ、ほかは継続して観察", () => {
    for (const p of capillaryPatterns) {
      const level = shapeGuideByCode[p.code]!.level;
      if (p.clinical) expect(level, p.name).toBe("consult");
      else if (p.code === "normal") expect(level, p.name).toBe("keep");
      else expect(level, p.name).toBe("watch");
    }
  });

  it("「この一覧での見方」は、研究の裏づけがあるようには書かない", () => {
    for (const [code, g] of Object.entries(shapeGuideByCode)) {
      expect(g.view, code).not.toMatch(/報告|統計|研究|調査|データ/);
      expect(g.view, code).toMatch(/見る形です。$|見ます。$|確かめておきたい形です。$/);
    }
  });

  it("「研究で分かっていること」には、名前どおりの読み方（食べ物・臓器の働き・体質）を混ぜない", () => {
    // 水分・糖分・脂質・塩分と形の関係を調べた研究は見つかっていない。
    const banned = /とり過ぎ|摂り過ぎ|水分|塩分|脂質|糖分|肝臓|心臓が|ホルモン|アレルギー|貧血|炎症|免疫|弾力|めぐり/;
    for (const [code, g] of Object.entries(shapeGuideByCode)) {
      if (g.known) expect(g.known, code).not.toMatch(banned);
    }
  });

  it("言い切り・効能の言葉を書かない（原因は〜、治る、良くなる、効果、診断）", () => {
    const banned = /原因|治[るりしす]|良くな|改善|効果|予防でき|診断|病気です|異常です|悪化|悪い/;
    for (const [code, g] of Object.entries(shapeGuideByCode)) {
      expect(`${g.seen}${g.view}${g.known ?? ""}${g.tip}${g.action ?? ""}`, code).not.toMatch(banned);
    }
  });

  it("医療機関へ相談の形のヒントは相談の案内だけ。ほかの形には短い言い方がある", () => {
    for (const [code, g] of Object.entries(shapeGuideByCode)) {
      if (g.level === "consult") {
        expect(g.tip, code).toContain("医療機関に相談しましょう");
        expect(g.action, code).toBeUndefined();
      } else {
        expect(g.action, code).toBeTruthy();
      }
    }
  });

  it("臓器の名前がつく形のヒントには、健診の数値で確かめることか、症状が続くときの相談が入っている", () => {
    for (const code of ["liver_decline", "cardiac_decline", "renal_decline", "sugar_excess", "lipid_excess", "anemia", "autoimmune_lupus", "inflammation"]) {
      expect(shapeGuideByCode[code]!.tip, code).toMatch(/健診|医療機関に相談/);
    }
  });
});

describe("今回の目安", () => {
  it("蛇行・伸長型・配列の乱れ型（本数の記録なし）は、継続して観察", () => {
    const g = buildReportGuide(input({ patterns: ["tortuous", "elongated", "disarray"] }));
    expect(g.level).toBe("watch");
    expect(g.headline).toBe("継続して観察しましょう");
    expect(g.text).toContain("「蛇行」「伸長型」「配列の乱れ型」に近い形が見られました。");
    expect(g.text).toContain("本数は今回数えていません。");
    expect(g.text).toContain(
      "生活では、まず「塩分を控えめに」「健診の血糖値を確認」「たばことお酒を控えめに」から始めてみましょう。",
    );
  });

  it("生活のヒントは、同じものを1回だけ、3つまで。正常と医療機関へ相談の形の分は入れない", () => {
    const same = buildReportGuide(input({ patterns: ["sugar_excess", "dilated_loop"] })).text;
    expect(same.match(/「甘い飲み物と間食を減らす」/g)).toHaveLength(1);
    const many = buildReportGuide(
      input({ patterns: ["normal", "tortuous", "liver_decline", "sugar_excess", "anemia"] }),
    ).text;
    expect(many).toContain("「塩分を控えめに」「お酒を減らして休肝日を」「甘い飲み物と間食を減らす」から");
    expect(many).not.toContain("鉄分");
    expect(many).not.toContain("今の生活リズムを続ける");
    const consult = buildReportGuide(input({ patterns: ["tortuous", "giant"] })).text;
    expect(consult).not.toContain("生活では、まず");
  });

  it("正常だけのときは、今の状態を保つ", () => {
    const g = buildReportGuide(input({ patterns: ["normal"], density: 7 }));
    expect(g.level).toBe("keep");
    expect(g.headline).toBe("今の状態を保ちましょう");
    expect(g.text).toContain("本数は1mmあたり7本でした。次回から、この数字と比べます。");
  });

  it("正常とほかの形が一緒のときは、重いほうに合わせる", () => {
    expect(buildReportGuide(input({ patterns: ["normal", "tortuous"] })).level).toBe("watch");
  });

  it("臨床フラグの形があるときは、医療機関への受診をすすめ、その形の名前を挙げる", () => {
    const g = buildReportGuide(input({ patterns: ["tortuous", "giant"], flagLabels: ["巨大毛細血管あり"] }));
    expect(g.level).toBe("consult");
    expect(g.headline).toBe("医療機関への受診をおすすめします");
    expect(g.text).toContain("このうち「巨大毛細血管」は、医療機関で確かめておきたい形です。");
    expect(g.text).not.toContain("「蛇行」は、医療機関");
  });

  it("フラグを立て忘れていても、臨床フラグの形が選ばれていれば受診をすすめる", () => {
    expect(buildReportGuide(input({ patterns: ["branching_neo"] })).level).toBe("consult");
  });

  it("形を選ばずフラグだけ立てたときは、フラグの呼び名を挙げる", () => {
    const g = buildReportGuide(input({ flagLabels: ["微小出血あり"] }));
    expect(g.level).toBe("consult");
    expect(g.text).toContain("医療機関で確かめておきたい所見（微小出血あり）が記録されました。");
  });

  it("形の記録が無いときは、形の文を出さず、継続して観察にする", () => {
    const g = buildReportGuide(input({ density: 6 }));
    expect(g.level).toBe("watch");
    expect(g.text).not.toContain("に近い形");
  });

  it("知らない形のコードは数えない", () => {
    const g = buildReportGuide(input({ patterns: ["no_such_shape"] }));
    expect(g.level).toBe("watch");
    expect(g.text).not.toContain("に近い形");
  });

  it("本数の変化は、事実だけを書く（増えた・減った・同じ）", () => {
    const text = (density: number, prevDensity: number, comparable = true) =>
      buildReportGuide(input({ patterns: ["tortuous"], density, prevDensity, comparable })).text;
    expect(text(6, 5)).toContain("本数は1mmあたり6本で、前回の5本から1本増えました。");
    expect(text(5.5, 6)).toContain("本数は1mmあたり5.5本で、前回の6本から0.5本減りました。");
    expect(text(6, 6)).toContain("本数は1mmあたり6本で、前回と同じでした。");
    expect(text(6.1, 5.9)).toContain("前回の5.9本から0.2本増えました。");
    for (const t of [text(6, 5), text(5, 6)]) expect(t).not.toMatch(/改善|良く|良い|悪/);
  });

  it("撮影の条件が前回と違うときは、差を書かない", () => {
    const g = buildReportGuide(input({ patterns: ["tortuous"], density: 6, prevDensity: 5, comparable: false }));
    expect(g.text).toContain("本数は1mmあたり6本でした（前回は5本。撮影の条件が前回と異なります）。");
    expect(g.text).not.toContain("増えました");
  });
});
