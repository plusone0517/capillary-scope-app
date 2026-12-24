import {beforeEach,it,expect,vi} from "vitest";
import {api} from "./api";
const {photo,get}=vi.hoisted(()=>({photo:vi.fn(),get:vi.fn()}));
vi.mock("./firebase",()=>({db:{},auth:{currentUser:{uid:"staff"}},storage:{},functions:{}}));
vi.mock("firebase/storage",()=>({ref:(_:unknown,path:string)=>path,getDownloadURL:photo}));
vi.mock("firebase/firestore",()=>({
 doc:(_:unknown,name:string,id:string)=>name+"/"+id,
 collection:(_:unknown,name:string)=>name,query:(n:string)=>n,where:vi.fn(),limit:vi.fn(),orderBy:vi.fn(),
 getDocFromServer:get,getDoc:get,getDocsFromServer:async (table:string)=>({docs:table==="reports"?[]:table==="patients"?[person]:visits}),getDocs:async (table:string)=>({docs:table==="reports"?[]:table==="patients"?[person]:visits})
}));
const person={id:"p",exists:()=>true,data:()=>({displayName:"試験",salonIds:[]})};
const visits=Array.from({length:200},(_,index)=>({
 id:"v"+index,exists:()=>true,data:()=>({
   patientId:"p",salonIds:[],status:"finalized",finger:"left_ring",patterns:["normal"],densityPerMm:6,
   images:Array.from({length:5},(_,i)=>({storagePath:index+"-"+i,isPrimary:i===2})),
   videos:[{storagePath:"clip",contentType:"video/mp4"}]
 })
}));
beforeEach(()=>{
 vi.clearAllMocks();
 get.mockImplementation(async (key:string)=>key.startsWith("patients")?person:visits[0]);
 photo.mockImplementation(async (path:string)=>"url/"+path);
});
it("returns a chart and search results without waiting for any thumbnail",async()=>{
 const history=await api.getCustomer({id:"p"});
 const recent=await api.listObservations({limit:100});
 expect(history.observations).toHaveLength(200);
 expect(recent.observations).toHaveLength(100);
 expect(photo).not.toHaveBeenCalled();
 const row=recent.observations[0]!;
 expect(await Promise.all([row.loadPhoto!(),row.loadPhoto!()])).toEqual(["url/0-2","url/0-2"]);
 expect(photo).toHaveBeenCalledTimes(1);
});
it("starts five images and video together, retaining order if one fails",async()=>{
 const ready:string[]=[];
 let release!:()=>void;
 const gate=new Promise<void>(resolve=>{release=resolve});
 photo.mockImplementation(async (path:string)=>{ready.push(path);await gate;if(path==="0-1")throw Error();return path});
 const current=api.getObservation({id:"v0"}),history=api.getSubjectHistory({id:"v0"});
 await vi.waitFor(()=>expect(ready).toHaveLength(6));
 release();const {observation}=await current;await history;
 expect(get.mock.calls.filter(([key])=>key==="observations/v0")).toHaveLength(1);
 expect(observation?.images.map(m=>m.url)).toEqual(["0-0","","0-2","0-3","0-4"]);
 expect(observation?.video?.url).toBe("clip");
});
