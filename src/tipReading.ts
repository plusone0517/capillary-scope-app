// 「数える」を開く前の参考値。確認済みの計測、評価、前回差とは分けて扱う。
import { distancePx, isWithinRange, lineAlongRow, pxToMm } from "./densityCount";
import { assessImageQuality } from "./imageQuality";
import { detectScaleBar, loadScaleLabelMm, type RgbaImage } from "./scaleDetect";
import { isValidFrame, loadFieldWidthMm, umPerPxFromField, type FrameInfo } from "./scopeField";
import { detectLoopTips, type TipDetection } from "./tipDetect";

export type TipReading =
  | { kind: "unclear" }
  | { kind: "image"; count: number }
  | { kind: "scale" | "scope"; count: number; lengthMm: number };

// 確認画面と同じ中央の範囲。密な部分に移動させない。
export function tipLine(det: TipDetection, width: number, height: number, um: number) {
  const row = det.row!;
  const above = Math.max(0, ...det.tips.map(t => row.slope * t.x + row.intercept - t.y));
  return lineAlongRow(row, width, height, um, above + (width / 400) * 7);
}

export function readTips(pixels: RgbaImage, frame?: FrameInfo | null): TipReading {
  const quality = assessImageQuality(pixels);
  if (!quality || quality.issues.length) return { kind: "unclear" };
  const det = detectLoopTips(pixels);
  if (!det.row || !det.tips.length) return { kind: "unclear" };
  const bar = detectScaleBar(pixels);
  const field = isValidFrame(frame) ? loadFieldWidthMm(frame) : null;
  const um = bar ? (loadScaleLabelMm() * 1000) / bar.lengthPx
    : frame && field ? umPerPxFromField(frame, pixels.width, field) : null;
  // 画像幅だけで記憶した校正値は自動提案には流用しない。
  if (!um || !Number.isFinite(um)) return { kind: "image", count: det.tips.length };
  const line = tipLine(det, pixels.width, pixels.height, um);
  const count = det.tips.filter(tip => isWithinRange(tip, line)).length;
  if (!count) return { kind: "unclear" };
  const lengthMm = pxToMm(distancePx(line.start, line.end), um);
  return { kind: bar ? "scale" : "scope", count, lengthMm };
}

export function cleanTipReading(reading?: TipReading): TipReading | undefined {
  if (!reading || reading.kind === "unclear") return reading;
  if (!Number.isInteger(reading.count) || reading.count <= 0) return undefined;
  if (reading.kind === "image") return reading;
  return (reading.kind === "scope" || reading.kind === "scale") &&
    Number.isFinite(reading.lengthMm) && reading.lengthMm > 0 ? reading : undefined;
}

export function tipText(reading: TipReading): string {
  if (reading.kind === "unclear") return "先端の列を読み取れませんでした";
  if (reading.kind === "image") return `画像全体の先端候補 ${reading.count}本（目盛り未確認）`;
  return `中央 ${reading.lengthMm.toFixed(2)} mmの先端候補 ${reading.count}本（${reading.kind === "scale" ? "画像の目盛り" : "登録した倍率"}）`;
}
