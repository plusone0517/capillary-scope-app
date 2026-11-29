// 本数を、複数の視野（画像）で数えて平均するための記録と計算。
//
// 考え方：国際的な標準では、1本の指につき、となり合う2視野（各1mm）で数えて平均する
// （8本の指で計16視野）。1視野だけだと、その場所の偶然で値が揺れる。
// このアプリでは、1回の観察の画像（最大5枚）のうち、数えられる画像をそれぞれ1視野として数え、
// 視野ごとの本数（1mmあたり）の平均を、その回の本数にする。
//
// 「評価できない」も記録する：ぼけている・反射が多いなどで数えられない画像を、
// 無理に数えず「評価できない」と残す。文献でも、評価できるかどうかの判断が人によって
// いちばん割れるとされている。数えなかった理由が記録に残るようにする。
//
// 視野の鍵（どの画像の記録か）：保存前は画像のプレビューURL、保存後は画像の保存先のパス。
import { normalizeMeasurement, type DensityMeasurement } from "./densityCount";

/** 1視野ぶんの記録。 */
export type FieldCount =
  | { status: "counted"; measurement: DensityMeasurement }
  | { status: "not_evaluable" };

/** 画面で持つ形：画像の鍵 → その視野の記録。 */
export type FieldCounts = Record<string, FieldCount>;

/** 保存する形（観察1件に、画像の並び順で持つ）。 */
export type StoredDensityField = {
  /** 画像の保存先のパス（画像の識別子）。 */
  imageKey: string;
  status: "counted" | "not_evaluable";
  /** 数えた記録（status が counted のときだけ）。 */
  measurement?: DensityMeasurement;
};

export type FieldSummary = {
  /** 数えた視野の数。 */
  countedCount: number;
  /** 評価できないと記録した視野の数。 */
  notEvaluableCount: number;
  /** 数えた視野ごとの本数（1mmあたり）。画像の並び順。 */
  densities: number[];
  /** 視野の平均（本/mm、小数1桁）。数えた視野が無ければ null。 */
  meanDensity: number | null;
};

/** いまある画像（keys の順）について、視野の記録をまとめる。画像に無い鍵の記録は数えない。 */
export function summarizeFields(keys: string[], counts: FieldCounts): FieldSummary {
  const densities: number[] = [];
  let notEvaluableCount = 0;
  for (const key of keys) {
    const c = counts[key];
    if (!c) continue;
    if (c.status === "counted") densities.push(c.measurement.densityPerMm);
    else notEvaluableCount++;
  }
  const mean =
    densities.length > 0 ? densities.reduce((sum, d) => sum + d, 0) / densities.length : null;
  return {
    countedCount: densities.length,
    notEvaluableCount,
    densities,
    meanDensity: mean == null ? null : Math.round(mean * 10) / 10,
  };
}

/**
 * 代表の記録を1つ選ぶ（レポートの観察画像に重ねる、旧い形の記録として残す、などに使う）。
 * 代表画像を数えていればそれ。無ければ、並び順で最初に数えた視野。
 */
export function representativeMeasurement(
  keys: string[],
  primaryKey: string | null,
  counts: FieldCounts,
): DensityMeasurement | null {
  const primary = primaryKey ? counts[primaryKey] : undefined;
  if (primary && primary.status === "counted") return primary.measurement;
  for (const key of keys) {
    const c = counts[key];
    if (c && c.status === "counted") return c.measurement;
  }
  return null;
}

/** いまある画像に無い鍵の記録を取り除く（画像を消したとき）。変わらなければ同じものを返す。 */
export function pruneFields(keys: string[], counts: FieldCounts): FieldCounts {
  const keep = new Set(keys);
  const entries = Object.entries(counts);
  if (entries.every(([key]) => keep.has(key))) return counts;
  return Object.fromEntries(entries.filter(([key]) => keep.has(key)));
}

/** 画像の並び順で渡された記録（数えていない画像は null）を、画像の鍵で引ける形にする。 */
export function countsByKey(
  keys: string[],
  byIndex: (FieldCount | null | undefined)[] | undefined,
): FieldCounts {
  const out: FieldCounts = {};
  keys.forEach((key, i) => {
    const c = byIndex?.[i];
    if (key && c) out[key] = c;
  });
  return out;
}

/** 画面の形 → 保存する形（keys は画像の保存先のパス、画像の並び順）。 */
export function toStoredFields(keys: string[], counts: FieldCounts): StoredDensityField[] {
  const out: StoredDensityField[] = [];
  for (const key of keys) {
    const c = counts[key];
    if (!c) continue;
    out.push(
      c.status === "counted"
        ? { imageKey: key, status: "counted", measurement: c.measurement }
        : { imageKey: key, status: "not_evaluable" },
    );
  }
  return out;
}

/** 保存する形 → 画面の形。 */
export function fromStoredFields(fields: StoredDensityField[]): FieldCounts {
  const out: FieldCounts = {};
  for (const f of fields) {
    if (f.status === "counted" && f.measurement) {
      out[f.imageKey] = { status: "counted", measurement: f.measurement };
    } else if (f.status === "not_evaluable") {
      out[f.imageKey] = { status: "not_evaluable" };
    }
  }
  return out;
}

/** 保存値を読むときの検査。形のおかしい項目は捨てる。 */
export function normalizeStoredFields(raw: unknown): StoredDensityField[] {
  if (!Array.isArray(raw)) return [];
  const out: StoredDensityField[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const r = item as Record<string, unknown>;
    if (typeof r.imageKey !== "string" || !r.imageKey || seen.has(r.imageKey)) continue;
    if (r.status === "not_evaluable") {
      out.push({ imageKey: r.imageKey, status: "not_evaluable" });
      seen.add(r.imageKey);
    } else if (r.status === "counted") {
      const measurement = normalizeMeasurement(r.measurement);
      if (!measurement) continue;
      out.push({ imageKey: r.imageKey, status: "counted", measurement });
      seen.add(r.imageKey);
    }
  }
  return out;
}

/**
 * 観察の記録から、視野の記録を取り出す。
 * 視野の記録が無い旧い観察（1枚だけ数えていたころ）は、その1枚を代表画像の視野として扱う。
 */
export function fieldsOfObservation(args: {
  storedFields: unknown;
  legacyMeasurement: DensityMeasurement | null;
  primaryImageKey: string | null;
}): StoredDensityField[] {
  const fields = normalizeStoredFields(args.storedFields);
  if (fields.length > 0) return fields;
  if (args.legacyMeasurement && args.primaryImageKey) {
    return [
      { imageKey: args.primaryImageKey, status: "counted", measurement: args.legacyMeasurement },
    ];
  }
  return [];
}

/**
 * 視野をまたいだ、ループの幅のまとめ（測れたループすべての平均と最大）。
 * 1本も測れていなければ null。
 */
export function loopWidthAcrossFields(
  measurements: DensityMeasurement[],
): { meanUm: number; maxUm: number; measuredCount: number } | null {
  const widths: number[] = [];
  for (const m of measurements) {
    for (const w of m.loopWidth?.widthsUm ?? []) if (w != null) widths.push(w);
  }
  if (widths.length === 0) return null;
  const mean = widths.reduce((sum, w) => sum + w, 0) / widths.length;
  return {
    meanUm: Math.round(mean * 10) / 10,
    maxUm: Math.max(...widths),
    measuredCount: widths.length,
  };
}
