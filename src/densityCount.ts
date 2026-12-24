// 本数（密度）を「目盛り合わせ → 1mm の範囲 → 先端を数える」で記録するための計算。
//
// 経時比較の主軸は密度（本/mm）。数え方を全員でそろえるため、
// 「先端の列に沿った一定の長さの中にあるループの先端の数」を数える。
// 数えた点の位置も保存する（あとで自動計測の正解データとして使えるようにする）。
//
// 座標はすべて「元の画像のピクセル」。保存時は画像の幅・高さで割った 0〜1 の比にする。
import { normalizeLoopWidth, type StoredLoopWidth } from "./loopWidth";
import { isValidFrame, type FrameInfo } from "./scopeField";

export type Point = { x: number; y: number };

/** 保存する計測の記録（観察1件に1つ）。 */
export type TipChoice = "usual" | "follow" | "skip";
export type TipReview = { version:1; marks:(Point & {choice:TipChoice})[] };

export type DensityMeasurement = {
  /** 数えた先端のスタッフ確認。数え直したときは引き継がない。 */
  tipReview?: TipReview;
  method: "manual_tap";
  /** 数えた先端の位置（画像に対する 0〜1 の比）。 */
  points: Point[];
  /** 数えた範囲（線分）の両端（0〜1 の比）。 */
  line: { start: Point; end: Point };
  /** 目盛り合わせの値（元の画像の1ピクセルあたりの長さ μm）。 */
  umPerPx: number;
  /**
   * 目盛り合わせの出どころ。
   * - auto_scale: その画像に写っている目盛りを自動で読み取った（最も確か）。
   * - manual: その画像の上で人がなぞって合わせた。
   * - saved: その画像には目盛りが無く、前に合わせた値を使った（倍率が同じという前提）。
   * - scope_field: 登録したスコープの横幅と、撮影のときの情報から計算した（scopeField.ts）。
   * 旧い記録には無い。
   */
  calibrationSource?: CalibrationSource;
  /** 撮影のときの映像の情報（アプリで撮った画像だけ）。 */
  frame?: FrameInfo;
  /** scope_field のときに使った、スコープの画面の横幅（mm）。 */
  fieldWidthMm?: number;
  /** 計測した画像の元の大きさ（ピクセル）。 */
  imageWidthPx: number;
  imageHeightPx: number;
  /** 数えた範囲の長さ（mm）。 */
  lengthMm: number;
  /** 数えた本数。 */
  count: number;
  /** 密度（本/mm、小数1桁）。 */
  densityPerMm: number;
  /**
   * 自動で出した先端の候補（遠位列として見つけたもの全部。0〜1 の比）。
   * points は人が確かめた結果、こちらは自動の提案そのもの。
   * 2つを比べれば自動の精度を測れるので、捨てないこと。自動の提案を使わなかった記録には無い。
   */
  proposal?: { version: string; points: Point[] };
  /** 数えた画像の画質の目安（しきい値を見直すための記録）。読めなかった画像には無い。 */
  imageQuality?: {
    version: string;
    sharpness: number;
    vesselContrast: number;
    brightness: number;
    glarePct: number;
  };
  /**
   * 数えた先端ごとの「ループの幅」（points と同じ順。測り方は loopWidth.ts）。
   * 画素を読めなかった画像・ピントや写りの案内が出た画像では無い。
   */
  loopWidth?: StoredLoopWidth;
};

export type CalibrationSource = "auto_scale" | "manual" | "saved" | "scope_field";

export function distancePx(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * 目盛り合わせ：画像の上でなぞった線の長さ（ピクセル）と、その実際の長さ（mm）から
 * 1ピクセルあたりの長さ（μm）を出す。なぞった線が短すぎる・値が不正なら null。
 */
export function umPerPxFromLine(a: Point, b: Point, realLengthMm: number): number | null {
  const px = distancePx(a, b);
  if (!(realLengthMm > 0) || !Number.isFinite(realLengthMm)) return null;
  // 短すぎる線は誤差が大きいので受け付けない（20ピクセル未満）。
  if (px < 20) return null;
  return (realLengthMm * 1000) / px;
}

/** ピクセルの長さを mm にする。 */
export function pxToMm(px: number, umPerPx: number): number {
  return (px * umPerPx) / 1000;
}

/** 指定した長さ（mm）が画像の上で何ピクセルか。 */
export function mmToPx(mm: number, umPerPx: number): number {
  return (mm * 1000) / umPerPx;
}

/** 密度（本/mm、小数1桁）。長さが 0 以下なら null。 */
export function densityPerMm(count: number, lengthMm: number): number | null {
  if (!(lengthMm > 0)) return null;
  return Math.round((count / lengthMm) * 10) / 10;
}

/**
 * 数える範囲の最初の置き場所。標準は 1mm の水平な線を画像の中央に置く。
 * 画像の幅が 1mm に満たない場合は、画像の幅の 9 割を使う（その長さで割って本/mmにする）。
 */
export function defaultLine(
  imageWidthPx: number,
  imageHeightPx: number,
  umPerPx: number,
  targetMm = 1,
): { start: Point; end: Point } {
  const wanted = mmToPx(targetMm, umPerPx);
  const len = Math.min(wanted, imageWidthPx * 0.9);
  const cx = imageWidthPx / 2;
  const y = imageHeightPx * 0.4;
  return { start: { x: cx - len / 2, y }, end: { x: cx + len / 2, y } };
}

/**
 * 先端の列（y = slope × x + intercept）に沿って、数える範囲の線を置く。
 * 置き方は毎回同じにする：画像の左右の中央に、列の傾きに合わせて、長さ targetMm。
 * 線は先端より少し上（爪の側）に offsetPx だけずらし、先端が線に隠れないようにする。
 * どこを数えるかを人や自動の都合で選ばない（本数の多いところを選ぶと密度が高く出るため）。
 */
export function lineAlongRow(
  row: { slope: number; intercept: number },
  imageWidthPx: number,
  imageHeightPx: number,
  umPerPx: number,
  offsetPx: number,
  targetMm = 1,
): { start: Point; end: Point } {
  const norm = Math.hypot(1, row.slope);
  const ux = 1 / norm;
  const uy = row.slope / norm;
  // 横幅の 9 割に収まる長さまで。
  const len = Math.min(mmToPx(targetMm, umPerPx), (imageWidthPx * 0.9) / ux);
  const cx = imageWidthPx / 2;
  const cy = row.slope * cx + row.intercept - offsetPx;
  const line = {
    start: { x: cx - (ux * len) / 2, y: cy - (uy * len) / 2 },
    end: { x: cx + (ux * len) / 2, y: cy + (uy * len) / 2 },
  };
  // 上下にはみ出したら、画像の中に戻す。
  const minY = Math.min(line.start.y, line.end.y);
  const maxY = Math.max(line.start.y, line.end.y);
  const shift = minY < 0 ? -minY : maxY > imageHeightPx ? imageHeightPx - maxY : 0;
  return {
    start: { x: line.start.x, y: line.start.y + shift },
    end: { x: line.end.x, y: line.end.y + shift },
  };
}

/**
 * 点を線に垂直に下ろした位置（線の始点が 0、終点が 1）。線の長さが 0 なら null。
 */
export function positionAlong(p: Point, line: { start: Point; end: Point }): number | null {
  const dx = line.end.x - line.start.x;
  const dy = line.end.y - line.start.y;
  const len2 = dx * dx + dy * dy;
  if (!(len2 > 0)) return null;
  return ((p.x - line.start.x) * dx + (p.y - line.start.y) * dy) / len2;
}

/** 点が、線の範囲（始点から終点までの幅）の中にあるか。 */
export function isWithinRange(p: Point, line: { start: Point; end: Point }): boolean {
  const t = positionAlong(p, line);
  return t != null && t >= 0 && t <= 1;
}

/** 線を画像の中に収めたまま平行移動する。 */
export function moveLine(
  line: { start: Point; end: Point },
  dx: number,
  dy: number,
  imageWidthPx: number,
  imageHeightPx: number,
): { start: Point; end: Point } {
  const minX = Math.min(line.start.x, line.end.x);
  const maxX = Math.max(line.start.x, line.end.x);
  const minY = Math.min(line.start.y, line.end.y);
  const maxY = Math.max(line.start.y, line.end.y);
  const cdx = Math.max(-minX, Math.min(imageWidthPx - maxX, dx));
  const cdy = Math.max(-minY, Math.min(imageHeightPx - maxY, dy));
  return {
    start: { x: line.start.x + cdx, y: line.start.y + cdy },
    end: { x: line.end.x + cdx, y: line.end.y + cdy },
  };
}

/** 近くに既にある点（消す対象）を探す。なければ -1。 */
export function nearestPointIndex(points: Point[], p: Point, radiusPx: number): number {
  let best = -1;
  let bestD = radiusPx;
  points.forEach((q, i) => {
    const d = distancePx(p, q);
    if (d <= bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}

/** 画面で持っている値（ピクセル）から、保存する記録を組み立てる。 */
export function buildMeasurement(args: {
  points: Point[];
  line: { start: Point; end: Point };
  umPerPx: number;
  calibrationSource?: CalibrationSource;
  /** 撮影のときの映像の情報（アプリで撮った画像だけ）。 */
  frame?: FrameInfo | null;
  /** scope_field のときに使った横幅（mm）。 */
  fieldWidthMm?: number | null;
  imageWidthPx: number;
  imageHeightPx: number;
  /** 自動で出した候補（ピクセル）。出していなければ渡さない。 */
  proposal?: { version: string; points: Point[] } | null;
  /** 前の記録から引き継ぐ候補（すでに 0〜1 の比）。 */
  proposalStored?: DensityMeasurement["proposal"] | null;
  imageQuality?: DensityMeasurement["imageQuality"] | null;
  /** ループの幅（points と同じ順で測ったもの）。 */
  loopWidth?: StoredLoopWidth | null;
}): DensityMeasurement | null {
  const { points, line, umPerPx, imageWidthPx: w, imageHeightPx: h } = args;
  const lengthMm = pxToMm(distancePx(line.start, line.end), umPerPx);
  const density = densityPerMm(points.length, lengthMm);
  if (density == null || !(w > 0) || !(h > 0)) return null;
  const rel = (p: Point): Point => ({ x: p.x / w, y: p.y / h });
  return {
    method: "manual_tap",
    points: points.map(rel),
    line: { start: rel(line.start), end: rel(line.end) },
    umPerPx,
    ...(args.calibrationSource ? { calibrationSource: args.calibrationSource } : {}),
    ...(args.frame && isValidFrame(args.frame)
      ? {
          frame: {
            frameWidth: args.frame.frameWidth,
            frameHeight: args.frame.frameHeight,
            fraction: args.frame.fraction,
            cameraZoom: args.frame.cameraZoom ?? null,
          },
        }
      : {}),
    ...(args.calibrationSource === "scope_field" && args.fieldWidthMm
      ? { fieldWidthMm: args.fieldWidthMm }
      : {}),
    imageWidthPx: w,
    imageHeightPx: h,
    lengthMm: Math.round(lengthMm * 1000) / 1000,
    count: points.length,
    densityPerMm: density,
    ...(args.proposal
      ? { proposal: { version: args.proposal.version, points: args.proposal.points.map(rel) } }
      : args.proposalStored
        ? { proposal: args.proposalStored }
        : {}),
    ...(args.imageQuality ? { imageQuality: args.imageQuality } : {}),
    ...(args.loopWidth && args.loopWidth.widthsUm.length === points.length
      ? { loopWidth: args.loopWidth }
      : {}),
  };
}

/* ---------- 目盛り合わせの保存（端末ごと・画像の幅ごと） ---------- */

const CALIBRATION_KEY = "capillary-scope-calibration";

/**
 * 目盛り合わせは「同じスコープ・同じ倍率・同じ解像度」の間だけ有効。
 * 解像度（画像の幅）が変わると 1ピクセルあたりの長さが変わるため、幅ごとに覚える。
 */
export function loadCalibration(imageWidthPx: number, storage: Storage | null = safeStorage()): number | null {
  try {
    const raw = storage?.getItem(CALIBRATION_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, unknown>;
    const v = map[String(imageWidthPx)];
    return typeof v === "number" && v > 0 && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

export function saveCalibration(
  imageWidthPx: number,
  umPerPx: number,
  storage: Storage | null = safeStorage(),
): void {
  try {
    const raw = storage?.getItem(CALIBRATION_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    map[String(imageWidthPx)] = umPerPx;
    storage?.setItem(CALIBRATION_KEY, JSON.stringify(map));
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

// 番号だけでは数え直しや並び替えを見分けられないため、保存した位置も照合する。
export function checkedTips(m:DensityMeasurement):TipReview | null {
  const v=m.tipReview;
  if (!v || v.version!==1 || !Array.isArray(v.marks) || !m.count ||
      m.count!==m.points.length || v.marks.length!==m.count) return null;
  const positions=new Set<string>();
  const marks:TipReview["marks"]=[];
  for(const [i,{x,y}] of m.points.entries()){
    const mark=v.marks[i];
    const key=x+","+y;
    if(!mark || x!==mark.x || y!==mark.y || ![x,y].every(n=>Number.isFinite(n)&&n>=0&&n<=1) ||
       positions.has(key) || !["usual","follow","skip"].includes(mark.choice)) return null;
    positions.add(key);
    marks.push({x,y,choice:mark.choice});
  }
  return {version:1,marks};
}

/** 記録の形として正しいかを確かめて返す（保存値の読み込み用）。不正なら null。 */
export function normalizeMeasurement(raw: unknown): DensityMeasurement | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const isPoint = (p: unknown): p is Point =>
    typeof p === "object" && p !== null &&
    typeof (p as Point).x === "number" && typeof (p as Point).y === "number";
  const line = r.line as { start?: unknown; end?: unknown } | undefined;
  if (
    r.method !== "manual_tap" ||
    !Array.isArray(r.points) || !r.points.every(isPoint) ||
    !line || !isPoint(line.start) || !isPoint(line.end) ||
    typeof r.umPerPx !== "number" || typeof r.imageWidthPx !== "number" ||
    typeof r.imageHeightPx !== "number" || typeof r.lengthMm !== "number" ||
    typeof r.count !== "number" || typeof r.densityPerMm !== "number"
  )
    return null;
  const m = { ...r } as unknown as DensityMeasurement;
  // ループの幅は、形が正しく、数が先端と合うときだけ残す。
  const lw = normalizeLoopWidth(r.loopWidth);
  if (lw && lw.widthsUm.length === m.points.length) m.loopWidth = lw;
  else delete m.loopWidth;
  const review=checkedTips(m);
  if(review)m.tipReview=review;
  else delete m.tipReview;
  return m;
}
