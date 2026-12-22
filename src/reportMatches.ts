import type { AiPatternCandidate } from "./api";
import type { AggregatedCandidate, AnalyzedImageInput } from "./aiAnalysis";
import { patternNumberByCode } from "./patterns";

// imageKey は撮影中はプレビューの識別子、保存後はこの観察の画像の保存先。
// 座標・理由・確からしさは常に同じ1枚のものを組にする。
export type PatternMatch = AiPatternCandidate & {
  imageKey: string;
  hitFrames: number;
  totalFrames: number;
  partial: boolean;
};

export function selectedMatches(
  candidates: AggregatedCandidate[], selected: string[], partial: ReadonlySet<string>,
): PatternMatch[] {
  return candidates.filter(c => selected.includes(c.code)).map(c => ({
    imageKey: c.sourcePreviewUrl, code: c.code, reason: c.reason,
    confidence: c.bestConfidence, location: c.location,
    hitFrames: c.hitFrames, totalFrames: c.totalFrames, partial: partial.has(c.sourcePreviewUrl),
  }));
}

// 同じ動画の場面から複数の型を採用しても、照合用の静止画は1枚だけ。
// 動画自体は共有せず、通常の写真の枚数・本数の平均にも入れない。
export function matchedFrames(frames: AnalyzedImageInput[], matches: PatternMatch[]) {
  return frames.flatMap((frame, i) =>
    matches.some(m => m.imageKey === frame.previewUrl)
      ? [{ ...frame, patternFrame: i + 1 }] : []);
}

export function cleanMatches(
  raw: unknown, selected: string[], keys: string[], storedKeys: string[] = keys,
): PatternMatch[] {
  if (!Array.isArray(raw)) return [];
  const out: PatternMatch[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { imageKey, code, confidence, location, reason, hitFrames, totalFrames, partial } = item;
    const key = typeof imageKey === "string" && imageKey ? storedKeys[keys.indexOf(imageKey)] : null;
    if (!key || !Object.hasOwn(patternNumberByCode, code) || !selected.includes(code) ||
        out.some(m => m.code === code) || !["high", "medium", "low"].includes(confidence) ||
        !Number.isInteger(hitFrames) || !Number.isInteger(totalFrames) ||
        hitFrames < 1 || hitFrames > totalFrames || totalFrames > 5) continue;
    const percent = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100;
    out.push({
      imageKey: key, code, confidence, hitFrames, totalFrames, partial: partial === true,
      reason: typeof reason === "string" ? reason.trim().slice(0, 300) : "",
      location: location && percent(location.x) && percent(location.y)
        ? { x: location.x, y: location.y } : null,
    });
  }
  return out;
}
