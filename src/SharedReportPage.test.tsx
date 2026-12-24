// @vitest-environment jsdom
// QRで開くレポートの画面を、確認用のデータで実際に描画して確かめる。
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./firebase", () => ({ auth:{}, db:{}, storage:{}, functions:{} }));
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
    expect(document.querySelectorAll("#scope-reader .tp-sheet")).toHaveLength(3);
    expect(document.querySelectorAll("#scope-reader .tp-before tbody tr")).toHaveLength(6);
    const results=screen.getByTestId("six-results");
    expect(results.querySelectorAll("[data-item]").length).toBeGreaterThan(0);
    expect(results.querySelectorAll("[data-item]").length).toBeLessThanOrEqual(6);
    for(const row of results.querySelectorAll("[data-item]")){
      expect(row.querySelector(".six-next b")?.textContent).toBe("コメント");
      for(const section of [".six-meaning",".six-why",".six-impact",".six-next"]){
        expect(row.querySelector(section)?.textContent?.trim()).toBeTruthy();
      }
    }
    expect(screen.queryByText("6項目の見方を確認する")).toBeNull();
    expect(results.textContent).not.toMatch(/未測定|測定不能|評価でき|レベル|画素/);
    expect(screen.queryByTestId("staff-report-check")).toBeNull();
    expect(screen.queryByText("ROOTS MILE に記録を残す")).toBeNull();
  });

  it("実際のQR受取処理では、動画や他の観察の画像へ照合位置を移さない", async () => {
    const {sharedReportFromWire} = await vi.importActual<typeof import("./api")>("./api");
    const match = {code:"normal", location:{x:33,y:79}, reason:"同一画像", hitFrames:1,
      totalFrames:2, confidence:"medium", partial:true};
    const result = await sharedReportFromWire({
      kind:"capillary", reportId:"test", patient:{displayName:"確認",memberNumber:null},
      expiresAt:"", importedAt:null, previous:null, urls:{photo:"one", still:"two", other:"excluded"},
      observation:{id:"o",data:{patientId:"p", finger:"left_ring", patterns:["normal","tortuous"],
        consent: ALL_GRANTED_CONSENT,
        flowCheck:{version:1,parts:[30,60,90],issue:"ok"},
        flowVelocity:{value:60,unit:"px_per_sec",method:"auto",segmentsPx:[30,60,90]},
        images:[{storagePath:"photo",isPrimary:true,tipReading:{kind:"image",count:7}},
          {storagePath:"still",patternFrame:2}], videos:[{storagePath:"clip"}],
        patternMatches:[{...match,imageKey:"still"},{...match,code:"tortuous",imageKey:"other"}]}},
    });
    if(result.kind !== "capillary") throw new Error("kind");
    const o = result.observation;
    expect(o.video).toBeNull();
    expect(o.flowCheck?.parts).toEqual([30,60,90]);
    expect(o.flowSpeedPxPerSec).toBe(60);
    expect(o.images).toHaveLength(1);
    expect(o.images[0].tipReading).toEqual({kind:"image",count:7});
    expect(o.patternFrames).toEqual([{id:"still",url:"two",number:2}]);
    expect(o.patternMatches).toEqual([{...match,imageKey:"still"}]);
  });

  it("照合用の静止画はQRでも同じ型と位置に出し、代表写真の候補本数とは分ける", async () => {
    const { id } = await api.createObservation({
      subjectName:"確認用", customerId:"p-1", observedAt:new Date().toISOString(), finger:"left_ring",
      restrictionsOk:false, flagGiant:false, flagHemorrhage:false, flagLoss:false, flagRamified:false,
      referralGiven:false, patterns:["normal","tortuous","elongated"], consent:ALL_GRANTED_CONSENT,
      images:[
        { sourceKey:"photo", mimeType:"image/jpeg", dataBase64:"AA==", tipReading:{kind:"image",count:8} },
        { sourceKey:"still", mimeType:"image/jpeg", dataBase64:"AQ==", patternFrame:1 },
      ],
      patternMatches:[{imageKey:"still",code:"normal",confidence:"high",reason:"折り返しを確認",
        location:{x:32,y:28},hitFrames:1,totalFrames:2,partial:false}],
    });
    const {reportId} = await api.finalizeObservation({id});
    render(<SharedReportPage pathname={`/r/${reportId}`} hash={`#t=${TOKEN}`} />);
    const full=await screen.findByRole("button",{name:"全文を見る"});
    expect(document.querySelectorAll("#scope-reader .sh-shape")).toHaveLength(3);
    const card=document.querySelector('#scope-reader [data-shape="normal"]')!;
    expect(card.querySelector("img")?.src).toBe("data:image/jpeg;base64,AQ==");
    expect(card.textContent).toContain("2枚中1枚で確認（50％）");
    expect(card.querySelector<HTMLElement>(".sv-ring")?.style.left).toBe("32%");
    expect(document.querySelectorAll(".sh-shape img")).toHaveLength(1);
    expect(screen.getByTestId("shape-summary").textContent).toContain("No.28");
    fireEvent.click(full);
    const evidence = await screen.findByTestId("pattern-evidence", undefined, {timeout:3000});
    expect(evidence.querySelector("img")?.src).toBe("data:image/jpeg;base64,AQ==");
    expect(screen.getByTestId("pattern-location").style.left).toBe("32%");
    expect(screen.queryByText(/先端候補 8本/)).toBeNull();
    expect(screen.getByTestId("report-guide").textContent).toContain("次にすること");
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

it("許可した動画だけをタップ後に読み込み、閉じたら一時URLを破棄",async()=>{
  const report=await api.openSharedReport({reportId:"rep-4",token:TOKEN});
  if(report.kind!=="capillary") throw new Error("fixture");
  const open=vi.spyOn(api,"openSharedReport").mockResolvedValue({...report,videoAvailable:true,
    expiresAt:new Date(Date.now()+100000).toISOString()});
  const load=vi.spyOn(api,"loadReportVideo").mockResolvedValue(new Blob(["sample"],{type:"video/mp4"}));
  const create=vi.fn(()=>"blob:test");
  const revoke=vi.fn();
  const prior=URL.createObjectURL, clear=URL.revokeObjectURL;
  URL.createObjectURL=create;
  URL.revokeObjectURL=revoke;
  try {
    const view=render(<SharedReportPage pathname="/r/rep-4" hash={"#t="+TOKEN}/>);
    const play=await screen.findByText("今回の動画を見る");
    expect(load).not.toHaveBeenCalled();
    fireEvent.click(play);
    expect((await screen.findByLabelText("今回の観察動画")).getAttribute("src")).toBe("blob:test");
    expect(load.mock.calls[0][0]).toEqual({reportId:"rep-4",token:TOKEN});
    fireEvent.click(screen.getByText("動画を閉じる"));
    await waitFor(()=>expect(revoke).toHaveBeenCalledWith("blob:test"));
    view.unmount();
    open.mockResolvedValue({...report,videoAvailable:false});
    render(<SharedReportPage pathname="/r/rep-4" hash={"#t="+TOKEN}/>);
    await screen.findByText(/まで開けます/);
    expect(screen.queryByText("今回の動画を見る")).toBeNull();
  } finally {
    URL.createObjectURL=prior;
    URL.revokeObjectURL=clear;
    vi.restoreAllMocks();
  }
});
