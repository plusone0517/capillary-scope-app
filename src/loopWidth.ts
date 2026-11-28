// 数えた先端ごとに「ループの幅」を測る。
//
// 何を測っているか：先端のすぐ下で、ループを横切ったときの外側の幅（µm）。
// このスコープの画像では、ループの2本の脚が1本の帯に重なって写ることが多い。
// そのため、ここで測れるのは「ループ全体の外側の幅」であって、
// 論文でいう「先端の太さ（血管1本の太さ。20µm未満＝通常、50µm以上＝巨大）」とは別の値。
// 20µm・50µm の基準をこの値に当てはめないこと（通常のループでも外側の幅は 40µm 前後ある）。
//
// 方法：
//  1. 先端から下へ、12〜65µm の範囲を一定の間隔で横に切る。
//  2. 切った線ごとに、血管らしさの信号（vesselSignal.ts と同じ式）の山を見つけ、
//     山の高さの半分になる両側の位置の間を幅とする（半値幅）。
//  3. 帯の中心をたどって傾きを出し、傾きのぶんを補正する（帯に垂直な幅にする）。
//  4. 幅の中央値をそのループの幅とする。
//  5. 幅の広いループ（85µm 以上ありそうなもの）は、先端の丸みの中を測ると狭く出るので、
//     丸みの下（幅の半分ほど下）から測り直す。
//
// 測らない（null を返す）場合：
//  - 反射が帯にかかっている、帯の外側で信号が下がりきらない（隣とつながっている）、
//    別の先端が同じ帯の中にある、画像の端で切れている、色の差が小さすぎる。
//  - 帯のすぐ外（25µm 以内）にもう1本の血管がある。ループの2本の脚が分かれて写っている画像で、
//    そのまま測ると「脚1本の太さ」になってしまい、重なって写った画像の「外側の幅」と混ざるため。
//    （脚が分かれて写る画像では、論文どおりの「血管1本の太さ」を測れる。別の測り方として今後作る。）
//  - 使える線が半分に満たない・途切れ途切れ、幅のばらつきが大きい、下へ行くほど幅が広がる。
// 無理に数字を出すより「測れない」とするほうを選んでいる。
//
// 確かめた範囲（2026-11-29）：実機の画像2枚（鮮明な1枚、圧縮が強く写りの淡い1枚）。
// - 鮮明な画像（目盛りは写っていない）：離れて写っているループ5本で 19〜26 ピクセル。
//   目で見た帯の幅と合う。もう1枚と同じ倍率（1ピクセル 1.36µm）だとすると 26〜35µm で、
//   文献の健康な人の「ループの外側の幅」の中央値 39µm に近い。
//   同じ画像の明るさ・彩度・大きさ・左右反転を変えても、差は 1〜3µm だった。
//   強くぼかすと 7〜11µm 広く出た（このためアプリは、ピントの案内が出た画像では測らない）。
//   隣とつながったもの・反射がかかったもの・端で切れたものは「測れない」になった。
// - 写りの淡い画像（目盛りあり）：アプリは幅を測らない（画質の案内が出るため）。
// - 幅の分かっている帯を描いた画像では、幅 24〜218µm で誤差 8% 以内（テストにある）。
// ほんとうの幅と比べた精度は、まだ分かっていない。
import type { Point } from "./densityCount";
import type { RgbaImage } from "./scaleDetect";
import { GLARE_LEVEL } from "./vesselSignal";

/** 測り方の版。方法を変えたら上げる（記録に残し、後で比べられるようにする）。 */
export const LOOP_WIDTH_VERSION = "loopwidth-2026-11-29b";

const START_UM = 12; // 先端からどれだけ下で測り始めるか
const END_UM = 65; // どこまで測るか
const STEP_UM = 3.5; // 横に切る間隔
const WINDOWS_UM = [58, 116, 232]; // 横に切る線の半分の長さ（帯が端まで続いていたら、次の長さで読み直す）
const WIDE_RESCAN_UM = 85; // 幅がこれ以上ありそうなら、先端の丸みの下から測り直す
const FIRST_SEARCH_UM = 20; // 最初の線で、押した位置から山を探す範囲
const TRACK_UM = 11.5; // 次の線で、前の中心から山を探す範囲
const SMOOTH_UM = 1.4; // 画素をならす半径
const MIN_AMPLITUDE = 1.5; // 山の高さの下限（信号の単位）
const EDGE_DROP = 0.3; // 帯の外側で、山の高さのこの割合まで信号が下がること
const NEAR_UM = 25; // 帯のすぐ外（この距離まで）に別の血管があれば、脚が分かれて写っているとみて測らない
const MIN_ROWS = 4; // 使える線の最小の数
const MIN_ROW_RATIO = 0.5; // 使える線の最小の割合
const MAX_SPREAD = 0.5; // 幅のばらつき（四分位範囲 ÷ 中央値）の上限
const MAX_WIDENING = 1.5; // 下のほうの幅 ÷ 上のほうの幅 の上限（下で広がる＝隣とつながっている）
const MAX_SKIPPED = 1; // 使える線の間で、続けて飛ばしてよい線の数

/** 測った位置（画面に重ねて、何を測ったかを見せるため。元の画像のピクセル）。 */
export type WidthSpan = { y: number; x0: number; x1: number };

export type LoopWidth = {
  /** ループの幅（µm、小数1桁）。測れなかったら null。 */
  widthUm: number | null;
  /** 測った位置。測れなかったら空。 */
  spans: WidthSpan[];
};

/** 記録に残す形（観察1件に1つ。数えた先端と同じ順）。 */
export type StoredLoopWidth = {
  version: string;
  /** 先端ごとの幅（µm）。測れなかった先端は null。 */
  widthsUm: (number | null)[];
  /** 測れたループの数。 */
  measuredCount: number;
  /** 測れたループの平均（µm）。1本も測れなければ null。 */
  meanUm: number | null;
  /** 測れたループの最大（µm）。1本も測れなければ null。 */
  maxUm: number | null;
};

/** 幅が広いとみなして、画像で確かめるよう促す値（µm）。考え方は summarizeLoopWidths の注を参照。 */
export const WIDE_LOOP_UM = 100;

/**
 * 先端ごとにループの幅を測る。tips と同じ順で返す。
 * tips は元の画像のピクセル。先端は画像の上を向いている前提。
 */
export function measureLoopWidths(img: RgbaImage, tips: Point[], umPerPx: number): LoopWidth[] {
  if (!(umPerPx > 0) || !Number.isFinite(umPerPx)) return tips.map(() => none());
  return tips.map((tip, index) => measureOne(img, tip, tips, index, umPerPx));
}

function none(): LoopWidth {
  return { widthUm: null, spans: [] };
}

function measureOne(
  img: RgbaImage,
  tip: Point,
  all: Point[],
  self: number,
  umPerPx: number,
): LoopWidth {
  const px = (um: number) => um / umPerPx;
  const step = Math.max(1, Math.round(px(STEP_UM)));

  // 1回目：先端のすぐ下を測る。
  let scan = scanRows(img, tip, all, self, umPerPx, START_UM, END_UM, null);
  // 幅の広いループは、先端の丸みの中を測ると狭く出る。丸みの下から測り直す。
  if (scan.rows.length >= MIN_ROWS) {
    const provisional = quantile(scan.rows.map((r) => r.right - r.left), 0.75) * umPerPx;
    if (provisional >= WIDE_RESCAN_UM) {
      const from = provisional * 0.55;
      const last = scan.rows[scan.rows.length - 1];
      scan = scanRows(img, tip, all, self, umPerPx, from, from + (END_UM - START_UM), {
        x: (last.left + last.right) / 2,
      });
    }
  }
  const { rows, total } = scan;

  if (rows.length < Math.max(MIN_ROWS, total * MIN_ROW_RATIO)) return none();
  // 使える線が途切れ途切れなら、同じ帯をたどれていないので測らない。
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].y - rows[i - 1].y > step * (MAX_SKIPPED + 1)) return none();
  }

  // 帯の傾き（下へ1ピクセル進むと、横へ何ピクセルずれるか）。外れ値に強い中央値で出す。
  const slopes: number[] = [];
  const minGap = Math.max(step, Math.round(px(14)));
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const dy = rows[j].y - rows[i].y;
      if (dy < minGap) continue;
      const mi = (rows[i].left + rows[i].right) / 2;
      const mj = (rows[j].left + rows[j].right) / 2;
      slopes.push((mj - mi) / dy);
    }
  }
  const slope = slopes.length > 0 ? quantile(slopes, 0.5) : 0;
  const correction = 1 / Math.hypot(1, slope);
  const widths = rows.map((row) => (row.right - row.left) * correction);
  const mid = quantile(widths, 0.5);
  const spread = quantile(widths, 0.75) - quantile(widths, 0.25);
  if (!(mid > 0) || spread / mid > MAX_SPREAD) return none();
  // 下へ行くほど幅が広がるのは、隣のループとつながっているとき。
  const third = Math.max(1, Math.floor(widths.length / 3));
  const top = quantile(widths.slice(0, third), 0.5);
  const bottom = quantile(widths.slice(-third), 0.5);
  if (bottom / top > MAX_WIDENING) return none();

  return {
    widthUm: Math.round(mid * umPerPx * 10) / 10,
    spans: rows.map((row) => ({ y: row.y, x0: row.left, x1: row.right })),
  };
}

type Row = { y: number; left: number; right: number };

/**
 * 先端から fromUm〜toUm 下の範囲を横に切って、線ごとに帯の両端を求める。
 * 使えない線は飛ばす。total は切った線の数。
 */
function scanRows(
  img: RgbaImage,
  tip: Point,
  all: Point[],
  self: number,
  umPerPx: number,
  fromUm: number,
  toUm: number,
  /** たどり始める帯の中心（前の測り方の続きから始めるとき）。 */
  resume: { x: number } | null,
): { rows: Row[]; total: number } {
  const W = img.width;
  const H = img.height;
  const px = (um: number) => um / umPerPx;
  const step = Math.max(1, Math.round(px(STEP_UM)));
  const start = Math.round(px(fromUm));
  const end = Math.round(px(toUm));
  const track = Math.max(1, Math.round(px(TRACK_UM)));
  const first = Math.max(track, Math.round(px(FIRST_SEARCH_UM)));
  const smooth = Math.max(1, Math.round(px(SMOOTH_UM)));

  const rows: Row[] = [];
  let total = 0;
  let center = resume ? resume.x : tip.x;
  let search = first;
  for (let d = start; d <= end; d += step) {
    const y = Math.round(tip.y + d);
    if (y >= H) break;
    total++;
    // 帯が線の端まで続いていたら、線を長くして読み直す（幅の広いループのため）。
    let found: Row | null = null;
    for (const windowUm of WINDOWS_UM) {
      const half = Math.round(px(windowUm));
      const xa = Math.max(0, Math.round(center - half));
      const xb = Math.min(W - 1, Math.round(center + half));
      const n = xb - xa + 1;
      if (n < 5) break;
      const profile = new Float32Array(n);
      const glare = new Uint8Array(n);
      sampleRow(img, y, xa, n, smooth, profile, glare);

      const base = lowPercentile(profile, 0.15);
      const c = Math.round(center - xa);
      const lo = Math.max(0, c - search);
      const hi = Math.min(n - 1, c + search);
      let peakAt = lo;
      for (let i = lo; i <= hi; i++) if (profile[i] > profile[peakAt]) peakAt = i;
      const amplitude = profile[peakAt] - base;
      // 山が低いのは、血管が無いか、線のほとんどが血管で地の色を読めていないか。長くして読み直す。
      if (amplitude < MIN_AMPLITUDE) continue;
      const halfLevel = base + amplitude * 0.5;
      let l = peakAt;
      while (l > 0 && profile[l] > halfLevel) l--;
      let r = peakAt;
      while (r < n - 1 && profile[r] > halfLevel) r++;
      if (l === 0 || r === n - 1) {
        // 画像の端まで続いているなら、長くしても同じ。
        if ((l === 0 && xa === 0) || (r === n - 1 && xb === W - 1)) break;
        continue;
      }
      const left = l + (halfLevel - profile[l]) / Math.max(1e-6, profile[l + 1] - profile[l]);
      const right = r - (halfLevel - profile[r]) / Math.max(1e-6, profile[r - 1] - profile[r]);
      // 帯が線の6割を超えると、地の色（まわりの皮ふ）を正しく読めない。長くして読み直す。
      if (right - left > n * 0.6 && windowUm !== WINDOWS_UM[WINDOWS_UM.length - 1]) continue;

      // 反射が帯にかかっていたら使わない。
      let hasGlare = false;
      for (let i = Math.max(0, l - 1); i <= Math.min(n - 1, r + 1); i++) if (glare[i]) hasGlare = true;
      if (hasGlare) break;

      // 帯の外側で、信号が十分に下がっていること（隣の血管とつながっていないこと）。
      const dropLevel = base + amplitude * EDGE_DROP;
      let droppedLeft = false;
      for (let i = Math.max(0, l - track); i <= l; i++) if (profile[i] < dropLevel) droppedLeft = true;
      let droppedRight = false;
      for (let i = r; i <= Math.min(n - 1, r + track); i++) if (profile[i] < dropLevel) droppedRight = true;
      if (!droppedLeft || !droppedRight) break;

      // 帯のすぐ外に、もう1本の血管がある（ループの2本の脚が分かれて写っている）ときは使わない。
      // そのまま測ると「脚1本の太さ」になり、脚が重なって写った画像の「外側の幅」と混ざってしまう。
      const near = Math.max(track, Math.round(px(NEAR_UM)));
      let split = false;
      for (let i = Math.max(0, l - near); i < l; i++) if (profile[i] > halfLevel) split = true;
      for (let i = r + 1; i <= Math.min(n - 1, r + near); i++) if (profile[i] > halfLevel) split = true;
      if (split) break;

      // 別の先端が同じ帯の中にあれば、2本ぶんを測っているので使わない。
      const x0 = xa + left;
      const x1 = xa + right;
      let shared = false;
      for (let i = 0; i < all.length; i++) {
        if (i === self) continue;
        const t = all[i];
        if (t.y <= y && t.x >= x0 && t.x <= x1) shared = true;
      }
      if (!shared) found = { y, left: x0, right: x1 };
      break;
    }
    if (!found) continue;
    rows.push(found);
    center = (found.left + found.right) / 2;
    search = track;
  }
  return { rows, total };
}

/**
 * 横1本ぶんの信号を読む。各画素は、まわり（横 ±radius、縦 ±2×radius）の色を平均してから
 * 信号にする（vesselSignal.ts と同じ式：赤と青の平均 − 緑、を明るさで割って ×100）。
 */
function sampleRow(
  img: RgbaImage,
  y: number,
  xa: number,
  n: number,
  radius: number,
  profile: Float32Array,
  glare: Uint8Array,
): void {
  const W = img.width;
  const H = img.height;
  const d = img.data;
  const y0 = Math.max(0, y - radius * 2);
  const y1 = Math.min(H - 1, y + radius * 2);
  for (let i = 0; i < n; i++) {
    const x = xa + i;
    const x0 = Math.max(0, x - radius);
    const x1 = Math.min(W - 1, x + radius);
    let r = 0;
    let g = 0;
    let b = 0;
    let c = 0;
    let bright = false;
    for (let yy = y0; yy <= y1; yy++) {
      let p = (yy * W + x0) * 4;
      for (let xx = x0; xx <= x1; xx++, p += 4) {
        const pr = d[p];
        const pg = d[p + 1];
        const pb = d[p + 2];
        r += pr;
        g += pg;
        b += pb;
        c++;
        if (pr > GLARE_LEVEL || pg > GLARE_LEVEL || pb > GLARE_LEVEL) bright = true;
      }
    }
    r /= c;
    g /= c;
    b /= c;
    profile[i] = (((r + b) / 2 - g) / Math.max(40, (r + g + b) / 3)) * 100;
    glare[i] = bright ? 1 : 0;
  }
}

function lowPercentile(values: Float32Array, q: number): number {
  const sorted = Float32Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)))];
}

function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * 先端ごとの幅を、記録に残す形にまとめる。
 *
 * 幅の広いループ（WIDE_LOOP_UM 以上）について：
 * 論文の「巨大」は、血管1本の太さが 50µm 以上で、ループの3つの部分が均一に太いもの。
 * その場合、2本の脚を合わせた外側の幅は 100µm 以上になる。
 * 逆は言えない（外側の幅が広くても、脚の間が開いているだけのこともある）ので、
 * この値は「画像で確かめる」きっかけにだけ使う。論文に載っている基準ではなく、定義から導いた目安。
 */
export function summarizeLoopWidths(widthsUm: (number | null)[]): StoredLoopWidth {
  const measured = widthsUm.filter((w): w is number => w != null);
  const mean =
    measured.length > 0 ? measured.reduce((sum, w) => sum + w, 0) / measured.length : null;
  return {
    version: LOOP_WIDTH_VERSION,
    widthsUm,
    measuredCount: measured.length,
    meanUm: mean == null ? null : Math.round(mean * 10) / 10,
    maxUm: measured.length > 0 ? Math.max(...measured) : null,
  };
}

/** 記録の形として正しいかを確かめて返す。不正なら null。 */
export function normalizeLoopWidth(raw: unknown): StoredLoopWidth | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const numOrNull = (v: unknown) => v === null || (typeof v === "number" && Number.isFinite(v));
  if (
    typeof r.version !== "string" ||
    !Array.isArray(r.widthsUm) ||
    !r.widthsUm.every(numOrNull) ||
    typeof r.measuredCount !== "number" ||
    !numOrNull(r.meanUm) ||
    !numOrNull(r.maxUm)
  )
    return null;
  return r as unknown as StoredLoopWidth;
}
