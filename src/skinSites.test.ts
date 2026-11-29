// 肌モード（試作）の、撮る場所と順番のテスト。
import { describe, expect, it } from "vitest";
import { nextSite, sitesOfCourse, skinMarkerPosition, skinSites } from "./skinSites";

describe("肌の撮る場所", () => {
  it("くわしくは5か所を番号の順に、かんたんは右ほおだけ", () => {
    expect(sitesOfCourse("full")).toEqual(["forehead", "cheek_right", "cheek_left", "nose_side", "chin"]);
    expect(skinSites.map((s) => s.number)).toEqual([1, 2, 3, 4, 5]);
    expect(sitesOfCourse("quick")).toEqual(["cheek_right"]);
  });

  it("次に撮る場所は、まだ撮っていない最初の場所。撮り終えたら null", () => {
    const order = sitesOfCourse("full");
    expect(nextSite(order, {})).toBe("forehead");
    expect(nextSite(order, { forehead: 1 })).toBe("cheek_right");
    // 途中の場所を撮り直すために消したら、そこへ戻る。
    expect(nextSite(order, { forehead: 1, cheek_left: 1 })).toBe("cheek_right");
    expect(nextSite(order, Object.fromEntries(order.map((id) => [id, 1])))).toBeNull();
  });

  it("顔の図の上の位置は、どちらの顔も全部の場所にあり、図の中に収まる。丸どうしが重ならない", () => {
    for (const face of ["female", "male"] as const) {
      const pos = skinMarkerPosition[face];
      const ids = skinSites.map((s) => s.id);
      for (const id of ids) {
        expect(pos[id].x).toBeGreaterThan(0.1);
        expect(pos[id].x).toBeLessThan(0.9);
        expect(pos[id].y).toBeGreaterThan(0.1);
        expect(pos[id].y).toBeLessThan(0.9);
      }
      // 右ほおは向かって左、左ほおは向かって右。
      expect(pos.cheek_right.x).toBeLessThan(0.5);
      expect(pos.cheek_left.x).toBeGreaterThan(0.5);
      for (let i = 0; i < ids.length; i++)
        for (let j = i + 1; j < ids.length; j++) {
          const a = pos[ids[i]!];
          const b = pos[ids[j]!];
          expect(Math.hypot(a.x - b.x, a.y - b.y), `${face} ${ids[i]}-${ids[j]}`).toBeGreaterThan(0.06);
        }
    }
  });
});
