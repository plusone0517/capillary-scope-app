import { describe, expect, it } from "vitest";
import { daysSince, japanDate, summarizeVisits } from "./visits";

describe("顧客台帳の来店のまとめ", () => {
  it("日本の日付で数え、同じ日の記録は1回の来店にする", () => {
    expect(japanDate("2026-11-28T16:00:00.000Z")).toBe("2026-11-29");
    const v = summarizeVisits([
      { patientId: "a", at: "2026-11-01T01:00:00Z", target: "capillary" },
      { patientId: "a", at: "2026-11-01T03:00:00Z", target: "skin" },
      { patientId: "a", at: "2026-11-20T03:00:00Z", target: "capillary" },
      { patientId: "b", at: "2026-10-05T03:00:00Z", target: "scalp" },
    ]);
    expect(v.a).toEqual({
      visitCount: 2,
      firstVisit: "2026-11-01",
      lastVisit: "2026-11-20",
      counts: { capillary: 2, skin: 1, scalp: 0 },
    });
    expect(v.b.visitCount).toBe(1);
    expect(daysSince("2026-11-20", "2026-11-29")).toBe(9);
  });
});
