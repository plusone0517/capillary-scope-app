// @vitest-environment jsdom
import {it,expect,vi,afterEach} from "vitest";
import {cleanup,render,screen} from "@testing-library/react";
import {VisitPhoto} from "./VisitPhoto";
import {resolveMedia} from "../functions/src/reportMedia";

afterEach(()=>{cleanup();vi.unstubAllGlobals()});
it("renders the visit immediately and reads a photo only when visible",async()=>{
 let enter:()=>void=()=>{};
 vi.stubGlobal("IntersectionObserver",class{
   constructor(cb:Function){enter=()=>cb([{isIntersecting:true}])}
   observe(){} disconnect(){}
 });
 const read=vi.fn().mockResolvedValue("blob:one");
 render(<button>結果を開く<VisitPhoto size="w-20" source={{primaryImageUrl:null,loadPhoto:read}} alt="代表写真"/></button>);
 expect(screen.getByText("結果を開く")).toBeTruthy();
 expect(read).not.toHaveBeenCalled();enter();
 expect((await screen.findByAltText("代表写真")).getAttribute("src")).toEqual("blob:one");
});
it("resolves distinct media once per request with bounded parallelism",async()=>{
 let active=0,peak=0;
 const read=vi.fn(async (key:string)=>{
   peak=Math.max(peak,++active);await Promise.resolve();active--;return "image-"+key;
 });
 const paths=Array.from({length:19},(_,i)=>String(i));
 const results=await resolveMedia([...paths,"0","1"],read);
 expect(peak).toBe(6);expect(read).toHaveBeenCalledTimes(19);
 expect(paths.map(k=>results.get(k))).toEqual(paths.map(k=>"image-"+k));
 await resolveMedia(["0"],read);expect(read).toHaveBeenCalledTimes(20);
});
