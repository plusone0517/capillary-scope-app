// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SimpleNewScreen } from "./SimpleExam";
import { api } from "./api";
import { ALL_GRANTED_CONSENT, type ConsentState } from "./consent";
import type { CapturedImage } from "./camera";

vi.mock("./api", () => import("./preview/mockApi"));
vi.mock("./CustomerPicker", () => ({ usePreselectedCustomer: () => {}, CustomerPicker: () => null }));
vi.mock("./ConsentFields", () => ({
  ConsentFields: ({onChange}: {onChange: (value: ConsentState) => void}) =>
    <button onClick={()=>onChange(ALL_GRANTED_CONSENT)}>同意の確認</button>
}));
vi.mock("./ProMode", () => ({
  useAiExam: () => ({available:true, ensure: async()=>null, release:async()=>{}, setAnalyzedTier:()=>{}, effectiveTier:"standard"}),
  AiTierSelector:()=> null, aiButtonLabel: (_:unknown, base:string)=>base,
}));
vi.mock("./DensityFieldsPanel", () => ({ DensityFieldsPanel: () => null }));
vi.mock("./CapturePanel", () => ({
  useCapturePanel: (props: object)=>({...props, guide:{running:false}, busy:false}), CaptureIntro: ()=>null, CaptureMediaDisplay: ()=>null, CaptureToolbar: ()=>null,
  CaptureControls: ({cap}: {cap:{onChange:(imgs:CapturedImage[], idx:number)=>void}})=>{
    const photos = ["one","two","two"].map((id,i):CapturedImage=>({previewUrl:"blob:"+i,dataBase64:id,mimeType:"image/jpeg"}));
    return <><button onClick={()=>cap.onChange(photos,1)}>写真を選択</button><button onClick={()=>cap.onChange(photos,0)}>代表を変更</button></>;
  },
}));
afterEach(()=>{ cleanup(); vi.restoreAllMocks(); });

it("同意後に代表写真を先に送り、重複を省き、画像別の読み取り状況と代表変更を表示する",async()=>{
  const analyze = vi.spyOn(api,"analyzeImagePatterns")
    .mockResolvedValueOnce({configured:true,quality:"partial",qualityNote:"端に反射",observations:["中央のみ確認"],candidates:[]})
    .mockResolvedValueOnce({configured:true,quality:"poor",qualityNote:"ピントが合わない",candidates:[{code:"normal",confidence:"high",reason:"対象外"}]});
  render(<QueryClientProvider client={new QueryClient()}><SimpleNewScreen go={vi.fn()} /></QueryClientProvider>);
  fireEvent.click(screen.getByText("写真を選択"));
  const button = screen.getByText("AI解析をする") as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.click(screen.getByText("同意の確認"));
  fireEvent.click(button);
  await screen.findByText(/代表写真 2（一部のみ読み取り） 端に反射 中央のみ確認/);
  expect(screen.getByText(/写真 1（不鮮明のため除外） ピントが合わない/)).toBeTruthy();
  expect(screen.getByText(/AIは形を判定できませんでした/)).toBeTruthy();
  expect(analyze.mock.calls.map(([args])=>args.image.dataBase64)).toEqual(["two","one"]);
  fireEvent.click(screen.getByText("代表を変更"));
  expect(screen.getByText(/前の画像の所見/)).toBeTruthy();
});

it("解析中に代表写真が変わったら、残りの送信を止めて照合結果を引き継がない", async () => {
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  const analyze = vi.spyOn(api, "analyzeImagePatterns").mockImplementation(async () => {
    await pending;
    return {configured:true,candidates:[{code:"normal",confidence:"high",reason:"古い画像の理由"}]};
  });
  render(<QueryClientProvider client={new QueryClient()}><SimpleNewScreen go={vi.fn()} /></QueryClientProvider>);
  fireEvent.click(screen.getByText("写真を選択"));
  fireEvent.click(screen.getByText("同意の確認"));
  fireEvent.click(screen.getByText("AI解析をする"));
  await vi.waitFor(() => expect(analyze).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByText("代表を変更"));
  finish();
  await screen.findByText(/内容を確認して再解析してください/);
  expect(analyze).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/古い画像の理由/)).toBeNull();
});
