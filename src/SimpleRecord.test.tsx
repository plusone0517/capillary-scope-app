// @vitest-environment jsdom
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SimpleNewScreen } from "./SimpleExam";
import { useCaptureSequence } from "./CaptureSequence";
import { capillaryPatterns } from "./patterns";

const api = vi.hoisted(()=>({
  analyzeImagePatterns:vi.fn(), draftReportText:vi.fn(), createObservation:vi.fn()
}));
vi.mock("./api",()=>({api,describeFirebaseError:()=>"エラー"}));
vi.mock("./CustomerPicker",()=>({
  usePreselectedCustomer:()=>{},
  CustomerPicker:({onChange}:any)=><button onClick={()=>onChange({id:"test",displayName:"テスト"})}>対象を選択</button>
}));
vi.mock("./ConsentFields",()=>({ConsentFields:({onChange}:any)=>
  <>{["granted","declined"].map(a=><button key={a} onClick={()=>onChange({aiAnalysis:a,caseUse:"declined",futureResearch:"declined"})}>{a==="granted"?"同意":"AIなし"}</button>)}</>}));
vi.mock("./FieldGuide",()=>({useConditions:()=>({fields:{}}),useFieldGuide:()=>({links:[]})}));
vi.mock("./VideoStill",()=>({useVideoStill:()=>({}),VideoStillNote:()=>null}));
vi.mock("./CapturePanel",()=>({
  useCapturePanel:(p:any)=>({...p,support:{kind:"ok"},guide:{},cameraOn:true,stopStream:()=>{},recorderOk:true,startRecording:()=>p.onVideoChange({previewUrl:"video-test",durationSec:10})}),CaptureMediaDisplay:()=>null,
  CaptureIntro:()=>null,CaptureToolbar:()=>null,
  CaptureControls:({cap}:any)=><><button onClick={()=>cap.onChange([{previewUrl:"test-photo",dataBase64:"demo",mimeType:"image/jpeg"}],0)}>写真取込</button>
    <button onClick={()=>cap.onChange(Array.from({length:5},(_,i)=>({previewUrl:"test-"+i,dataBase64:"demo",mimeType:"image/jpeg"})),0)}>5枚撮影</button></>
}));
vi.mock("./ProMode",()=>({
  AiTierSelector:()=>null,aiButtonLabel:(_:unknown,s:string)=>s,
  useAiExam:()=>({available:true,effectiveTier:"standard",live:true,priceOf:()=>10,paidFor:()=>false,
    ensure:async()=>null,release:async()=>{},setAnalyzedTier:()=>{}})
}));
beforeEach(()=>{
  api.createObservation.mockResolvedValue({id:"new"});
  api.analyzeImagePatterns.mockResolvedValue({configured:true,candidates:[{code:capillaryPatterns[0].code,confidence:"high"}]});
  api.draftReportText.mockResolvedValue({configured:true,summary:"テスト所見"});
});
afterEach(()=>{cleanup();vi.clearAllMocks()});
const click=(s:string)=>fireEvent.click(screen.getByText(s));
function start(ai=true){
  render(<QueryClientProvider client={new QueryClient()}><SimpleNewScreen go={()=>{}}/></QueryClientProvider>);
  click("対象を選択");
  expect(screen.queryByText("結果を確認する")).toBeNull();
  expect(screen.queryByText("写真撮影へ進む")).toBeNull();
  click(ai ? "同意" : "AIなし");
  click("写真撮影へ進む");
  click("写真取込");
  click("この写真で動画へ進む");
  click("写真のみで進む（血流速度は未測定）");
}
it("defaults only opted-in capture sessions to automatic without starting the camera",()=>{
  const {result}=renderHook(()=>useCaptureSequence(true,[],false,false,false,async()=>true,true));
  expect(result.current.mode).toBe("auto");
  expect(result.current.running).toBe(false);
});
it("chains analysis and text once after consent without saving",async()=>{
  start();
  expect(screen.getByText("全自動モード").getAttribute("aria-pressed")).toBe("true");

  expect(screen.getByText(/最大20円/)).toBeTruthy();
  click("全自動で解析する");
  await screen.findByDisplayValue("テスト所見");
  expect(api.analyzeImagePatterns).toHaveBeenCalledTimes(1);
  expect(api.draftReportText).toHaveBeenCalledTimes(1);
  expect(api.draftReportText.mock.calls[0][0].patterns).toEqual([capillaryPatterns[0].code]);
  expect(api.createObservation).not.toHaveBeenCalled();
  click("手動モード");
  expect(screen.getByDisplayValue("テスト所見")).toBeTruthy();
});
it("saves chosen shapes and text manually with no AI calls",async()=>{
  start(false);
  expect(screen.queryByText("全自動で解析する")).toBeNull();
  click("手動モード");
  click("28種から選ぶ");
  const shape=screen.getByText("No.1 "+capillaryPatterns[0].name);
  fireEvent.click(shape);
  fireEvent.change(screen.getByLabelText("所見のまとめ"),{target:{value:"手書き所見"}});
  click("全自動モード");
  click("手動モード");
  click("結果を確認する");
  await waitFor(()=>expect(api.createObservation).toHaveBeenCalledTimes(1));
  expect(api.createObservation.mock.calls[0][0]).toMatchObject({patterns:[capillaryPatterns[0].code],summaryNote:"手書き所見"});
  expect(api.analyzeImagePatterns).not.toHaveBeenCalled();
  expect(api.draftReportText).not.toHaveBeenCalled();
});
it("does not draft or save if no shape can be determined",async()=>{
  api.analyzeImagePatterns.mockResolvedValueOnce({configured:true,candidates:[]});
  start();click("全自動で解析する");
  await screen.findByText(/形を特定できません/);
  expect(api.draftReportText).not.toHaveBeenCalled();
  expect(api.createObservation).not.toHaveBeenCalled();
});
it("does not continue to paid text generation after leaving the visit",async()=>{
  let finish!:(value:unknown)=>void;
  api.analyzeImagePatterns.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
  start();click("全自動で解析する");
  await waitFor(()=>expect(api.analyzeImagePatterns).toHaveBeenCalledTimes(1));
  cleanup();
  finish({configured:true,candidates:[{code:capillaryPatterns[0].code,confidence:"high"}]});
  await new Promise(resolve=>setTimeout(resolve,0));
  expect(api.draftReportText).not.toHaveBeenCalled();
});
it("does not start AI on a mode switch or erase manual text",()=>{
  start();click("手動モード");
  fireEvent.change(screen.getByLabelText("所見のまとめ"),{target:{value:"確認中"}});
  click("全自動モード");
  const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
  click("全自動で解析する");
  expect(screen.getByDisplayValue("確認中")).toBeTruthy();
  expect(api.analyzeImagePatterns).not.toHaveBeenCalled();
  confirm.mockRestore();
});

it("moves from five photos to recording and opens the result once",async()=>{
  const go=vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><SimpleNewScreen go={go}/></QueryClientProvider>);
  click("対象を選択");click("同意");click("写真撮影へ進む");
  click("5枚撮影");
  expect(screen.queryByText("結果を確認する")).toBeNull();
  click("10秒間録画する");
  expect(screen.queryByText(/下書き/)).toBeNull();
  expect(api.createObservation).not.toHaveBeenCalled();
  click("結果を確認する");
  await waitFor(()=>expect(go).toHaveBeenCalledWith({kind:"report",id:"new"}));
  expect(api.createObservation).toHaveBeenCalledTimes(1);
  expect(api.createObservation.mock.calls[0][0].images).toHaveLength(5);
  expect(api.createObservation.mock.calls[0][0].video.durationSec).toBe(10);
});
it("keeps photos after a save failure and only retries on request",async()=>{
  api.createObservation.mockRejectedValueOnce(new Error("offline"));
  start(false);
  click("手動モード");
  click("結果を確認する");
  await screen.findByText(/保存できませんでした/);
  expect(api.createObservation).toHaveBeenCalledTimes(1);
  click("結果を確認する");
  await waitFor(()=>expect(api.createObservation).toHaveBeenCalledTimes(2));
  expect(api.createObservation.mock.calls[1][0].images).toEqual(api.createObservation.mock.calls[0][0].images);
});
