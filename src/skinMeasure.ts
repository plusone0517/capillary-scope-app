// 肌の画像から、自動の候補を出すための読み取り（試作・暫定）。
//
// いま候補を出すのは2つだけ:
//   - 毛穴の目立ち … まわりより暗い小さな点の面積の割合
//   - 赤み         … まわりよりはっきり赤い部分の面積の割合（「ある」「少しある」のときだけ候補にする）
// 色の絶対値（どのくらい赤いか・黄色いか）は使わない。スコープの照明で画像全体の色みが変わるため
// （2026-11-29、手元の肌の画像1枚は全体が青みに寄っていた）。全体が一様に赤い肌は、この方法では拾えない。
// キメ・乾燥のサイン・頭皮の項目は、確かめられる画像がまだ無いので候補を出さない。
//
// **しきい値は、肌の画像1枚と作った画像から仮に決めた値。当たり具合はまだ分かっていない。**
// アプリで撮った画像が集まったら見直す。そのとき版（SKIN_MEASURE_VERSION）を上げる。

export const SKIN_MEASURE_VERSION = "provisional-2026-11-29";

export type PixelImage = { width: number; height: number; data: Uint8ClampedArray | number[] };

export type SkinMeasures = {
  version: string;
  /** 候補を出せる画像か。 */
  usable: boolean;
  /** 出せない理由（反射が多い／ピントが合っていない／暗い）。 */
  reason?: "glare" | "blur" | "dark";
  /** 反射の面積の割合（%）。 */
  glarePct: number;
  /** ピントの目安（明るさのラプラシアンの分散）。 */
  sharpness: number;
  /** 暗い小さな点（毛穴らしい点）の面積の割合（%）。 */
  porePct: number;
  /** まわりよりはっきり赤い部分の面積の割合（%）。 */
  redPatchPct: number;
};

export const SKIN_MEASURE_LIMITS = {
  glareMaxPct: 30,
  sharpnessMin: 5,
  darkMeanL: 15,
  /** 毛穴：この割合（%）以上で「やや目立つ」「目立つ」。 */
  poreSome: 1,
  poreMany: 3,
  /** 赤み：この割合（%）以上で「少しある」「ある」。 */
  redSome: 5,
  redMany: 10,
};

function toLab(r: number, g: number, b: number): [number, number, number] {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const R = lin(r);
  const G = lin(g);
  const B = lin(b);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const fy = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const fz = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** (2r+1)×(2r+1) の平均。端は、画像の中に収まる範囲で平均する。 */
function boxMean(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += src[y * w + x]!;
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1]! + row;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const sum =
        integral[y1 * (w + 1) + x1]! -
        integral[y0 * (w + 1) + x1]! -
        integral[y1 * (w + 1) + x0]! +
        integral[y0 * (w + 1) + x0]!;
      out[y * w + x] = sum / ((y1 - y0) * (x1 - x0));
    }
  }
  return out;
}

/** つながった部分ごとの大きさを見て、範囲に入る部分の画素数の合計を返す（4方向でつながりを見る）。 */
function keptArea(mask: Uint8Array, w: number, h: number, minSize: number, maxSize: number): number {
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  let total = 0;
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || seen[start]) continue;
    let size = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length > 0) {
      const p = stack.pop()!;
      size++;
      const x = p % w;
      const y = (p - x) / w;
      if (x > 0 && mask[p - 1] && !seen[p - 1]) (seen[p - 1] = 1), stack.push(p - 1);
      if (x < w - 1 && mask[p + 1] && !seen[p + 1]) (seen[p + 1] = 1), stack.push(p + 1);
      if (y > 0 && mask[p - w] && !seen[p - w]) (seen[p - w] = 1), stack.push(p - w);
      if (y < h - 1 && mask[p + w] && !seen[p + w]) (seen[p + w] = 1), stack.push(p + w);
    }
    if (size >= minSize && size <= maxSize) total += size;
  }
  return total;
}

/**
 * 画像を読み取る。横幅480ピクセル前後に縮めた画像を渡す（点の大きさの範囲を、その大きさで決めてあるため）。
 */
export function measureSkinImage(img: PixelImage): SkinMeasures {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const L = new Float32Array(n);
  const A = new Float32Array(n);
  const glare = new Float32Array(n);
  let sumL = 0;
  for (let i = 0; i < n; i++) {
    const r = data[i * 4]!;
    const g = data[i * 4 + 1]!;
    const b = data[i * 4 + 2]!;
    const [l, a] = toLab(r, g, b);
    L[i] = l;
    A[i] = a;
    sumL += l;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    // 反射：明るくて色の無いところ。
    glare[i] = l > 88 && (mx - mn) / Math.max(mx, 1) < 0.18 ? 1 : 0;
  }
  // 反射のまわりも外す。
  const glareNear = boxMean(glare, w, h, 2);
  const valid = new Uint8Array(n);
  let validCount = 0;
  let glareCount = 0;
  for (let i = 0; i < n; i++) {
    if (glareNear[i]! > 0) glareCount++;
    else if (L[i]! >= 12) {
      valid[i] = 1;
      validCount++;
    }
  }

  // ピントの目安。
  let lapSum = 0;
  let lapSq = 0;
  let lapN = 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const v = L[p - 1]! + L[p + 1]! + L[p - w]! + L[p + w]! - 4 * L[p]!;
      lapSum += v;
      lapSq += v * v;
      lapN++;
    }
  const sharpness = lapN > 0 ? lapSq / lapN - (lapSum / lapN) ** 2 : 0;

  const glarePct = (glareCount / n) * 100;
  const base = { version: SKIN_MEASURE_VERSION, glarePct, sharpness };
  const none = { porePct: 0, redPatchPct: 0 };
  if (sumL / n < SKIN_MEASURE_LIMITS.darkMeanL) return { ...base, ...none, usable: false, reason: "dark" };
  if (glarePct > SKIN_MEASURE_LIMITS.glareMaxPct || validCount < n * 0.3)
    return { ...base, ...none, usable: false, reason: "glare" };
  if (sharpness < SKIN_MEASURE_LIMITS.sharpnessMin) return { ...base, ...none, usable: false, reason: "blur" };

  // 毛穴らしい点：まわり（15×15の平均）より暗い、小さなまとまり。
  const localL = boxMean(L, w, h, 7);
  const poreMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) poreMask[i] = valid[i] && localL[i]! - L[i]! > 6 ? 1 : 0;
  const porePct = (keptArea(poreMask, w, h, 6, 250) / validCount) * 100;

  // まわりよりはっきり赤い部分：赤みの値が、画像の真ん中の値より大きく上にある、ある程度の大きさのまとまり。
  const sample: number[] = [];
  for (let i = 0; i < n; i += 7) if (valid[i]) sample.push(A[i]!);
  sample.sort((p, q) => p - q);
  const median = sample.length > 0 ? sample[Math.floor(sample.length / 2)]! : 0;
  const redMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) redMask[i] = valid[i] && A[i]! - median > 7 ? 1 : 0;
  const redPatchPct = (keptArea(redMask, w, h, 40, n) / validCount) * 100;

  return { ...base, usable: true, porePct, redPatchPct };
}

/** 読み取りから出す、肌の項目の候補（項目のID → 段階のID）。出せない項目は入れない。 */
export function skinCandidates(m: SkinMeasures): Record<string, string> {
  if (!m.usable) return {};
  const out: Record<string, string> = {};
  out.pores =
    m.porePct >= SKIN_MEASURE_LIMITS.poreMany ? "high" : m.porePct >= SKIN_MEASURE_LIMITS.poreSome ? "mid" : "low";
  // 赤みは「ある」「少しある」のときだけ（一様に赤い肌を「ない」と出さないため）。
  if (m.redPatchPct >= SKIN_MEASURE_LIMITS.redMany) out.redness = "high";
  else if (m.redPatchPct >= SKIN_MEASURE_LIMITS.redSome) out.redness = "mid";
  return out;
}
