export type Kymograph = {
  data: Float32Array; // width * frames、グレースケール 0..255
  width: number;
  frames: number;
  fps: number;
  durationSec: number;
  /**
   * 解析用ピクセル1つが、元の動画の何ピクセルにあたるか（元の幅÷解析幅）。
   * 傾き（解析ピクセル/フレーム）を元の動画のピクセル基準に戻すために使う。
   * 校正値（μm/px）は元の動画のピクセルあたりの値なので、速度も
   * 元のピクセル基準でないと mm/秒への換算がずれる。
   */
  pxScale: number;
};

/** 縞の整合（時空間画像を傾けて重ねたときのプロファイルの分散）が最大になる傾きを探す。 */
export function estimateSlope(kymo: Kymograph): number | null {
  const { data, width: w, frames: h } = kymo;
  if (w < 8 || h < 20 || data.length !== w*h) return null;

  const score = (s: number): number => {
    // 傾きが大きい候補では、変位が線の長さを超える前の時間窓だけを使う
    // （窓が短すぎる候補は評価しない）。
    const tMax =
      Math.abs(s) < 0.001
        ? h
        : Math.min(h, Math.floor((w * 0.9) / Math.abs(s)));
    if (tMax < 20) return -1;
    const prof = new Float32Array(w);
    const cnt = new Float32Array(w);
    for (let t = 0; t < tMax; t++) {
      const offset = s * t;
      const rowBase = t * w;
      for (let x = 0; x < w; x++) {
        const srcX = x + offset;
        if (srcX < 0 || srcX > w - 1) continue;
        const x0 = Math.floor(srcX);
        const fx = srcX - x0;
        const a = data[rowBase + x0] ?? 0;
        const b = data[rowBase + Math.min(x0 + 1, w - 1)] ?? 0;
        prof[x] = (prof[x] ?? 0) + a * (1 - fx) + b * fx;
        cnt[x] = (cnt[x] ?? 0) + 1;
      }
    }
    let n = 0;
    let mean = 0;
    for (let x = 0; x < w; x++) {
      const c = cnt[x] ?? 0;
      if (c > tMax * 0.5) {
        mean += (prof[x] ?? 0) / c;
        n++;
      }
    }
    if (n < 4) return -1;
    mean /= n;
    let variance = 0;
    for (let x = 0; x < w; x++) {
      const c = cnt[x] ?? 0;
      if (c > tMax * 0.5) {
        const d = (prof[x] ?? 0) / c - mean;
        variance += d * d;
      }
    }
    return variance / n;
  };

  let best = 0;
  let bestScore = -1;
  for (let s = -12; s <= 12.0001; s += 0.25) {
    const sc = score(s);
    if (sc > bestScore) {
      bestScore = sc;
      best = s;
    }
  }
  for (let s = best - 0.25; s <= best + 0.2501; s += 0.02) {
    const sc = score(s);
    if (sc > bestScore) {
      bestScore = sc;
      best = s;
    }
  }
  return bestScore > 0 && Number.isFinite(bestScore) ? best : null;
}

// Use the real sampling times: removing duplicate video frames need not remove
// an equal number from each third of the recording.
export function segmentSpeeds(k: Kymograph, timestamps: number[]): number[] | undefined {
  if (!(k.durationSec>0) || k.frames < 60 || timestamps.length !== k.frames ||
      !(k.pxScale > 0) || !timestamps.every((t,i)=>Number.isFinite(t) && t>=0 &&
        t<=k.durationSec && (!i || t>timestamps[i-1]))) return;
  const estimates:number[]=[];
  let start = 0;
  for (let i=1; i<=3; i++) {
    const endTime=k.durationSec*i/3;
    let end=start;
    while(end<k.frames && (i===3 || timestamps[end]<endTime)) end++;
    const n=end-start;
    if (n<20) return;
    const span = timestamps[end-1]-timestamps[start];
    if (span < k.durationSec/4) return;
    const fps = (n-1)/span;
    const data=k.data.subarray(start*k.width,end*k.width);
    const slope=estimateSlope({...k,data,frames:n,fps,durationSec:span});
    if (slope==null || Math.abs(slope)<0.01 || Math.abs(slope)>=12) return;
    estimates.push(Math.abs(slope)*fps*k.pxScale);
    start=end;
  }
  return estimates;
}

export function flowText(values:number[] | undefined, scale:number|null) {
  if (!Array.isArray(values) || values.length !== 3 ||
      !values.every(v=>Number.isFinite(v) && v>0)) return null;
  const calibrated=scale!=null && Number.isFinite(scale) && scale>0;
  const factor=calibrated ? scale/1000 : 1;
  const fmt=(v:number) => (v*factor).toFixed(calibrated?2:1);
  const unit = calibrated ? " mm/秒" : " ピクセル/秒";
  return "動画を3区間に分けた自動推定値は、前半から順に"+values.map(fmt).join("、")+unit+
    "です。最大値と最小値の差は"+fmt(Math.max(...values)-Math.min(...values))+unit+"です。";
}
