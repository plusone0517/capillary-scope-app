// 肌の読み取り（暫定）と、解析の項目のテスト。作った画像で、動き方だけを確かめる。
import { describe, expect, it } from "vitest";
import {
  aiGradesOf,
  applyCandidates,
  gradeSource,
  reviewOf,
  gradeScore,
  gradedCount,
  isScaled,
  itemAverages,
  normalizeGrades,
  pairedPreviousAverages,
  scalpItems,
  scoreLetter,
  siteComplete,
  skinItems,
} from "./examItems";
import { measureSkinImage, skinCandidates, type PixelImage } from "./skinMeasure";

const W = 240;
const H = 160;

/** 肌色の地に、細かいざらつき（ピントが合っている画像に見せる）をのせた画像。 */
function skin(paint?: (x: number, y: number, px: [number, number, number]) => void): PixelImage {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const grain = ((x * 7 + y * 13) % 5) * 3 - 6;
      const px: [number, number, number] = [205 + grain, 165 + grain, 145 + grain];
      paint?.(x, y, px);
      const i = (y * W + x) * 4;
      data[i] = px[0];
      data[i + 1] = px[1];
      data[i + 2] = px[2];
      data[i + 3] = 255;
    }
  return { width: W, height: H, data };
}

describe("肌の読み取り（暫定）", () => {
  it("何も無い肌：毛穴は「目立たない」、赤みの候補は出さない", () => {
    const m = measureSkinImage(skin());
    expect(m.usable).toBe(true);
    expect(skinCandidates(m)).toEqual({ pores: "b" });
  });

  it("暗い小さな点が多いと、毛穴の候補が上がる", () => {
    const dots = (step: number) =>
      skin((x, y, px) => {
        if (x % step < 3 && y % step < 3) (px[0] -= 60), (px[1] -= 60), (px[2] -= 60);
      });
    const few = measureSkinImage(dots(40));
    const many = measureSkinImage(dots(12));
    expect(many.porePct).toBeGreaterThan(few.porePct);
    expect(skinCandidates(many).pores).toBe("e");
  });

  it("まわりより赤い部分があると、赤みの候補が出る。広いほど「ある」になる", () => {
    const patch = (size: number) =>
      skin((x, y, px) => {
        if (x >= 20 && x < 20 + size && y >= 20 && y < 20 + size) (px[0] += 30), (px[1] -= 35), (px[2] -= 25);
      });
    expect(skinCandidates(measureSkinImage(patch(20))).redness).toBeUndefined();
    expect(skinCandidates(measureSkinImage(patch(50))).redness).toBe("d");
    expect(skinCandidates(measureSkinImage(patch(70))).redness).toBe("e");
  });

  it("全体の色みが違っても（照明が青い・赤い）、候補は変わらない", () => {
    const tinted = skin((_x, _y, px) => {
      px[0] -= 25;
      px[2] += 40;
    });
    expect(skinCandidates(measureSkinImage(tinted))).toEqual({ pores: "b" });
  });

  it("反射が多い・ぼけている・暗い画像は、候補を出さない", () => {
    const glare = skin((x, _y, px) => {
      if (x < W * 0.6) (px[0] = 255), (px[1] = 255), (px[2] = 255);
    });
    expect(measureSkinImage(glare)).toMatchObject({ usable: false, reason: "glare" });
    const flat: PixelImage = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(160) };
    expect(measureSkinImage(flat)).toMatchObject({ usable: false, reason: "blur" });
    const dark: PixelImage = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(10) };
    expect(measureSkinImage(dark)).toMatchObject({ usable: false, reason: "dark" });
    expect(skinCandidates(measureSkinImage(glare))).toEqual({});
  });
});

describe("解析の項目", () => {
  it("肌は4項目、頭皮は4項目。頭皮の色のほかは A〜F の6段階で、IDが重ならない", () => {
    expect(skinItems.map((i) => i.label)).toEqual(["キメ", "毛穴の目立ち", "赤み", "乾燥のサイン"]);
    expect(scalpItems.map((i) => i.label)).toEqual(["毛の本数", "毛の太さ", "太さのばらつき", "頭皮の色"]);
    for (const item of [...skinItems, ...scalpItems]) {
      const n = item.id === "scalp_color" ? 3 : 6;
      expect(item.grades).toHaveLength(n);
      expect(new Set(item.grades.map((g) => g.id)).size).toBe(n);
      expect(isScaled(item)).toBe(n === 6);
      if (n === 6) expect(item.grades.map((g) => g.letter).join("")).toBe("ABCDEF");
    }
  });

  it("点は A=6〜F=1。平均は四捨五入して文字にする。評価できない・頭皮の色は点にしない", () => {
    const pores = skinItems[1]!;
    expect(gradeScore(pores, "a")).toBe(6);
    expect(gradeScore(pores, "f")).toBe(1);
    expect(gradeScore(pores, "na")).toBeNull();
    expect(gradeScore(scalpItems[3]!, "red")).toBeNull();
    expect(scoreLetter(6)).toBe("A");
    expect(scoreLetter(3.5)).toBe("C");
    expect(scoreLetter(1.2)).toBe("F");
    const avg = itemAverages(skinItems, ["x", "y"], { x: { pores: "b", redness: "na" }, y: { pores: "d" } });
    expect(avg.map((a) => a.score)).toEqual([null, 4, null, null]);
    expect(itemAverages(scalpItems, [], {}).map((a) => a.item.id)).toEqual(["hair_count", "hair_width", "hair_variation"]);
  });

  it("前回の平均は、今回評価した場所が前回もそろっているときだけ出す", () => {
    const now = { x: { pores: "b" }, y: { pores: "d", texture: "a" } };
    const before = { x: { pores: "d" }, y: { pores: "f" }, z: { pores: "a", texture: "a" } };
    expect(pairedPreviousAverages(skinItems, ["x", "y"], now, before)).toEqual([null, 2, null, null]);
  });

  it("3段階のころの記録は、6段階に読み替える", () => {
    expect(normalizeGrades({ pores: "high", hair_count: "low", scalp_color: "red", redness: "na", texture: "d" })).toEqual({
      pores: "e",
      hair_count: "e",
      scalp_color: "red",
      redness: "na",
      texture: "d",
    });
  });

  it("候補は、まだ選んでいない項目にだけ入る（人が選んだものは変えない）", () => {
    expect(applyCandidates({ pores: "e" }, { pores: "b", redness: "d" })).toEqual({
      pores: "e",
      redness: "d",
    });
  });

  it("すべての項目を選ぶと、その場所は済み。「評価できない」も選んだうちに入る", () => {
    expect(siteComplete(skinItems, { texture: "a", pores: "c", redness: "na" })).toBe(false);
    const all = { texture: "a", pores: "c", redness: "na", dryness: "a" };
    expect(siteComplete(skinItems, all)).toBe(true);
    expect(gradedCount(skinItems, ["a", "b"], { a: all, b: { pores: "b" } })).toBe(5);
  });

  it("AIの判定は、判断できない・知らないIDを除いて、初めの評価になる", () => {
    const ai = aiGradesOf(skinItems, [
      { item: "pores", grade: "d" },
      { item: "redness", grade: "na" },
      { item: "texture", grade: "x" },
      { item: "unknown", grade: "a" },
    ]);
    expect(ai).toEqual({ pores: "d" });
    expect(applyCandidates({ dryness: "b" }, ai)).toEqual({ dryness: "b", pores: "d" });
  });

  it("評価の出どころ：AIのまま／スタッフが修正／スタッフだけで選んだ", () => {
    const ai = { pores: "d", texture: "c" };
    const grades = { pores: "d", texture: "b", redness: "a" };
    expect(gradeSource("pores", grades, ai)).toBe("ai");
    expect(gradeSource("texture", grades, ai)).toBe("corrected");
    expect(gradeSource("redness", grades, ai)).toBe("staff");
    expect(gradeSource("dryness", grades, ai)).toBeNull();
    expect(reviewOf(skinItems, grades, ai)).toEqual({
      aiApplied: true,
      corrected: [{ item: "texture", ai: "c", staff: "b" }],
      staffOnly: ["redness"],
    });
  });
});
