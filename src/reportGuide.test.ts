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
  it("28種すべてに文があり、余分な形は無い", () => {
    expect(Object.keys(shapeGuideByCode).sort()).toEqual(capillaryPatterns.map((p) => p.code).sort());
    for (const g of Object.values(shapeGuideByCode)) {
      expect(g.seen.length).toBeGreaterThan(5);
      expect(g.known.length).toBeGreaterThan(5);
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

  it("病名・臓器・体質と結びつける言葉、「原因」と言い切る言葉を書かない", () => {
    const banned =
      /強皮症|糖尿病|高血圧|膠原病|エリテマトーデス|リウマチ|肝|腎|心臓|心不全|アレルギー|ホルモン|貧血|炎症|瘀血|未病|原因|異常|悪化|悪い|老化/;
    for (const [code, g] of Object.entries(shapeGuideByCode)) {
      expect(`${g.seen}${g.known}`, code).not.toMatch(banned);
    }
  });
});

describe("今回の目安", () => {
  it("蛇行・伸長型・配列の乱れ型（本数の記録なし）は、継続して観察", () => {
    const g = buildReportGuide(input({ patterns: ["tortuous", "elongated", "disarray"] }));
    expect(g.level).toBe("watch");
    expect(g.headline).toBe("継続して観察しましょう");
    expect(g.text).toContain("「蛇行」「伸長型」「配列の乱れ型」に近い形が見られました。");
    expect(g.text).toContain("受診をおすすめする形は、今回は記録されていません。");
    expect(g.text).toContain("本数は今回数えていません。");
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
    expect(g.text).not.toContain("受診をおすすめする形は");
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
