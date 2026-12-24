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
  <button onClick={()=>onChange({aiAnalysis:"granted"})}>同意</button>}));
vi.mock("./FieldGuide",()=>({useConditions:()=>({fields:{}}),useFieldGuide:()=>({links:[]})}));
vi.mock("./VideoStill",()=>({useVideoStill:()=>({}),VideoStillNote:()=>null}));
vi.mock("./CapturePanel",()=>({
  useCapturePanel:(p:any)=>({...p,guide:{}}),CaptureMediaDisplay:()=>null,
  CaptureIntro:()=>null,CaptureToolbar:()=>null,
  CaptureControls:({cap}:any)=><button onClick={()=>cap.onChange([{previewUrl:"test-photo",dataBase64:"demo",mimeType:"image/jpeg"}],0)}>写真</button>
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
function start(){
  render(<QueryClientProvider client={new QueryClient()}><SimpleNewScreen go={()=>{}}/></QueryClientProvider>);
  click("対象を選択");
  click("写真");
}
it("defaults only opted-in capture sessions to automatic without starting the camera",()=>{
  const {result}=renderHook(()=>useCaptureSequence(true,[],false,false,false,async()=>true,true));
  expect(result.current.mode).toBe("auto");
  expect(result.current.running).toBe(false);
});
it("chains analysis and text once after consent without saving",async()=>{
  start();
  expect(screen.getByText("全自動モード").getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByText("全自動で下書きを作る")).toBeNull();
  click("同意");
  expect(screen.getByText(/最大20円/)).toBeTruthy();
  click("全自動で下書きを作る");
  await screen.findByDisplayValue("テスト所見");
  expect(api.analyzeImagePatterns).toHaveBeenCalledTimes(1);
  expect(api.draftReportText).toHaveBeenCalledTimes(1);
  expect(api.draftReportText.mock.calls[0][0].patterns).toEqual([capillaryPatterns[0].code]);
  expect(api.createObservation).not.toHaveBeenCalled();
  click("手動モード");
  expect(screen.getByDisplayValue("テスト所見")).toBeTruthy();
});
it("saves chosen shapes and text manually with no AI calls",async()=>{
  start();
  click("手動モード");
  click("28種から選ぶ");
  const shape=screen.getByText("No.1 "+capillaryPatterns[0].name);
  fireEvent.click(shape);
  fireEvent.change(screen.getByLabelText("所見のまとめ"),{target:{value:"手書き所見"}});
  click("全自動モード");
  click("手動モード");
  click("下書き保存して確認する");
  await waitFor(()=>expect(api.createObservation).toHaveBeenCalledTimes(1));
  expect(api.createObservation.mock.calls[0][0]).toMatchObject({patterns:[capillaryPatterns[0].code],summaryNote:"手書き所見"});
  expect(api.analyzeImagePatterns).not.toHaveBeenCalled();
  expect(api.draftReportText).not.toHaveBeenCalled();
});
it("does not draft or save if no shape can be determined",async()=>{
  api.analyzeImagePatterns.mockResolvedValueOnce({configured:true,candidates:[]});
  start();click("同意");click("全自動で下書きを作る");
  await screen.findByText(/形を特定できません/);
  expect(api.draftReportText).not.toHaveBeenCalled();
  expect(api.createObservation).not.toHaveBeenCalled();
});
it("does not continue to paid text generation after leaving the visit",async()=>{
  let finish!:(value:unknown)=>void;
  api.analyzeImagePatterns.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
  start();click("同意");click("全自動で下書きを作る");
  await waitFor(()=>expect(api.analyzeImagePatterns).toHaveBeenCalledTimes(1));
  cleanup();
  finish({configured:true,candidates:[{code:capillaryPatterns[0].code,confidence:"high"}]});
  await new Promise(resolve=>setTimeout(resolve,0));
  expect(api.draftReportText).not.toHaveBeenCalled();
});
it("does not start AI on a mode switch or erase manual text",()=>{
  start();click("同意");click("手動モード");
  fireEvent.change(screen.getByLabelText("所見のまとめ"),{target:{value:"確認中"}});
  click("全自動モード");
  const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
  click("全自動で下書きを作る");
  expect(screen.getByDisplayValue("確認中")).toBeTruthy();
  expect(api.analyzeImagePatterns).not.toHaveBeenCalled();
  confirm.mockRestore();
});
