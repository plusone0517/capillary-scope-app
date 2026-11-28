import { describe, expect, it } from "vitest";
import {
  LOOP_WIDTH_VERSION,
  measureLoopWidths,
  normalizeLoopWidth,
  summarizeLoopWidths,
} from "./loopWidth";
import type { RgbaImage } from "./scaleDetect";

const UM_PER_PX = 1.36; // 実機の画像（1mm＝734ピクセル）に近い値
const SKIN: [number, number, number] = [150, 150, 170];
const VESSEL: [number, number, number] = [150, 100, 160];

type Streak = {
  /** 先端（帯のいちばん上の中央）。 */
  tipX: number;
  tipY: number;
  /** 帯の幅（ピクセル、帯に垂直な向き）。 */
  width: number;
  /** 下へ1ピクセル進むごとの横のずれ（傾き）。 */
  slope?: number;
  length?: number;
};

/** 皮ふの色の上に、血管の色の帯（先端は丸い）を描いた画像を作る。境目は1.5ピクセルほどぼかす。 */
function makeImage(width: number, height: number, streaks: Streak[]): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let cover = 0;
      for (const s of streaks) {
        const slope = s.slope ?? 0;
        const norm = Math.hypot(1, slope);
        const r = s.width / 2;
        // 帯の中心線：先端の r だけ下から始まり、下へのびる。
        const dy = y - (s.tipY + r);
        const length = s.length ?? 140;
        const along = Math.max(0, Math.min(length, (dy + (x - s.tipX) * slope) / (norm * norm) * norm));
        const cx = s.tipX + (along / norm) * slope;
        const cy = s.tipY + r + along / norm;
        const dist = Math.hypot(x - cx, y - cy);
        cover = Math.max(cover, Math.max(0, Math.min(1, (r - dist) / 1.5 + 0.5)));
      }
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) data[i + c] = SKIN[c] + (VESSEL[c] - SKIN[c]) * cover;
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

describe("measureLoopWidths", () => {
  it("まっすぐな帯の幅を、ほぼ正しく測る", () => {
    for (const width of [18, 26, 40]) {
      const img = makeImage(300, 220, [{ tipX: 150, tipY: 40, width }]);
      const [r] = measureLoopWidths(img, [{ x: 150, y: 40 }], UM_PER_PX);
      expect(r.widthUm).not.toBeNull();
      expect(Math.abs((r.widthUm as number) - width * UM_PER_PX)).toBeLessThan(width * UM_PER_PX * 0.08);
      expect(r.spans.length).toBeGreaterThan(8);
    }
  });

  it("幅の広い帯は、先端の丸みの下から測り直して、狭く出さない", () => {
    for (const width of [70, 90, 130]) {
      const img = makeImage(420, 360, [{ tipX: 210, tipY: 40, width, length: 280 }]);
      const [r] = measureLoopWidths(img, [{ x: 210, y: 40 }], UM_PER_PX);
      expect(r.widthUm).not.toBeNull();
      expect(Math.abs((r.widthUm as number) - width * UM_PER_PX)).toBeLessThan(width * UM_PER_PX * 0.08);
    }
  });

  it("傾いた帯でも、帯に垂直な幅を測る", () => {
    const img = makeImage(320, 220, [{ tipX: 180, tipY: 40, width: 24, slope: -0.5 }]);
    const [r] = measureLoopWidths(img, [{ x: 180, y: 40 }], UM_PER_PX);
    expect(r.widthUm).not.toBeNull();
    expect(Math.abs((r.widthUm as number) - 24 * UM_PER_PX)).toBeLessThan(24 * UM_PER_PX * 0.1);
  });

  it("押した位置が先端から少しずれていても、同じ帯を測る", () => {
    const img = makeImage(300, 220, [{ tipX: 150, tipY: 40, width: 24 }]);
    const [r] = measureLoopWidths(img, [{ x: 158, y: 37 }], UM_PER_PX);
    expect(r.widthUm).not.toBeNull();
    expect(Math.abs((r.widthUm as number) - 24 * UM_PER_PX)).toBeLessThan(24 * UM_PER_PX * 0.1);
  });

  it("目盛りの値が変わっても、µm での幅は同じになる（画像を2倍にした場合）", () => {
    const small = makeImage(300, 220, [{ tipX: 150, tipY: 40, width: 24 }]);
    const large = makeImage(600, 440, [{ tipX: 300, tipY: 80, width: 48, length: 280 }]);
    const [a] = measureLoopWidths(small, [{ x: 150, y: 40 }], UM_PER_PX);
    const [b] = measureLoopWidths(large, [{ x: 300, y: 80 }], UM_PER_PX / 2);
    expect(a.widthUm).not.toBeNull();
    expect(b.widthUm).not.toBeNull();
    expect(Math.abs((a.widthUm as number) - (b.widthUm as number))).toBeLessThan(2);
  });

  it("となりの帯とくっついていて、両方に先端があるときは測らない", () => {
    const img = makeImage(300, 220, [
      { tipX: 140, tipY: 40, width: 24 },
      { tipX: 160, tipY: 46, width: 24 },
    ]);
    const res = measureLoopWidths(
      img,
      [
        { x: 140, y: 40 },
        { x: 160, y: 46 },
      ],
      UM_PER_PX,
    );
    expect(res[0].widthUm).toBeNull();
    expect(res[1].widthUm).toBeNull();
  });

  it("下へ行くほど広がる帯（途中でとなりと合わさる）は測らない", () => {
    // 2本目は先端が無い（数えていない）が、20ピクセル下から横に合わさる。
    const img = makeImage(300, 220, [
      { tipX: 150, tipY: 40, width: 22 },
      { tipX: 168, tipY: 62, width: 22 },
    ]);
    const [r] = measureLoopWidths(img, [{ x: 150, y: 40 }], UM_PER_PX);
    expect(r.widthUm).toBeNull();
  });

  it("帯のすぐ横に淡い血管の広がりがあり、境目がはっきりしないときは測らない", () => {
    const img = makeImage(300, 220, [{ tipX: 150, tipY: 40, width: 24 }]);
    // 帯の右に、血管の色が45%まじった帯状の広がりを置く。
    for (let y = 30; y < 200; y++) {
      for (let x = 160; x < 215; x++) {
        const i = (y * img.width + x) * 4;
        for (let c = 0; c < 3; c++) {
          const faint = SKIN[c] + (VESSEL[c] - SKIN[c]) * 0.45;
          // 血管の色は皮ふより暗い（または同じ）ので、暗いほうを残す。
          img.data[i + c] = Math.min(img.data[i + c], faint);
        }
      }
    }
    const [r] = measureLoopWidths(img, [{ x: 150, y: 40 }], UM_PER_PX);
    expect(r.widthUm).toBeNull();
  });

  it("ループの2本の脚が分かれて写っているときは測らない（脚1本の太さを、ループの幅として出さない）", () => {
    // 幅8ピクセルの脚が2本、中心どうしが20ピクセル離れて並ぶ（すき間は約16µm）。先端は2本の間。
    const img = makeImage(300, 220, [
      { tipX: 140, tipY: 40, width: 8 },
      { tipX: 160, tipY: 40, width: 8 },
    ]);
    const [r] = measureLoopWidths(img, [{ x: 150, y: 36 }], UM_PER_PX);
    expect(r.widthUm).toBeNull();
  });

  it("帯に反射がかかっているときは測らない", () => {
    const img = makeImage(300, 220, [{ tipX: 150, tipY: 40, width: 24 }]);
    for (let y = 50; y < 90; y++) {
      for (let x = 146; x < 154; x++) {
        const i = (y * img.width + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 250;
      }
    }
    const [r] = measureLoopWidths(img, [{ x: 150, y: 40 }], UM_PER_PX);
    expect(r.widthUm).toBeNull();
  });

  it("血管の無いところ・画像の端で切れるところは測らない", () => {
    const img = makeImage(300, 220, [{ tipX: 6, tipY: 40, width: 24 }]);
    const res = measureLoopWidths(
      img,
      [
        { x: 200, y: 60 }, // 何も無い
        { x: 6, y: 40 }, // 左の端で切れている
        { x: 150, y: 215 }, // 下の端
      ],
      UM_PER_PX,
    );
    expect(res.map((r) => r.widthUm)).toEqual([null, null, null]);
  });

  it("目盛りの値が不正なら、すべて測らない", () => {
    const img = makeImage(300, 220, [{ tipX: 150, tipY: 40, width: 24 }]);
    expect(measureLoopWidths(img, [{ x: 150, y: 40 }], 0)[0].widthUm).toBeNull();
    expect(measureLoopWidths(img, [{ x: 150, y: 40 }], Number.NaN)[0].widthUm).toBeNull();
  });
});

describe("summarizeLoopWidths", () => {
  it("測れたものだけで平均と最大を出し、先端ごとの値は順のまま残す", () => {
    const s = summarizeLoopWidths([30, null, 36.5, 41]);
    expect(s).toEqual({
      version: LOOP_WIDTH_VERSION,
      widthsUm: [30, null, 36.5, 41],
      measuredCount: 3,
      meanUm: 35.8,
      maxUm: 41,
    });
  });

  it("1本も測れなければ、平均と最大は null", () => {
    const s = summarizeLoopWidths([null, null]);
    expect(s.measuredCount).toBe(0);
    expect(s.meanUm).toBeNull();
    expect(s.maxUm).toBeNull();
  });
});

describe("normalizeLoopWidth", () => {
  it("正しい形はそのまま返し、不正な形は null にする", () => {
    const ok = summarizeLoopWidths([30, null]);
    expect(normalizeLoopWidth(ok)).toEqual(ok);
    expect(normalizeLoopWidth(null)).toBeNull();
    expect(normalizeLoopWidth({ ...ok, widthsUm: ["30"] })).toBeNull();
    expect(normalizeLoopWidth({ ...ok, version: 1 })).toBeNull();
  });
});
