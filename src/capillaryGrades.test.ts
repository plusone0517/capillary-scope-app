import { describe, expect, it } from "vitest";
import { densityGrade, shapeGrade } from "./capillaryGrades";
import { scoreLetter } from "./examItems";

const letter = (g: { score: number | null }) => (g.score === null ? null : scoreLetter(g.score));

describe("形の整い", () => {
  it("正常だけ＝A、健康な方にも多い形だけ＝B", () => {
    expect(letter(shapeGrade(["normal"], 0))).toBe("A");
    expect(letter(shapeGrade(["normal", "tortuous"], 0))).toBe("B");
    expect(letter(shapeGrade(["crossing"], 0))).toBe("B");
  });
  it("継続して見たい形の種類で C〜E", () => {
    expect(letter(shapeGrade(["sugar_excess"], 0))).toBe("C");
    expect(letter(shapeGrade(["sugar_excess", "tortuous", "liver_decline"], 0))).toBe("D");
    expect(letter(shapeGrade(["sugar_excess", "liver_decline", "anemia", "comma"], 0))).toBe("E");
  });
  it("医療機関で確かめたい形か臨床フラグがあれば F", () => {
    expect(letter(shapeGrade(["giant", "normal"], 0))).toBe("F");
    expect(letter(shapeGrade(["normal"], 1))).toBe("F");
    expect(letter(shapeGrade([], 1))).toBe("F");
  });
  it("形の記録が無ければ評価しない", () => {
    expect(shapeGrade([], 0).score).toBeNull();
    expect(shapeGrade(["unknown_code"], 0).score).toBeNull();
  });
});

describe("本数", () => {
  it("区切りどおり", () => {
    const cases: [number, string][] = [
      [9.25, "A"], [8, "A"], [7.95, "A"], [7.9, "B"], [7, "B"], [6.68, "C"], [6, "C"],
      [5.9, "D"], [5, "D"], [4.9, "E"], [3.1, "E"], [3.04, "F"], [3, "F"], [0, "F"],
    ];
    for (const [d, l] of cases) expect([d, letter(densityGrade(d))]).toEqual([d, l]);
  });
  it("記録が無ければ評価しない", () => {
    expect(densityGrade(null).score).toBeNull();
    expect(densityGrade(undefined).score).toBeNull();
  });
  it("添える言葉は本数そのもの", () => {
    expect(densityGrade(6.44).detail).toBe("1mmあたり6.4本");
  });
});

import { capillaryGradeLines } from "./capillaryGrades";
import { findBannedPhrases } from "../functions/src/draftRules";

describe("capillaryGradeLines（AIに渡す評価と区切り）", () => {
  it("形と本数の文字と区切りを渡す", () => {
    const lines = capillaryGradeLines(["normal"], 0, 6.4);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^形の整い A（まっすぐに折り返す形がそろっています。/);
    expect(lines[1]).toMatch(/^本数 C（1mmあたり6.4本。区切り：A 8本以上／/);
    expect(findBannedPhrases(lines, "capillary")).toEqual([]);
    expect(lines.join("")).not.toMatch(/強皮症|糖尿病|診断/);
  });
  it("記録が無い項目は渡さない", () => {
    expect(capillaryGradeLines([], 0, null)).toEqual([]);
    expect(capillaryGradeLines([], 1, null)[0]).toMatch(/^形の整い F/);
  });
});

describe("健康な方にも多い形の添え書き", () => {
  it("C〜E のとき、数えていない形の名前を添える", () => {
    expect(shapeGrade(["tortuous", "sugar_excess", "liver_decline"], 0).detail).toBe(
      "継続して見たい形が2種（蛇行はこの種類数に含めません）",
    );
    expect(shapeGrade(["tortuous", "crossing"], 0).detail).toBe("ゆるやかに曲がる部分と、交差して見える部分があります");
    expect(shapeGrade(["tortuous"],0).detail).not.toContain("交差");
    expect(shapeGrade(["crossing"],0).detail).not.toContain("曲が");
  });
});
