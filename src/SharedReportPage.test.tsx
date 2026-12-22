// @vitest-environment jsdom
// QRで開くレポートの画面を、確認用のデータで実際に描画して確かめる。
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./api", () => import("./preview/mockApi"));

import { api } from "./api";
import { ALL_GRANTED_CONSENT } from "./consent";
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

  it("照合用の静止画はQRでも同じ型と位置に出し、代表写真の候補本数とは分ける", async () => {
    const { id } = await api.createObservation({
      subjectName:"確認用", customerId:"p-1", observedAt:new Date().toISOString(), finger:"left_ring",
      restrictionsOk:false, flagGiant:false, flagHemorrhage:false, flagLoss:false, flagRamified:false,
      referralGiven:false, patterns:["normal"], consent:ALL_GRANTED_CONSENT,
      images:[
        { sourceKey:"photo", mimeType:"image/jpeg", dataBase64:"AA==", tipReading:{kind:"image",count:8} },
        { sourceKey:"still", mimeType:"image/jpeg", dataBase64:"AQ==", patternFrame:1 },
      ],
      patternMatches:[{imageKey:"still",code:"normal",confidence:"high",reason:"折り返しを確認",
        location:{x:32,y:28},hitFrames:1,totalFrames:2,partial:false}],
    });
    const {reportId} = await api.finalizeObservation({id});
    render(<SharedReportPage pathname={`/r/${reportId}`} hash={`#t=${TOKEN}`} />);
    const evidence = await screen.findByTestId("pattern-evidence", undefined, {timeout:3000});
    expect(evidence.querySelector("img")?.src).toBe("data:image/jpeg;base64,AQ==");
    expect(screen.getByTestId("pattern-location").style.left).toBe("32%");
    expect(screen.getByText(/先端候補 8本/)).toBeTruthy();
    expect(document.querySelector("video")).toBeNull();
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
