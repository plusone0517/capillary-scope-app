// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import QRCode from "qrcode";
import { reportAddress } from "./ReportMail";
import { ReportScreen } from "./CapillaryApp";
import { SharedReportPage } from "./SharedReportPage";
import { api } from "./api";
import { analysisTargets, type AnalyzedImageInput } from "./aiAnalysis";
import { zoomLabel, photoFrame } from "./zoomLabel";
import { summarizeLoopWidths } from "./loopWidth";
import type { DensityMeasurement } from "./densityCount";
import { SiteExamHistory } from "./SiteExamHistory";

vi.mock("./auth/AuthGate", () => ({ useAuth: () => ({status:"signedOut"}), logout:vi.fn() }));
vi.mock("./api", () => import("./preview/mockApi"));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function openQr(id: string) {
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  const view = render(<QueryClientProvider client={client}>
    <ReportScreen key={id} id={id} go={vi.fn()} mode="simple" />
  </QueryClientProvider>);
  if(id==="obs-2"){
    const review=await screen.findByTestId("report-review",{}, {timeout:3000});
    expect(screen.queryByTestId("delivery-box")).toBeNull();
    expect(screen.queryByTestId("visit-overview")).toBeNull();
    expect(review.textContent).toContain("折り返しの幅");
    expect(review.textContent).toContain("流れの安定性");
    fireEvent.click(within(review).getByRole("button",{name:"確認できた項目だけでレポートを作成"}));
  }
  const box = within(await screen.findByTestId("delivery-box", {}, {timeout:3000}));
  fireEvent.click(box.getByText("レポートのお渡し"));
  fireEvent.click(box.getByRole("button",{name:"QRコードで渡す"}));
  return {box,view};
}

it("再評価では動画も写真も選択でき、確定・共有・AI実行は自動で行わない",async()=>{
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  const base=(await api.getObservation({id:"obs-2"})).observation!;
  const partial={...base,id:"sample",status:"draft" as const,video:{url:"blob:test",storagePath:"sample/clip",mimeType:"video/webm",durationSec:10}};
  vi.spyOn(api,"getObservation").mockImplementation(async({id})=>({observation:id==="sample"?partial:null}));
  const issue=vi.spyOn(api,"finalizeObservation");
  const ai=vi.spyOn(api,"analyzeImagePatterns");
  const go=vi.fn();
  render(<QueryClientProvider client={client}><ReportScreen id="sample" go={go} mode="simple"/></QueryClientProvider>);
  const review=await screen.findByTestId("report-review",{}, {timeout:3000});
  fireEvent.click(within(review).getByRole("button",{name:"写真を再読み込みして評価する"}));
  expect(go).toHaveBeenCalledWith({kind:"edit",id:"sample",recheck:"photos"});
  fireEvent.click(within(review).getByRole("radio",{name:"動画から確認"}));
  fireEvent.click(within(review).getByRole("button",{name:"動画を再読み込みして評価する"}));
  expect(go).toHaveBeenCalledWith({kind:"measure",id:"sample"});
  expect(screen.queryByTestId("visit-overview")).toBeNull();
  fireEvent.click(within(review).getByText("確認できた項目だけでレポートを作成"));
  expect(screen.getByTestId("six-results").querySelector('[data-item="shape"]')).toBeTruthy();
  expect(screen.getByTestId("six-results").querySelector('[data-item="speed"]')).toBeNull();
  fireEvent.click(screen.getByText("未確認の項目を見直す"));
  expect(screen.queryByTestId("visit-overview")).toBeNull();
  expect(screen.getByTestId("report-review")).toBeTruthy();
  expect(issue).not.toHaveBeenCalled();
  expect(ai).not.toHaveBeenCalled();
});

it("未確認の項目が変わったら再確認し、6項目そろえば選択画面を省く",async()=>{
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  const base=(await api.getObservation({id:"obs-2"})).observation!;
  const id="draft-test";
  const photo={id:"field-1",url:"blob:test",isPrimary:true};
  const empty={...base,id,status:"draft" as const,patterns:[],images:[photo],
    densityPerMm:null,densityMeasurement:null,densityFields:[],flowSpeedPxPerSec:null,
    flowSpeedMmPerSec:null,flowCheck:undefined,segmentsPx:undefined,flowSpeedMethod:null,
    video:{url:"blob:test",storagePath:"sample/clip",mimeType:"video/webm",durationSec:10}};
  vi.spyOn(api,"getObservation").mockImplementation(async(args)=>({observation:args.id===id?empty:null}));
  render(<QueryClientProvider client={client}><ReportScreen id={id} go={vi.fn()} mode="simple"/></QueryClientProvider>);
  const first=await screen.findByTestId("report-review");
  expect(first.textContent).toContain("6項目はまだ評価できていません");
  fireEvent.click(within(first).getByText("撮影記録だけでレポートを作成"));
  expect(screen.queryByTestId("six-results")).toBeNull();
  expect(screen.getByTestId("visit-overview")).toBeTruthy();
  const measurement:DensityMeasurement={
    method:"manual_tap",points:[{x:.3,y:.3},{x:.5,y:.32},{x:.7,y:.35}],
    line:{start:{x:.25,y:.2},end:{x:.75,y:.25}},umPerPx:1.25,calibrationSource:"auto_scale",
    imageWidthPx:1600,imageHeightPx:900,lengthMm:1,count:3,densityPerMm:3,
    loopWidth:summarizeLoopWidths([30,40,50])};
  const counted={...empty,patterns:["normal"],densityPerMm:3,
    densityFields:[{imageKey:photo.id,status:"counted",measurement}],densityMeasurement:measurement,
    flowSpeedMethod:"auto",flowSpeedPxPerSec:60,flowSpeedMmPerSec:0.12,calibrationUmPerPx:2,
    flowCheck:{version:1,parts:[60,null,60],issue:"contrast"}};
  client.setQueryData(["observation",id],{observation:counted});
  const again=await screen.findByTestId("report-review");
  expect(again.textContent).toContain("1項目はまだ評価できていません");
  expect(again.querySelector("fieldset")!.textContent).toContain("流れの安定性");
  expect(screen.queryByTestId("visit-overview")).toBeNull();
  client.setQueryData(["observation",id],{observation:{...counted,flowCheck:{version:1,parts:[60,60,60],issue:"ok"}}});
  expect((await screen.findByTestId("six-results")).querySelectorAll("[data-item]")).toHaveLength(6);
  expect(screen.queryByTestId("report-review")).toBeNull();
});

it("下書きの確定→実際のQR描画→手動で記録→スマホの受取画面", async () => {
  const save = vi.spyOn(api, "addReportDelivery");
  const issue = vi.spyOn(api, "finalizeObservation");
  const encode = vi.spyOn(QRCode, "toString");
  const {box, view} = await openQr("obs-2");
  const submit = box.getByText("QRでのお渡しを記録する") as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  fireEvent.submit(submit.form!);
  expect(issue).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(box.getByText("レポートを確定してQRを表示"));
  const review=screen.getByRole("dialog",{name:"未記録の項目を確認"});
  expect(review.textContent).toContain("本数");
  expect(issue).not.toHaveBeenCalled();
  fireEvent.click(within(review).getByText("戻って確認する"));
  expect(issue).not.toHaveBeenCalled();
  fireEvent.click(box.getByText("レポートを確定してQRを表示"));
  fireEvent.click(screen.getByText("この内容で確定してQRを発行する"));
  const qr = await box.findByTestId("report-qr", {}, {timeout:3000});
  expect(decodeURIComponent(qr.getAttribute("src")!)).toContain("<svg");
  expect(screen.getByAltText("受け取りQRコード").getAttribute("src")).toBe(qr.getAttribute("src"));
  expect(issue).toHaveBeenCalledTimes(1);
  expect(save).not.toHaveBeenCalled();
  expect(submit.disabled).toBe(false);
  fireEvent.click(submit);
  await waitFor(()=>expect(save).toHaveBeenCalledWith(expect.objectContaining({method:"qr",reportId:"obs-2",customerId:"p-2"})));
  await box.findByText("レポートのお渡し");
  const url = new URL(String(encode.mock.calls[0]![0]));
  expect(url.pathname).toBe("/r/rep-obs-2");
  view.unmount();
  render(<SharedReportPage pathname={url.pathname} hash={url.hash} />);
  expect(await screen.findByText(/まで開けます/, {}, {timeout:3000})).toBeTruthy();
});

it("QR描画失敗では記録不可、再表示でトークンを再発行しない", async () => {
  const issue = vi.spyOn(api, "issueReportQr");
  vi.spyOn(QRCode,"toString").mockImplementationOnce(()=>{ throw new Error("render"); });
  const {box} = await openQr("obs-5");
  fireEvent.click(box.getByText("QRコードを発行する"));
  await box.findByText("QRコードを表示できませんでした。");
  expect((box.getByText("QRでのお渡しを記録する") as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(box.getByText("表示を再試行する"));
  await box.findByTestId("report-qr");
  expect(issue).toHaveBeenCalledTimes(1);
  expect(issue).toHaveBeenCalledWith({reportId:"rep-5"});
});

it("発行失敗でも他のお渡し方法は選べる", async () => {
  vi.spyOn(api, "issueReportQr").mockRejectedValueOnce(new Error("発行失敗"));
  const {box} = await openQr("obs-6");
  fireEvent.click(box.getByText("QRコードを発行する"));
  await screen.findByRole("alert");
  expect((box.getByText("QRでのお渡しを記録する") as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(box.getByText("印刷して渡す"));
  expect((box.getByText("手渡し済みとして記録する") as HTMLButtonElement).disabled).toBe(false);
});

it("肌・頭皮の履歴からも同じ場所で発行できる", async () => {
  render(<QueryClientProvider client={new QueryClient()}>
    <SiteExamHistory customerId="p-1" subjectName="見本" />
  </QueryClientProvider>);
  fireEvent.click((await screen.findAllByTestId("site-exam-row"))[0]!);
  const box = within(await screen.findByTestId("delivery-box"));
  fireEvent.click(box.getByText("レポートのお渡し"));
  fireEvent.click(box.getByText("QRコードで渡す"));
  fireEvent.click(box.getByText("QRコードを発行する"));
  await box.findByTestId("report-qr");
  expect(screen.getByTestId("site-report-qr")).toBeTruthy();
});

it("メールの宛先は一件だけ。区切り、ヘッダーの追加、改行は許可しない",()=>{
  for(const input of ["a@example.org,b@example.org","a@example.org?bcc=b@example.org",
      "test%0Abcc@example.org","a@example.org\r\nbcc:b@example.org","xx..yy@mail.jp","abc","a@-server.jp"]){
    expect(reportAddress(input)).toBe("");
  }
  expect(reportAddress("staff+1@example.jp")).toBe("staff+1@example.jp");
});

it("カルテのアドレスか今回だけの宛先で作成し、作成だけでは記録しない",async()=>{
  const issue=vi.spyOn(api,"issueReportQr");
  const save=vi.spyOn(api,"addReportDelivery");
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<QueryClientProvider client={client}><ReportScreen id="obs-5" go={vi.fn()} mode="simple" /></QueryClientProvider>);
  const box=within(await screen.findByTestId("delivery-box",{}, {timeout:3000}));
  expect(box.queryByText("QRコードを発行する")).toBeNull();
  fireEvent.click(box.getByRole("button",{name:"レポートのお渡し"}));
  expect(box.queryByText(/LINE/)).toBeNull();
  fireEvent.click(box.getByText("メールで送る"));
  await box.findByText("hanako@example.com");
  expect(issue).not.toHaveBeenCalled();
  fireEvent.click(box.getByText("閲覧リンクを発行"));
  const anchor=await box.findByRole("link",{name:"メールアプリを開く"});
  const url=new URL(anchor.getAttribute("href")!);
  expect(url.protocol).toBe("mailto:");
  expect(url.pathname).toBe("hanako@example.com");
  expect(url.searchParams.get("body")).toContain("/r/rep-5#t=preview-token-for-ui-check");
  expect(url.searchParams.get("body")).not.toMatch(/山田|花子|hanako@example/);
  expect(issue).toHaveBeenCalledTimes(1);
  expect(box.queryByText("送信済みとして記録する")).toBeNull();
  anchor.addEventListener("click",event=>event.preventDefault(),{once:true});
  fireEvent.click(anchor);
  expect(save).not.toHaveBeenCalled();
  expect(box.getByText("送信済みとして記録する")).toBeTruthy();
  fireEvent.click(box.getByText("直接入力"));
  expect(box.queryByRole("link")).toBeNull();
  const field=box.getByLabelText("送信先メールアドレス");
  fireEvent.change(field,{target:{value:"another+1@example.org"}});
  expect(box.queryByText("送信済みとして記録する")).toBeNull();
  expect(box.getByRole("link").getAttribute("href")).toContain("another%2B1@example.org");
  fireEvent.click(box.getByText("顧客カルテのアドレス"));
  expect(box.getByRole("link").getAttribute("href")).toContain("hanako@example.com");
  fireEvent.click(box.getByText("QRコードで渡す"));
  await box.findByTestId("report-qr");
  expect(issue).toHaveBeenCalledTimes(1);
  expect(save).not.toHaveBeenCalled();
});

const img = (name: string): AnalyzedImageInput => ({dataBase64:name,previewUrl:"blob:"+name,mimeType:"image/jpeg"});
it("動画があっても最後に選んだ代表写真を優先し、異なる画像を最大5枚まで使う",()=>{
  const photos = ["a","b","c","d","e"].map(img);
  const frames = ["x","y","z","w"].map(img);
  const picked = analysisTargets(photos,4,frames);
  expect(picked.map(p=>p.dataBase64)).toEqual(["e","x","a","y","b"]);
  expect(analysisTargets(photos,4,[])[0]).toBe(photos[4]);
  expect(analysisTargets([],0,frames)).toEqual(frames);
});
it("動画から保存した同じ画像や再取り込みを重複して解析しない",()=>{
  const same = {...img("a"),previewUrl:"blob:second"};
  expect(analysisTargets([img("a"),same],1,[img("a"),img("b")])).toEqual([same,img("b")]);
});

it("今回の動画のみ発行時に選択し、再発行時にはオフへ戻す",async()=>{
  const base = (await api.getObservation({id:"obs-5"})).observation!;
  const storagePath="capillary/preview/obs-5/videos/video-temp.mp4";
  vi.spyOn(api,"getObservation").mockImplementation(async({id})=>id==="obs-5" ?
    { observation:{...base,receiveToken:null, video:{storagePath,url:"blob:clip",mimeType:"video/mp4",durationSec:5}} } :
    {observation:null});
  const issue=vi.spyOn(api,"issueReportQr").mockResolvedValue({
    token:"preview-token-for-ui-check",expiresAt:"2027-01-12",includesVideo:true,
  });
  const {box}=await openQr("obs-5");
  const choice=screen.getByRole("checkbox",{name:/今回の動画を含める/}) as HTMLInputElement;
  expect(choice.checked).toBe(false);
  fireEvent.click(choice);
  expect(issue).not.toHaveBeenCalled();
  fireEvent.click(box.getByText("QRコードを発行する"));
  expect(screen.getByRole("dialog",{name:"未記録の項目を確認"}).textContent).toContain("血流の速さ");
  expect(issue).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("この内容でQRを発行する"));
  await box.findByTestId("report-qr");
  expect(issue).toHaveBeenCalledWith({reportId:"rep-5",includeVideoPath:storagePath});
  expect(screen.getByText(/発行済みのQR.*今回の動画あり/)).toBeTruthy();
  expect(choice.checked).toBe(false);
  fireEvent.click(screen.getByText("動画なしでQRを再発行"));
  fireEvent.click(screen.getByText("この内容でQRを発行する"));
  await waitFor(()=>expect(issue).toHaveBeenLastCalledWith({reportId:"rep-5"}));
});

it("retains zoom per photo even without a count, and distinguishes device settings",()=>{
  const base={frameWidth:640,frameHeight:480,cameraZoom:null};
  for(const digitalZoom of [1,1.5,2,3]){
    const frame=photoFrame({...base,digitalZoom,fraction:1/digitalZoom});
    expect(zoomLabel(undefined,frame)).toBe("ズーム "+digitalZoom+"倍");
  }
  expect(zoomLabel(undefined,{...base,fraction:1,digitalZoom:1,cameraZoom:125})).toBe("カメラ設定値 125");
  expect(zoomLabel()).toBe("");
  expect(photoFrame({...base,fraction:1/3,digitalZoom:1})).toBeUndefined();
  expect(photoFrame({...base,fraction:0.5,digitalZoom:NaN})).toBeUndefined();
  const measured={frame:{...base,fraction:0.5},imageWidthPx:320,imageHeightPx:240} as DensityMeasurement;
  expect(zoomLabel(measured)).toBe("撮影時のズーム 約2.0倍");
  expect(zoomLabel(measured,{...base,fraction:1,digitalZoom:1})).toBe("ズーム 1倍");
});
