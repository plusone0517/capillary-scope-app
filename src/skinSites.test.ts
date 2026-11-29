// 肌モード（試作）の、撮る場所と順番のテスト。
import { describe, expect, it } from "vitest";
import { nextSite, skinMarkerPosition, skinSiteOrder, skinSites, skinZonePath } from "./skinSites";

describe("肌の撮る場所", () => {
  it("Tゾーン・Uゾーン・鼻の3か所を、この順に撮る", () => {
    expect(skinSiteOrder).toEqual(["t_zone", "u_zone", "nose"]);
    expect(skinSites.map((s) => s.name)).toEqual(["Tゾーン", "Uゾーン", "鼻"]);
    expect(skinSites.map((s) => s.number)).toEqual([1, 2, 3]);
  });

  it("次に撮る場所は、まだ撮っていない最初の場所。撮り終えたら null", () => {
    expect(nextSite(skinSiteOrder, {})).toBe("t_zone");
    expect(nextSite(skinSiteOrder, { t_zone: 1 })).toBe("u_zone");
    // 途中の場所だけ撮っていないときは、そこへ戻る。
    expect(nextSite(skinSiteOrder, { t_zone: 1, nose: 1 })).toBe("u_zone");
    expect(nextSite(skinSiteOrder, { t_zone: 1, u_zone: 1, nose: 1 })).toBeNull();
  });

  it("顔の図の上の位置とゾーンの範囲は、どちらの顔も全部の場所にある。丸どうしが重ならない", () => {
    for (const face of ["female", "male"] as const) {
      const pos = skinMarkerPosition[face];
      for (const id of skinSiteOrder) {
        expect(pos[id].x).toBeGreaterThan(0.1);
        expect(pos[id].x).toBeLessThan(0.9);
        expect(pos[id].y).toBeGreaterThan(0.1);
        expect(pos[id].y).toBeLessThan(0.9);
        expect(skinZonePath[face][id]).toMatch(/^M[\d.]+,[\d.]+ .* Z$/);
      }
      // Tゾーン（額）は鼻より上。
      expect(pos.t_zone.y).toBeLessThan(pos.nose.y);
      for (let i = 0; i < skinSiteOrder.length; i++)
        for (let j = i + 1; j < skinSiteOrder.length; j++) {
          const a = pos[skinSiteOrder[i]!];
          const b = pos[skinSiteOrder[j]!];
          expect(Math.hypot(a.x - b.x, a.y - b.y), `${face} ${skinSiteOrder[i]}-${skinSiteOrder[j]}`).toBeGreaterThan(0.1);
        }
    }
  });
});
