import { describe, expect, it } from "vitest";
import {
  fieldKey,
  fieldWidthFromCalibration,
  isValidFrame,
  loadFieldWidthMm,
  pickScaleBar,
  sameAspect,
  sameField,
  saveFieldWidthMm,
  umPerPxFromField,
  type FrameInfo,
} from "./scopeField";

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    length: 0,
  } as Storage;
}

const full: FrameInfo = { frameWidth: 1920, frameHeight: 1080, fraction: 1 };

describe("スコープの横幅から、画像の1ピクセルの長さを出す", () => {
  it("実機の画像の例：幅1600ピクセルで 1mm＝734ピクセルなら、画面の横幅は約2.18mm", () => {
    const um = 1000 / 734;
    const field = fieldWidthFromCalibration(full, 1600, um)!;
    expect(field).toBeCloseTo(1600 / 734, 5);
    expect(field).toBeCloseTo(2.18, 2);
    // 同じ横幅から計算し直すと、もとの値に戻る。
    expect(umPerPxFromField(full, 1600, field)).toBeCloseTo(um, 8);
  });

  it("ズームして撮った画像は、同じ幅で保存されていても、1ピクセルが短くなる", () => {
    const field = 2.18;
    const plain = umPerPxFromField(full, 1600, field)!;
    // 2倍のズーム：映像の横幅の半分を、同じ1600ピクセルに保存した画像。
    const zoomed = umPerPxFromField({ ...full, fraction: 0.5 }, 1600, field)!;
    expect(zoomed).toBeCloseTo(plain / 2, 8);
    // 1.5倍のズームで、切り出した幅のまま（1280ピクセル）保存した画像は、1ピクセルの長さが変わらない。
    const cropped = umPerPxFromField({ ...full, fraction: 1280 / 1920 }, 1280, field)!;
    expect(cropped).toBeCloseTo((field * 1000) / 1920, 8);
  });

  it("ズームして撮った画像で合わせても、画面全体の横幅は同じ値になる", () => {
    const field = 2.18;
    const zoom: FrameInfo = { ...full, fraction: 0.4 };
    const um = umPerPxFromField(zoom, 1600, field)!;
    expect(fieldWidthFromCalibration(zoom, 1600, um)).toBeCloseTo(field, 8);
  });

  it("不正な値では計算しない", () => {
    expect(umPerPxFromField(full, 0, 2)).toBeNull();
    expect(umPerPxFromField(full, 1600, 0)).toBeNull();
    expect(umPerPxFromField({ ...full, fraction: 0 }, 1600, 2)).toBeNull();
    expect(umPerPxFromField({ ...full, fraction: 1.3 }, 1600, 2)).toBeNull();
    expect(fieldWidthFromCalibration(full, 1600, Number.NaN)).toBeNull();
    expect(isValidFrame(null)).toBe(false);
    expect(isValidFrame({ ...full, frameWidth: 0 })).toBe(false);
    expect(isValidFrame(full)).toBe(true);
  });
});

describe("スコープの横幅の登録", () => {
  it("映像の解像度ごと・カメラ側のズームの値ごとに分けて覚える", () => {
    const s = memoryStorage();
    const hd: FrameInfo = { frameWidth: 1280, frameHeight: 720, fraction: 1 };
    const zoomedCamera: FrameInfo = { ...full, cameraZoom: 200 };
    expect(loadFieldWidthMm(full, s)).toBeNull();
    saveFieldWidthMm(full, 2.18, s);
    saveFieldWidthMm(zoomedCamera, 1.09, s);
    expect(loadFieldWidthMm(full, s)).toBe(2.18);
    expect(loadFieldWidthMm(hd, s)).toBeNull();
    expect(loadFieldWidthMm(zoomedCamera, s)).toBe(1.09);
    // アプリのズーム（切り出し）は登録を分けない：同じ映像なので同じ横幅を使う。
    expect(loadFieldWidthMm({ ...full, fraction: 0.5 }, s)).toBe(2.18);
    expect(fieldKey(full)).toBe("1920x1080");
    expect(fieldKey(zoomedCamera)).toBe("1920x1080@200");
  });

  it("不正な値は保存しない。壊れた保存値は無いものとして扱う", () => {
    const s = memoryStorage();
    saveFieldWidthMm(full, 0, s);
    saveFieldWidthMm(full, Number.NaN, s);
    expect(loadFieldWidthMm(full, s)).toBeNull();
    s.setItem("capillary-scope-field-width", "{broken");
    expect(loadFieldWidthMm(full, s)).toBeNull();
    saveFieldWidthMm(full, 2.2, s);
    expect(loadFieldWidthMm(full, null)).toBeNull();
  });

  it("同じとみなす範囲：横幅は5%、縦横の比は2%", () => {
    expect(sameField(2.18, 2.25)).toBe(true);
    expect(sameField(2.18, 2.4)).toBe(false);
    expect(sameField(2.18, 0)).toBe(false);
    expect(sameAspect(1600, 900, 1920, 1080)).toBe(true);
    expect(sameAspect(1600, 1200, 1920, 1080)).toBe(false);
  });
});

describe("画像に重ねる目盛りの長さ", () => {
  it("画像の横幅の3割に収まる、きりのよい長さを選ぶ", () => {
    // 横幅 2.18mm の画像（1ピクセル 1.36µm、幅1600）→ 0.5mm（幅の23%）
    expect(pickScaleBar(1600, 1000 / 734)).toMatchObject({ lengthUm: 500, label: "0.5 mm" });
    // 横幅 4mm の画像 → 1mm
    expect(pickScaleBar(1600, 2.5)).toMatchObject({ lengthUm: 1000, label: "1 mm" });
    // 2倍にズームした画像（横幅 1.09mm）→ 0.2mm
    expect(pickScaleBar(1600, 0.68)).toMatchObject({ lengthUm: 200, label: "0.2 mm" });
    const bar = pickScaleBar(1600, 1000 / 734)!;
    expect(bar.lengthPx).toBeCloseTo(367, 0);
    expect(pickScaleBar(0, 1)).toBeNull();
    expect(pickScaleBar(1600, 0)).toBeNull();
  });
});
