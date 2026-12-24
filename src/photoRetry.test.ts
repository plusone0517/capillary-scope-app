// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {act,cleanup,renderHook} from "@testing-library/react";
import {api,type ObservationRecord} from "./api";
import {usePhotoRetry} from "./usePhotoRetry";
import {canReadPhoto} from "../functions/src/photoScope";
vi.mock("./api",()=>({api:{fetchStoredImageInput:vi.fn(),readStoredPhoto:vi.fn()}}));
vi.mock("./scaleDetect",()=>({readImagePixels:()=>({})}));
vi.mock("./tipReading",()=>({readTips:()=>({})}));
const mock=vi.mocked(api.fetchStoredImageInput);
const server=vi.mocked(api.readStoredPhoto);
const good={mimeType:"image/jpeg" as const,dataBase64:"abcd"};
const record=(...ids:string[])=>({id:"exam",images:ids.map(id=>({id}))} as ObservationRecord);
const tick=async(ms=1)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms);});
beforeEach(()=>{
  vi.useFakeTimers();
  vi.stubGlobal("Image",class{async decode(){}});
  mock.mockResolvedValue(good);server.mockResolvedValue(good);
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.useRealTimers();vi.resetAllMocks();});
it("keeps successful photos when retrying two failures out of four",async()=>{
  mock.mockRejectedValueOnce({code:"storage/unauthorized"}).mockRejectedValueOnce({code:"storage/object-not-found"});
  const {result}=renderHook(()=>usePhotoRetry(record("a","b","c","d"),true));
  await tick();
  expect(result.current.values.size).toBe(2);
  expect(result.current.failed.map(f=>f.number)).toEqual([1,2]);
  expect(result.current.failed[0].message).toContain("権限");
  expect(result.current.failed[1].message).toContain("見つかりません");
  expect(server).not.toHaveBeenCalled();
  act(()=>result.current.again());await tick();
  expect(mock.mock.calls.flat()).toEqual(["a","b","c","d","a","b"]);
  expect(result.current.values.size).toBe(4);
  expect(result.current.busy).toBe(false);
});
it("starts two reads, recovers through the server and limits stalled requests",async()=>{
  mock.mockImplementation(()=>new Promise(()=>{}));
  server.mockImplementationOnce(()=>new Promise(()=>{}));
  const {result}=renderHook(()=>usePhotoRetry(record("a","b","c"),true));
  await tick();expect(mock).toHaveBeenCalledTimes(2);
  await tick(6000);expect(server).toHaveBeenCalledWith("exam","a");
  expect(result.current.retrying).toEqual([1]);
  await tick(13000);expect(result.current.busy).toBe(false);
  expect(result.current.values.size).toBe(2);
  expect(result.current.failed[0].message).toContain("時間切れ");
});
it("falls back only once and distinguishes invalid images",async()=>{
  mock.mockRejectedValueOnce(new TypeError("network")).mockResolvedValueOnce({...good,dataBase64:""});
  const {result}=renderHook(()=>usePhotoRetry(record("a","b"),true));
  await tick();expect(server).toHaveBeenCalledTimes(1);
  expect(result.current.values.has("a")).toBe(true);
  expect(result.current.failed[0].message).toContain("形式");
});
it("discards pending reads when changing records",async()=>{
  mock.mockImplementationOnce(()=>new Promise(()=>{}));
  const {result,rerender}=renderHook((id:string)=>usePhotoRetry(record(id),true),{initialProps:"a"});
  await tick();rerender("b");await tick(20000);
  expect([...result.current.values.keys()]).toEqual(["b"]);expect(server).not.toHaveBeenCalled();
});
it("checks active staff, both owners and the actual listed path",()=>{
  const path="capillary/p/e/images/1.jpg";
  const staff={active:true,role:"staff",salonId:"s"};
  const patient={salonIds:["s"]};
  const obs={...patient,patientId:"p",images:[{storagePath:path}]};
  expect(canReadPhoto("e",path,staff,patient,obs)).toBe(true);
  expect(canReadPhoto("e",path,{...staff,active:false},patient,obs)).toBe(false);
  expect(canReadPhoto("e",path,{...staff,salonId:"b"},patient,obs)).toBe(false);
  expect(canReadPhoto("e",path,staff,{salonIds:["b"]},obs)).toBe(false);
  expect(canReadPhoto("e",path,staff,patient,{...obs,images:[]})).toBe(false);
  expect(canReadPhoto("other",path,staff,patient,obs)).toBe(false);
  expect(canReadPhoto("e",path,{active:true,role:"admin"},{salonIds:[]},{...obs,salonIds:[]})).toBe(true);
  expect(canReadPhoto("e",path,staff,{salonIds:[]},{...obs,salonIds:[]})).toBe(false);
});
