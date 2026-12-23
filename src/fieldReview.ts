import type { ObservationRecord as Visit } from "./api";
import { conditionWarnings, unverifiedConditions, formatSigned } from "./compare";
import { readCheck } from "./flowSegments";
import { positionAlong, type DensityMeasurement, type Point } from "./densityCount";
import { fromStoredFields, summarizeFields } from "./densityFields";
import type { TrendInput } from "./trend";

// Staff explicitly pairs two fields. The reference is never used to fetch media.
export type FieldLink = { previousId: string; before: string; after: string };

export function cleanLinks(raw: unknown, keys: string[], saved = keys): FieldLink[] {
  const result: FieldLink[] = [];
  if (!Array.isArray(raw)) return result;
  for (const link of raw) {
    if (!link || typeof link !== "object") continue;
    const { previousId, before, after } = link;
    if (![previousId, before, after].every(x => typeof x === "string" && x.length > 0 && x.length <= 1024)) continue;
    const id = saved[keys.indexOf(after)];
    if (!id || result.some(p => p.before === before || p.after === id || p.previousId !== previousId)) continue;
    result.push({ previousId, before, after: id });
    if (result.length === 5) break;
  }
  return result;
}

export function measurements(obs: Visit) {
  const keys = obs.images.map(i => i.id);
  const counts = fromStoredFields(obs.densityFields ?? []);
  const summary = summarizeFields(keys, counts);
  const fields = new Map<string, DensityMeasurement>();
  if (summary.meanDensity == null || summary.meanDensity !== obs.densityPerMm) return fields;
  for (const key of keys) {
    const field = counts[key];
    if (field?.status !== "counted") continue;
    const m = field.measurement;
    if (m.count === m.points.length && m.count >= 0 && m.densityPerMm >= 0 &&
        [m.umPerPx, m.imageWidthPx, m.imageHeightPx, m.lengthMm].every(x => x > 0 && Number.isFinite(x)) &&
        Number.isFinite(m.densityPerMm)) fields.set(key, m);
  }
  return fields;
}

function stats(values: number[]) {
  if (!values.length) return null;
  return { n: values.length, min: Math.round(Math.min(...values)), max: Math.round(Math.max(...values)),
    mean: Math.round(values.reduce((a, b) => a + b, 0) / values.length) };
}

// Project confirmed tips onto the actual counting line in pixel coordinates.
// Never measure the margins of a field or connect adjacent photographs.
export function geometry(m: DensityMeasurement) {
  const px = (p: Point) => ({ x: p.x * m.imageWidthPx, y: p.y * m.imageHeightPx });
  const line = { start: px(m.line.start), end: px(m.line.end) };
  const widths = m.loopWidth?.widthsUm ?? [];
  const width = stats(widths.length !== m.points.length ? [] :
    widths.filter((n): n is number => n != null && n > 0 && Number.isFinite(n)));
  const ordered = m.points.flatMap((p, i) => {
    const t = positionAlong(px(p), line);
    return t != null && t >= 0 && t <= 1 ? [{ t, number: i + 1 }] : [];
  }).sort((a,b) => a.t - b.t);
  const gaps = ordered.slice(1).map((p, i) => ({
    from: ordered[i].number, to: p.number, start: ordered[i].t, end: p.t,
    um: (p.t - ordered[i].t) * m.lengthMm * 1000,
  }));
  const spacing = ordered.length === m.count && gaps.every(g => g.um > 0 && Number.isFinite(g.um))
    ? stats(gaps.map(g => g.um)) : null;
  const largest = spacing && spacing.max > spacing.min ? gaps.filter(g => Math.round(g.um) === spacing.max) : [];
  return { width, spacing, positions:spacing ? ordered : [], widest: largest.length === 1 ? largest[0] : null };
}

export function linkedFields(a: Visit, b: Visit) {
  if (!a.patientId || a.patientId !== b.patientId || a.id === b.id || !a.finger || a.finger !== b.finger) return [];
  const left = measurements(a);
  const right = measurements(b);
  return cleanLinks(b.fieldLinks, b.images.map(i=>i.id)).flatMap(link => {
    const i = a.images.findIndex(img => img.id === link.before);
    const j = b.images.findIndex(img => img.id === link.after);
    if (link.previousId !== a.id || i < 0 || j < 0) return [];
    const first = left.get(link.before);
    const last = right.get(link.after);
    const issue = !first || !last ? "両方の本数を確認できません" :
      !first.calibrationSource || !last.calibrationSource ||
      first.calibrationSource === "saved" || last.calibrationSource === "saved" ? "目盛りの再確認が必要です" :
      first.lengthMm.toFixed(2) !== last.lengthMm.toFixed(2) ? "数えた範囲の長さが異なります" :
      first.frame && last.frame && (first.frame.cameraZoom !== last.frame.cameraZoom ||
        first.frame.fraction !== last.frame.fraction) ? "撮影倍率が異なります" :
      conditionWarnings(a,b).length ? "撮影条件が異なります" : null;
    return [{ i, j, first, last, issue, diff: !issue && first && last
      ? Number((last.densityPerMm - first.densityPerMm).toFixed(1)) : null }];
  }).sort((x,y) => x.j-y.j);
}

export function comparison(a: Visit, b: Visit) {
  const firstVideo=readCheck(a.flowCheck),nextVideo=readCheck(b.flowCheck);
  const firstTrace=firstVideo?.trace,lastTrace=nextVideo?.trace;
  // For two older recordings preserve the original comparison. A new analysis
  // cannot establish equivalence to a legacy recording with no capture size.
  const compatible=(!firstTrace&&!lastTrace)||!!(firstTrace&&lastTrace&&
    firstTrace.algorithm===lastTrace.algorithm&&firstTrace.sourceW===lastTrace.sourceW&&
    firstTrace.sourceH===lastTrace.sourceH);
  const warnings = conditionWarnings(a,b);
  const missing = unverifiedConditions(a,b);
  const pairs = linkedFields(a,b);
  const verified = pairs.filter(p => !p.issue);
  const all = verified.length > 0 && verified.length === measurements(a).size && verified.length === measurements(b).size;
  const same = !warnings.length && !!a.finger && a.finger === b.finger;
  const assessment = !same ? "撮影条件が異なるため、各回の記録を別々にご覧ください。" :
    !pairs.length ? "撮影位置は未確認です。写真ごとに見える範囲が異なる場合があります。" :
    "同じ場所と確認した写真が" + pairs.length + "組あります。" +
    (all ? "" : verified.length ? "比較できる組だけに本数の差を表示します。" : "計測条件がそろっていないため本数の差は表示していません。");
  return { pairs, assessment, all, missing,
    densityDelta: same && !missing.length && all,
    speedDelta: same && !missing.length && all && a.flowSpeedMethod==="auto" && b.flowSpeedMethod==="auto" &&
      compatible && firstVideo?.issue==="ok" && nextVideo?.issue==="ok" &&
      a.calibrationUmPerPx != null && a.calibrationUmPerPx > 0 && a.calibrationUmPerPx === b.calibrationUmPerPx };
}

export function fieldSentence(a: Visit, b: Visit) {
  const { pairs, assessment, missing } = comparison(a,b);
  const values = pairs.filter(p => p.diff != null);
  if (!values.length) return assessment;
  const changes = values.map(p => "今回の画像" + (p.j+1) + "は" +
    (p.diff === 0 ? "前回と同じ本数" : "前回と比べて" + formatSigned(p.diff!,1) + "本/mm"));
  return assessment + changes.join("、") + "でした。" +
    (missing.length ? "撮影条件に未確認の項目があり、数値は参考です。" : "");
}

export function milestones(history: TrendInput[], previous: Visit | null | undefined, current: Visit) {
  if (!previous) return [];
  const first = history.filter(r => r.id !== current.id && r.id !== previous.id &&
    (r.observedAt < previous.observedAt || (r.observedAt === previous.observedAt && r.id < previous.id)))
    .sort((a,b) => a.observedAt.localeCompare(b.observedAt) || a.id.localeCompare(b.id))[0];
  return first ? [
    {title: "初回", time: first.observedAt, value: first.value},
    {title: "前回", time: previous.observedAt, value: previous.densityPerMm},
    {title: "今回", time: current.observedAt, value: current.densityPerMm},
  ] : [];
}
