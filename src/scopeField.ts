// スコープの「画面の横幅（実際には何mmか）」から、画像ごとの目盛り（1ピクセルの長さ）を計算する。
//
// ねらい：スコープの倍率は決まっているので、ズームなしの画面の横幅が実際に何mmかを
// 1回だけ登録すれば、あとは撮影のたびに、その画像の1ピクセルの長さを計算できる。
// アプリのズーム（中央を切り出す）で撮っても、切り出した割合を計算に入れるので合う。
// 画像に目盛りが写っていなくても（ズームで目盛りが外に出ても）長さが分かる。
//
// 以前は「画像の幅ごとに覚えた値」を使っていたが、ズームして撮った画像が
// ズームなしの画像と同じ幅で保存されることがあり、その場合に長さが黙ってずれた。
// アプリで撮った画像には撮影のときの情報（FrameInfo）を持たせ、こちらの計算を使う。
//
// 登録する値は、映像の解像度ごとに分ける（解像度の設定によって、写る範囲が変わる
// カメラがあるため）。カメラ側のズームを使っているときは、その値ごとにも分ける。
// 同じ端末で別のスコープに替えたときは、目盛りを合わせ直すと登録が書き換わる。
//
// 分かっていないこと：このスコープは液体レンズでピントを合わせる。ピントの位置で
// 写る大きさがわずかに変わる可能性があるが、実機では確かめていない。
// 目盛りが写った画像を開いたとき、登録した値と大きく違えば画面に知らせる。

/** 撮影のときの映像の情報（その画像が、スコープの画面のどれだけを写したものか）。 */
export type FrameInfo = {
  /** 元の映像の解像度（ピクセル）。 */
  frameWidth: number;
  frameHeight: number;
  /** 画像の横幅が、映像の横幅のうちどれだけか（ズームなし＝1、2倍のズーム＝0.5）。 */
  fraction: number;
  /** カメラ側のズームの値（使っていない・いちばん小さい値のときは null）。 */
  cameraZoom?: number | null;
  /** 撮影時のアプリ拡大率。画像の寸法・撮影順から推測しない。 */
  digitalZoom?: number;
};

const FIELD_KEY = "capillary-scope-field-width";

/** 登録を分ける単位（映像の解像度と、カメラ側のズームの値）。 */
export function fieldKey(frame: FrameInfo): string {
  const zoom = frame.cameraZoom != null ? `@${frame.cameraZoom}` : "";
  return `${frame.frameWidth}x${frame.frameHeight}${zoom}`;
}

export function isValidFrame(frame: FrameInfo | null | undefined): frame is FrameInfo {
  return Boolean(
    frame &&
      frame.frameWidth > 0 &&
      frame.frameHeight > 0 &&
      Number.isFinite(frame.fraction) &&
      frame.fraction > 0 &&
      frame.fraction <= 1.0001,
  );
}

/** 登録した横幅から、その画像の1ピクセルの長さ（µm）を出す。 */
export function umPerPxFromField(
  frame: FrameInfo,
  imageWidthPx: number,
  fieldWidthMm: number,
): number | null {
  if (!isValidFrame(frame) || !(imageWidthPx > 0) || !(fieldWidthMm > 0)) return null;
  return (fieldWidthMm * 1000 * frame.fraction) / imageWidthPx;
}

/** 目盛り合わせの値（その画像の1ピクセルの長さ）から、画面全体の横幅（mm）を出す。 */
export function fieldWidthFromCalibration(
  frame: FrameInfo,
  imageWidthPx: number,
  umPerPx: number,
): number | null {
  if (!isValidFrame(frame) || !(imageWidthPx > 0) || !(umPerPx > 0)) return null;
  return (umPerPx * imageWidthPx) / (1000 * frame.fraction);
}

/** 2つの横幅が、同じとみなせる範囲（5%）に収まっているか。 */
export function sameField(a: number, b: number): boolean {
  return a > 0 && b > 0 && Math.abs(a - b) / Math.max(a, b) <= 0.05;
}

/** 縦横の比が、同じとみなせる範囲（2%）に収まっているか。 */
export function sameAspect(w1: number, h1: number, w2: number, h2: number): boolean {
  if (!(w1 > 0 && h1 > 0 && w2 > 0 && h2 > 0)) return false;
  const a = w1 / h1;
  const b = w2 / h2;
  return Math.abs(a - b) / Math.max(a, b) <= 0.02;
}

export function loadFieldWidthMm(
  frame: FrameInfo,
  storage: Storage | null = safeStorage(),
): number | null {
  try {
    const raw = storage?.getItem(FIELD_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, unknown>;
    const v = map[fieldKey(frame)];
    return typeof v === "number" && v > 0 && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

export function saveFieldWidthMm(
  frame: FrameInfo,
  fieldWidthMm: number,
  storage: Storage | null = safeStorage(),
): void {
  if (!(fieldWidthMm > 0) || !Number.isFinite(fieldWidthMm)) return;
  try {
    const raw = storage?.getItem(FIELD_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    map[fieldKey(frame)] = Math.round(fieldWidthMm * 10000) / 10000;
    storage?.setItem(FIELD_KEY, JSON.stringify(map));
  } catch {
    // 保存できなくても、この画面を開いている間は使える。
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * 画像に重ねる目盛りの長さを選ぶ。画像の横幅の 3 割に収まる、きりのよい長さ。
 * 収まるものが無ければ null。
 */
export function pickScaleBar(
  imageWidthPx: number,
  umPerPx: number,
): { lengthUm: number; lengthPx: number; label: string } | null {
  if (!(imageWidthPx > 0) || !(umPerPx > 0)) return null;
  const candidates = [1000, 500, 200, 100, 50, 20, 10];
  for (const lengthUm of candidates) {
    const lengthPx = lengthUm / umPerPx;
    if (lengthPx <= imageWidthPx * 0.3) {
      const label = lengthUm >= 100 ? `${lengthUm / 1000} mm` : `${lengthUm} µm`;
      return { lengthUm, lengthPx, label };
    }
  }
  return null;
}
