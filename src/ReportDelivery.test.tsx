// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import QRCode from "qrcode";
import { ReportScreen } from "./CapillaryApp";
import { SharedReportPage } from "./SharedReportPage";
import { api } from "./api";
import { analysisTargets, type AnalyzedImageInput } from "./aiAnalysis";
import { zoomLabel, photoFrame } from "./zoomLabel";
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
  const box = within(await screen.findByTestId("delivery-box", {}, {timeout:3000}));
  fireEvent.click(box.getByText("お渡しを記録する"));
  fireEvent.click(box.getByRole("button",{name:"QRコードで受け取り"}));
  return {box,view};
}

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
  await box.findByText("お渡しを記録する");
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
  fireEvent.click(box.getByText("紙で手渡し"));
  expect((box.getByText("この内容で記録する") as HTMLButtonElement).disabled).toBe(false);
});

it("肌・頭皮の履歴からも同じ場所で発行できる", async () => {
  render(<QueryClientProvider client={new QueryClient()}>
    <SiteExamHistory customerId="p-1" subjectName="見本" />
  </QueryClientProvider>);
  fireEvent.click((await screen.findAllByTestId("site-exam-row"))[0]!);
  const box = within(await screen.findByTestId("delivery-box"));
  fireEvent.click(box.getByText("お渡しを記録する"));
  fireEvent.click(box.getByText("QRコードで受け取り"));
  fireEvent.click(box.getByText("QRコードを発行する"));
  await box.findByTestId("report-qr");
  expect(screen.getByTestId("site-report-qr")).toBeTruthy();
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
