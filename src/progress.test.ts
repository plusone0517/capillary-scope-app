import { describe, expect, it } from "vitest";
import { capillaryProgress, PROGRESS_VISITS, scoreChange, siteProgress } from "./progress";

const v = (id: string, at: string, codes: string[]) => ({
  id, observedAt: at, densityPerMm: null, patternCodes: codes, primaryImageUrl: null,
});

describe("capillaryProgress", () => {
  it("古い順に並べ、一度でも出た形を番号順に、回ごとの有無で返す", () => {
    const p = capillaryProgress([v("b", "2026-12-01", ["giant", "normal"]), v("a", "2026-11-01", ["normal"])]);
    expect(p.visits.map((x) => x.id)).toEqual(["a", "b"]);
    expect(p.rows.map((r) => r.code)).toEqual(["normal", "giant"]);
    expect(p.rows[1]!.seen).toEqual([false, true]);
  });
  it("新しい方から8回まで", () => {
    const rows = Array.from({ length: 10 }, (_, i) => v(`o${i}`, `2026-01-${String(i + 10)}`, []));
    const p = capillaryProgress(rows);
    expect(p.visits.length).toBe(PROGRESS_VISITS);
    expect(p.visits[0]!.id).toBe("o2");
  });
});

describe("siteProgress", () => {
  it("対象ごとに、項目の回ごとの平均の点を出す", () => {
    const p = siteProgress(
      [
        { id: "x2", target: "skin", observedAt: "2026-12-01", sites: [{ siteId: "t", imageUrl: "", grades: { texture: "b" } }] },
        { id: "x1", target: "skin", observedAt: "2026-11-01", sites: [{ siteId: "t", imageUrl: "", grades: { texture: "c" } }, { siteId: "u", imageUrl: "", grades: { texture: "e" } }] },
        { id: "y", target: "scalp", observedAt: "2026-11-15", sites: [] },
      ],
      "skin",
    );
    expect(p.visits.map((x) => x.id)).toEqual(["x1", "x2"]);
    const texture = p.rows.find((r) => r.item.id === "texture")!;
    expect(texture.scores).toEqual([3, 5]);
    expect(scoreChange(texture.scores)).toBe(2);
    expect(scoreChange(p.rows.find((r) => r.item.id === "pores")!.scores)).toBeNull();
  });
});
