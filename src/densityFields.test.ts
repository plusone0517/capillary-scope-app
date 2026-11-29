import { describe, expect, it } from "vitest";
import { buildMeasurement, type DensityMeasurement } from "./densityCount";
import {
  countsByKey,
  fieldsOfObservation,
  fromStoredFields,
  loopWidthAcrossFields,
  normalizeStoredFields,
  pruneFields,
  representativeMeasurement,
  summarizeFields,
  toStoredFields,
  type FieldCounts,
} from "./densityFields";

/** 1mm の線の中に count 本を数えた記録。 */
function counted(count: number, widthsUm?: (number | null)[]): DensityMeasurement {
  const points = Array.from({ length: count }, (_, i) => ({ x: 500 + i * 60, y: 300 }));
  return buildMeasurement({
    points,
    line: { start: { x: 433, y: 280 }, end: { x: 1167, y: 280 } },
    umPerPx: 1000 / 734,
    imageWidthPx: 1600,
    imageHeightPx: 900,
    loopWidth: widthsUm
      ? {
          version: "w",
          widthsUm,
          measuredCount: widthsUm.filter((w) => w != null).length,
          meanUm: null,
          maxUm: null,
        }
      : null,
  })!;
}

const counts: FieldCounts = {
  a: { status: "counted", measurement: counted(7) },
  b: { status: "counted", measurement: counted(8) },
  c: { status: "not_evaluable" },
};

describe("視野のまとめ", () => {
  it("数えた視野の平均を、その回の本数にする（小数1桁）", () => {
    const s = summarizeFields(["a", "b", "c", "d"], counts);
    expect(s).toEqual({
      countedCount: 2,
      notEvaluableCount: 1,
      densities: [7, 8],
      meanDensity: 7.5,
    });
    // 3視野：7・8・8 → 7.666… → 7.7
    const three = summarizeFields(["a", "b", "e"], {
      ...counts,
      e: { status: "counted", measurement: counted(8) },
    });
    expect(three.meanDensity).toBe(7.7);
  });

  it("評価できない視野は平均に入れない。数えた視野が無ければ平均は無い", () => {
    expect(summarizeFields(["c"], counts)).toEqual({
      countedCount: 0,
      notEvaluableCount: 1,
      densities: [],
      meanDensity: null,
    });
    expect(summarizeFields([], counts).meanDensity).toBeNull();
  });

  it("いまある画像に無い記録（消した画像の記録）は数えない", () => {
    expect(summarizeFields(["b"], counts).meanDensity).toBe(8);
    const pruned = pruneFields(["b", "c"], counts);
    expect(Object.keys(pruned)).toEqual(["b", "c"]);
    // 変わらないときは同じものを返す（画面の無駄な更新を避ける）。
    expect(pruneFields(["a", "b", "c", "x"], counts)).toBe(counts);
  });

  it("代表の記録は、代表画像を数えていればそれ、無ければ最初に数えた視野", () => {
    const keys = ["c", "a", "b"];
    expect(representativeMeasurement(keys, "b", counts)?.count).toBe(8);
    expect(representativeMeasurement(keys, "c", counts)?.count).toBe(7);
    expect(representativeMeasurement(keys, null, counts)?.count).toBe(7);
    expect(representativeMeasurement(["c"], "c", counts)).toBeNull();
  });
});

describe("視野の記録の保存と読み込み", () => {
  it("画像の並び順で保存し、読み直すと元に戻る", () => {
    const stored = toStoredFields(["b", "c", "a", "none"], counts);
    expect(stored.map((f) => [f.imageKey, f.status])).toEqual([
      ["b", "counted"],
      ["c", "not_evaluable"],
      ["a", "counted"],
    ]);
    expect("measurement" in stored[1]).toBe(false);
    const back = fromStoredFields(normalizeStoredFields(JSON.parse(JSON.stringify(stored))));
    expect(back).toEqual(counts);
  });

  it("形のおかしい項目・同じ画像の重複は捨てる", () => {
    const good = toStoredFields(["a"], counts)[0];
    const fields = normalizeStoredFields([
      good,
      { ...good },
      { imageKey: "x", status: "counted" },
      { imageKey: "y", status: "counted", measurement: { method: "manual_tap" } },
      { imageKey: "", status: "not_evaluable" },
      { imageKey: "z", status: "unknown" },
      null,
      { imageKey: "n", status: "not_evaluable", measurement: good.measurement },
    ]);
    expect(fields.map((f) => f.imageKey)).toEqual(["a", "n"]);
    expect("measurement" in fields[1]).toBe(false);
    expect(normalizeStoredFields("x")).toEqual([]);
    expect(normalizeStoredFields(undefined)).toEqual([]);
  });

  it("視野の記録が無い旧い観察は、数えた1枚を代表画像の視野として扱う", () => {
    const legacy = counted(6);
    expect(
      fieldsOfObservation({ storedFields: undefined, legacyMeasurement: legacy, primaryImageKey: "p" }),
    ).toEqual([{ imageKey: "p", status: "counted", measurement: legacy }]);
    // 視野の記録があれば、そちらを使う。
    const stored = toStoredFields(["a", "b"], counts);
    expect(
      fieldsOfObservation({ storedFields: stored, legacyMeasurement: legacy, primaryImageKey: "p" }),
    ).toHaveLength(2);
    expect(
      fieldsOfObservation({ storedFields: [], legacyMeasurement: null, primaryImageKey: "p" }),
    ).toEqual([]);
    expect(
      fieldsOfObservation({ storedFields: [], legacyMeasurement: legacy, primaryImageKey: null }),
    ).toEqual([]);
  });
});

describe("画像の並び順で渡された記録", () => {
  it("画像の鍵で引ける形にする。数えていない画像（null）は入れない", () => {
    const byKey = countsByKey(["p1", "p2", "p3"], [counts.a, null, counts.c]);
    expect(Object.keys(byKey)).toEqual(["p1", "p3"]);
    expect(byKey.p1).toBe(counts.a);
    expect(countsByKey(["p1"], undefined)).toEqual({});
    // 画像より記録のほうが多くても、画像のあるぶんだけ使う。
    expect(Object.keys(countsByKey(["p1"], [counts.a, counts.b]))).toEqual(["p1"]);
  });
});

describe("視野をまたいだループの幅", () => {
  it("測れたループすべての平均と最大を出す", () => {
    const r = loopWidthAcrossFields([counted(3, [30, null, 36]), counted(2, [40, 34]), counted(2)]);
    expect(r).toEqual({ meanUm: 35, maxUm: 40, measuredCount: 4 });
  });
  it("1本も測れていなければ null", () => {
    expect(loopWidthAcrossFields([counted(2, [null, null]), counted(1)])).toBeNull();
    expect(loopWidthAcrossFields([])).toBeNull();
  });
});
