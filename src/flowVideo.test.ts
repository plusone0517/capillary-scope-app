import { afterEach,expect,it,vi } from "vitest";
import { loadMessage, mediaEvent, readFlowBlob, type FlowPart } from "./flowVideo";
const part:FlowPart={offset:0,generation:"22",total:4,mime:"video/webm",data:btoa("clip")};
const read=(fetchStoredBlob:()=>Promise<Blob>,fetchFlowPart:()=>Promise<FlowPart>,signal=new AbortController().signal)=>
  readFlowBlob({fetchStoredBlob,fetchFlowPart},"obs","path",signal,vi.fn());
afterEach(()=>{vi.useRealTimers()});
it("通常は保存済みの動画を直接使う",async()=>{
  const fallback=vi.fn();
  expect((await read(async()=>new Blob(["clip"]),fallback)).size).toBe(4);
  expect(fallback).not.toHaveBeenCalled();
});
it("実際に報告された再試行上限で、同じ検査からの分割受信に切り替える",async()=>{
  const fallback=vi.fn(async()=>part);
  const clip=await read(async()=>{throw {code:"storage/retry-limit-exceeded"}},fallback);
  expect(fallback).toHaveBeenCalledWith({id:"obs",path:"path",offset:0});
  expect(await clip.text()).toBe("clip");
});
it("6秒後に切り替えて連結し、元の取得結果が遅れても混ざらない",async()=>{
  vi.useFakeTimers();
  const size=2*1024*1024;
  const fallback=vi.fn().mockResolvedValueOnce({...part,data:btoa("a".repeat(size)),total:size+4})
    .mockResolvedValueOnce({...part,offset:size,total:size+4});
  const promise=read(()=>new Promise(()=>{}),fallback);
  await vi.advanceTimersByTimeAsync(6000);
  expect((await promise).size).toBe(size+4);
  expect(fallback).toHaveBeenLastCalledWith({id:"obs",path:"path",generation:"22",offset:size});
});
it("分割途中の版の変化、ファイルの欠落は解析に渡さない",async()=>{
  const size=2*1024*1024;
  const original=async()=>new Blob();
  const fallback=vi.fn().mockResolvedValueOnce({...part,data:btoa("a".repeat(size)),total:size+4})
    .mockResolvedValueOnce({...part,offset:size,generation:"24",total:size+4});
  await expect(read(original,fallback)).rejects.toThrow(/変更/);
  await expect(read(original,async()=>({...part,total:5}))).rejects.toThrow(/不足/);
});
it("権限がない場合と画面を閉じたあとに別の取得を行わない",async()=>{
  const fallback=vi.fn();
  await expect(read(async()=>{throw {code:"storage/unauthorized"}},fallback)).rejects.toBeTruthy();
  const controller=new AbortController();
  const p=read(()=>new Promise(()=>{}),fallback,controller.signal);
  controller.abort();
  await expect(p).rejects.toThrow();
  expect(fallback).not.toHaveBeenCalled();
  expect(loadMessage({code:"functions/permission-denied"})).toContain("権限");
});
it("分割受信と再生準備のどちらも待ち続けない",async()=>{
  vi.useFakeTimers();
  const fallback=read(async()=>new Blob(),()=>new Promise(()=>{}));
  const media=mediaEvent(new EventTarget() as HTMLVideoElement,"loadedmetadata",()=>{},10000);
  const assertions=Promise.all([expect(fallback).rejects.toThrow(/受信/),expect(media).rejects.toThrow(/形式/)]);
  await vi.advanceTimersByTimeAsync(25000);
  await assertions;
});
