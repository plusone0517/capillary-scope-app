import { describe, expect, it } from "vitest";
import { parseSharedReportLocation, rootsImportUrl, sharedReportUrl } from "./sharedReportUrl";

const TOKEN = "abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE";

describe("QRで開くレポートのアドレス", () => {
  it("作ったアドレスを読み戻せる", () => {
    const url = new URL(sharedReportUrl("https://medipro-capillary-scope.web.app", "rep123", TOKEN));
    expect(url.pathname).toBe("/r/rep123");
    expect(parseSharedReportLocation(url.pathname, url.hash)).toEqual({ reportId: "rep123", token: TOKEN });
  });

  it("トークンが無い・短い・形が違うときは開かない", () => {
    expect(parseSharedReportLocation("/r/rep123", "")).toBeNull();
    expect(parseSharedReportLocation("/r/rep123", "#t=short")).toBeNull();
    expect(parseSharedReportLocation("/r/rep 123", `#t=${TOKEN}`)).toBeNull();
    expect(parseSharedReportLocation("/x/rep123", `#t=${TOKEN}`)).toBeNull();
    expect(parseSharedReportLocation("/r/rep123", `#t=${TOKEN}<script>`)).toBeNull();
  });

  it("ルーツマイルの取り込み先が決まるまではボタンを出さない", () => {
    expect(rootsImportUrl("rep123", TOKEN)).toBeNull();
  });
});
