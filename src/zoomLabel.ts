import type { DensityMeasurement } from "./densityCount";
import { isValidFrame, type FrameInfo } from "./scopeField";

// 保存・再読込とも、撮影情報のうち検証した数値だけを渡す。
export function photoFrame(f?: FrameInfo | null): FrameInfo | undefined {
  if (!isValidFrame(f) || !Number.isSafeInteger(f.frameWidth) || !Number.isSafeInteger(f.frameHeight) ||
      (f.cameraZoom != null && (!Number.isFinite(f.cameraZoom) || f.cameraZoom <= 0)) ||
      (f.digitalZoom != null && (!Number.isFinite(f.digitalZoom) || f.digitalZoom < 1 ||
        f.digitalZoom > 3 || f.fraction * f.digitalZoom < 0.999))) return;
  return {
    frameWidth:f.frameWidth, frameHeight:f.frameHeight, fraction:f.fraction, cameraZoom:f.cameraZoom ?? null,
    ...(f.digitalZoom != null ? {digitalZoom:f.digitalZoom} : {}),
  };
}

// 旧記録は同じ写真で数えたときの縦横寸法から復元。カメラの設定値は機種ごとに単位が違う。
export function zoomLabel(m?: DensityMeasurement | null, saved?: FrameInfo | null) {
  const frame = photoFrame(saved) ?? photoFrame(m?.frame);
  if (!frame) return "";
  let scale = frame.digitalZoom;
  if (scale == null && m && m.imageWidthPx > 0 && m.imageHeightPx > 0) {
    const cropHeight = frame.fraction * frame.frameWidth * m.imageHeightPx / m.imageWidthPx;
    const ratio = Math.max(1 / frame.fraction, frame.frameHeight / cropHeight);
    if (Number.isFinite(ratio) && ratio <= 3.05 && cropHeight <= frame.frameHeight * 1.01)
      scale = Math.round(ratio * 10) / 10;
  }
  const device = frame.cameraZoom != null ? "カメラ設定値 " + frame.cameraZoom : "";
  const zoom = scale != null && (scale > 1 || !device)
    ? (frame.digitalZoom == null && scale > 1 ? "撮影時のズーム 約" + scale.toFixed(1) : "ズーム " + scale) + "倍" : "";
  return [zoom, device].filter(Boolean).join("　");
}
