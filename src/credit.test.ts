import { describe, expect, it } from "vitest";
import { isValidCharge, proExamsLeft, yen } from "./credit";

describe("クレジット", () => {
  it("チャージは1,000円単位で、1,000円から100,000円まで", () => {
    expect(isValidCharge(1000)).toBe(true);
    expect(isValidCharge(3000)).toBe(true);
    expect(isValidCharge(100000)).toBe(true);
    expect(isValidCharge(500)).toBe(false);
    expect(isValidCharge(1500)).toBe(false);
    expect(isValidCharge(0)).toBe(false);
    expect(isValidCharge(101000)).toBe(false);
    expect(isValidCharge(1000.5)).toBe(false);
  });
  it("残高で何回できるか（標準30円・高精度150円）", () => {
    expect(proExamsLeft(1000)).toBe(6);
    expect(proExamsLeft(1000, "standard")).toBe(33);
    expect(proExamsLeft(149)).toBe(0);
    expect(proExamsLeft(null, "standard")).toBe(0);
  });
  it("円の書き方", () => {
    expect(yen(12000)).toBe("12,000円");
  });
});
