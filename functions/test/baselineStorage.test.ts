import {expect,it,vi,beforeEach} from "vitest";
import {ageBand,checkChoices,version} from "../src/surveySchema";
const store=vi.hoisted(()=>new Map<string,any>());
vi.mock("firebase-functions/v2/https",()=>({onCall:(_:unknown,fn:any)=>fn,HttpsError:Error}));
vi.mock("firebase-functions/v2/firestore",()=>({onDocumentWritten:(_:unknown,fn:any)=>fn}));
vi.mock("firebase-admin/firestore",()=>({FieldValue:{serverTimestamp:()=>1},getFirestore:()=>({
 collection:(name:string)=>({where:()=>({key:"query"}),doc:(id="random")=>({id,key:name+"/"+id})}),
 runTransaction:(fn:any)=>fn({
   getAll:(...keys:any[])=>keys.map(({key:k})=>({data:()=>store.get(k)})),
   get:({key:k}:any)=>k==="query"?{docs:[{ref:{id:"o",key:"baselineResponses/o"}}]}:({data:()=>store.get(k)}),
   create:({key:k}:any,d:unknown)=>store.set(k,d),delete:({key:k}:any)=>store.delete(k),
   update:({key:k}:any,d:any)=>store.set(k,{...store.get(k),...d})
 })
})}));
import {baselineSurvey,cleanBaselineSurvey} from "../src/baselineSurvey";
const run=(data:object={})=>(baselineSurvey as any)({auth:{uid:"s"},data:{
 id:"o",patientId:"p",requestId:"req",action:"save",answers:{condition:[1]},staff:{},version,
 temp:null,zoom:null,research:true,metrics:{width:40,name:"secret"},...data}});
const candidate="baselineCandidates/random",response="baselineResponses/o";
beforeEach(()=>{
 store.clear();store.set("staff/s",{active:true,role:"staff",salonId:"a"});
 store.set("patients/p",{salonIds:["a"],displayName:"secret",birthDate:"1966-04-01"});
 store.set("observations/o",{salonIds:["a"],patientId:"p",status:"draft",createdBy:"s",consent:{futureResearch:"granted"},
 recordedAt:{toDate:()=>new Date("2026-03-31T15:00Z")},images:["secret"],patterns:["secret"]});
});
it("limits private and research collections and handles duplicate delivery",async()=>{
 await run();await run();expect(store.get(candidate).ageBand).toBe(60);
 expect(JSON.stringify(store.get(candidate))).not.toMatch(/secret|patientId|salonIds|birthDate/);
 await expect(run({requestId:"other"})).rejects.toThrow();
 await run({action:"withdraw"});expect(store.has(candidate)).toBe(false);expect(store.has(response)).toBe(true);
});
it("keeps ordinary responses out of research",async()=>{
 await run({research:false});expect(store.has(response)).toBe(true);expect(store.has(candidate)).toBe(false);
});
it("blocks cross-store, unknown fields and unconfirmed research",async()=>{
 await expect(run({answers:{name:[1]}})).rejects.toThrow();
 store.get("staff/s").salonId="b";await expect(run()).rejects.toThrow();
 store.get("staff/s").salonId="a";store.get("observations/o").consent={};await expect(run()).rejects.toThrow();
 expect(store.has(response)).toBe(false);
});
it("purges on consent reversal and ownership change",async()=>{
 await run();store.get("observations/o").consent.futureResearch="declined";
 await (cleanBaselineSurvey as any)({params:{id:"o"}});expect(store.has(candidate)).toBe(false);
 store.get("observations/o").patientId="other";await (cleanBaselineSurvey as any)({params:{id:"o"}});
 expect(store.has(response)).toBe(false);
});
it("checks birthdays and treatment exclusions",()=>{
 expect(ageBand("1966-04-01",new Date("2026-03-31T14:59Z"))).toBe(50);
 expect(checkChoices({treatment:[0,1]})).toBe(false);
 expect(checkChoices({treatment:[1,3]})).toBe(true);
});
it("rejects an impossible numerator and keeps zero distinct from missing",async()=>{
 await expect(run({shape:{count:6,watch:7}})).rejects.toThrow();
 await run({shape:{count:6,watch:0}});
 expect(store.get(candidate).shape).toEqual({count:6,watch:0});
});

it("checks live consent and ownership before direct cleanup",async()=>{
 await run();store.get("patients/p").consent={state:{futureResearch:"granted"}};
 await run({action:"syncVisit"});expect(store.has(candidate)).toBe(true);
 store.get("patients/p").consent.state.futureResearch="declined";
 store.get("staff/s").salonId="b";await expect(run({action:"syncConsent"})).rejects.toThrow();
 store.get("staff/s").salonId="a";await run({action:"syncConsent"});
 expect(store.has(candidate)).toBe(false);expect(store.has(response)).toBe(true);
 store.delete("observations/o");await run({action:"syncVisit"});expect(store.has(response)).toBe(false);
});
