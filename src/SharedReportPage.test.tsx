// @vitest-environment jsdom
// QRで開くレポートの画面を、確認用のデータで実際に描画して確かめる。
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./api", () => import("./preview/mockApi"));

import { SharedReportPage } from "./SharedReportPage";

afterEach(cleanup);
const TOKEN = "preview-token-for-ui-check";

describe("QRで開くレポートの画面", () => {
  it("血管のレポートが開く", async () => {
    render(<SharedReportPage pathname="/r/rep-4" hash={`#t=${TOKEN}`} />);
    expect(await screen.findByText(/まで開けます/, undefined, { timeout: 3000 })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("ROOTS MILE に記録を残す")).toBeNull();
  });

  it("肌の記録のレポートが開く", async () => {
    render(<SharedReportPage pathname="/r/site-0" hash={`#t=${TOKEN}`} />);
    expect(await screen.findByTestId("site-report", undefined, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText(/まで開けます/)).toBeTruthy();
  });

  it("違うトークンでは開かない", async () => {
    render(<SharedReportPage pathname="/r/rep-4" hash="#t=wrong-token-wrong-token-xx" />);
    expect((await screen.findByRole("alert", undefined, { timeout: 3000 })).textContent).toContain("開けません");
  });

  it("トークンが無いアドレスは読み込みに行かない", () => {
    render(<SharedReportPage pathname="/r/rep-4" hash="" />);
    expect(screen.getByRole("alert").textContent).toContain("開けません");
  });
});
