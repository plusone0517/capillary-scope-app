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
   recordedAt:{toDate:()=>new Date(1700000000000-index*60000)},
   patientId:"p",salonIds:[] as string[],status:"finalized",finger:"left_ring",patterns:["normal"],densityPerMm:6,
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

it("prepares the previous visit without waiting for current photos or refetching the prior chart",async()=>{
 let unblock!:()=>void;
 const gate=new Promise<void>(resolve=>{unblock=resolve});
 photo.mockImplementation(async (path:string)=>{if(path.startsWith("0-"))await gate;return path;});
 const detail=api.getObservation({id:"v0"});
 try{
   const comparison=await api.getSubjectHistory({id:"v0",comparison:true});
   expect(comparison.previous?.id).toBe("v1");
   expect(comparison.previous?.images.map(x=>x.url)).toEqual(["1-0","1-1","1-2","1-3","1-4"]);
   expect(comparison.previous?.video).toBeNull();
   expect(comparison.previous?.receiveToken).toBeNull();
   expect(get.mock.calls.map(([key])=>key).sort()).toEqual(["observations/v0","patients/p"]);
   expect(photo.mock.calls.filter(([key])=>key==="clip")).toHaveLength(1);
 }finally{unblock();await detail;}
});
it("never loads other salons or patients, including for an administrator",async()=>{
 const saved=visits.slice(1,3);
 try{
   visits[1]={...saved[0],data:()=>({...saved[0].data(),salonIds:["other"]})};
   visits[2]={...saved[1],data:()=>({...saved[1].data(),patientId:"other"})};
   const results=await api.getSubjectHistory({id:"v0",comparison:true});
   expect(results.previous?.id).toBe("v3");
   expect(results.observations).toHaveLength(198);
   expect(photo.mock.calls.every(([path])=>path.startsWith("3-"))).toBe(true);
 }finally{visits.splice(1,2,...saved);}
});
it("first visit does not request future photos",async()=>{
 const data=await api.getSubjectHistory({id:"v199",comparison:true});
 expect(data.previous).toBeNull();
 expect(photo).not.toHaveBeenCalled();
});
it("releases the report after eight seconds if one URL never returns",async()=>{
 vi.useFakeTimers();
 try{
   photo.mockImplementation(async (path:string)=>path==="0-1"?new Promise(()=>{}):path);
   const data=api.getObservation({id:"v0"});
   await vi.advanceTimersByTimeAsync(8001);
   expect((await data).observation?.images.map(i=>i.url)).toEqual(["0-0","","0-2","0-3","0-4"]);
   expect(vi.getTimerCount()).toBe(0);
 }finally{vi.useRealTimers();}
});
it("overlaps both sets of photos for a 200-visit history (simulated 500ms URL requests)",async()=>{
 vi.useFakeTimers();
 try{
   photo.mockImplementation((path:string)=>new Promise(resolve=>setTimeout(()=>resolve(path),500)));
   const start=Date.now();
   let sequential=0,parallel=0;
   const baseline=Promise.all([api.getObservation({id:"v0"}),api.getSubjectHistory({id:"v0"})])
     .then(()=>api.getObservation({id:"v1"})).then(()=>{sequential=Date.now()-start;});
   await vi.advanceTimersByTimeAsync(1000);await baseline;
   const next=Date.now();
   const optimized=Promise.all([api.getObservation({id:"v0"}),api.getSubjectHistory({id:"v0",comparison:true})])
     .then(([,history])=>{expect(history.previous?.id).toBe("v1");parallel=Date.now()-next;});
   await vi.advanceTimersByTimeAsync(1000);await optimized;
   expect([sequential,parallel]).toEqual([1000,500]);
 }finally{vi.useRealTimers();}
});
