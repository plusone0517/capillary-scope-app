// Use only the in-memory Firestore fixture. No live projects, credentials or images.
const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("firebase-admin/firestore");
const {scopedImages, validReportOwner} = require("../lib/reportScope");
let seq = 0;
const data = new Map();
const doc = key => ({
  key, id:key.split("/")[1],
  async get() { return {id:this.id, ref:this, exists:data.has(key), data:()=>data.get(key)}; }
});
function collection(name, filters=[]) {
  return {
    doc: id => doc(name+"/"+(id||String(++seq))),
    where(field,op,value) { assert.equal(op,"=="); return collection(name, [...filters, [field,value]]); },
    limit() { return this; },
    async get() {
      const keys = [...data.keys()].filter(key => key.startsWith(name+"/") && filters.every(([k,v])=>data.get(key)[k]===v));
      return {docs:await Promise.all(keys.map(key=>doc(key).get()))};
    },
    async add(v) { assert.equal(name,"auditLogs"); data.set(name+"/"+(++seq),v); }
  };
}
const db = {doc, collection, runTransaction: fn => fn({
  get: ref=>ref.get(), set:(ref,v)=>data.set(ref.key,v),
  update:(ref,v)=>data.set(ref.key,{...data.get(ref.key),...v})
})};
require.cache[require.resolve("firebase-admin/firestore")].exports = {...fs, getFirestore:()=>db};
const storage = require("firebase-admin/storage");
const clipPath = "capillary/p/o/videos/video-abc.mp4";
const sample = Buffer.from("sample video bytes");
let version = "975";
const store = {bucket:()=>({
  file:(path,options)=>({
    async getMetadata(){
      assert.equal(path,clipPath);
      return [{generation:version,contentType:"video/mp4",size:String(sample.length)}];
    },
    async download({start,end}){
      assert.equal(path,clipPath);
      assert.equal(options.generation,version);
      return [sample.subarray(start,end+1)];
    }
  })
})};
require.cache[require.resolve("firebase-admin/storage")].exports = {...storage, getStorage:()=>store};
const app = require("../lib/index");
const issue = (uid, reportId="r") => app.issueClaimToken.run({auth:{uid},data:{reportId}});
const open = (token,reportId="r")=>app.openSharedReport.run({data:{token,reportId}});
const denied = {code:"permission-denied"};
test.beforeEach(()=>{
  data.clear();
  for (const [id,role,salonId] of [["a","staff","A"],["b","manager","B"],["root","admin",null]])
    data.set("staff/"+id,{active:true,role,salonId});
  const record={patientId:"p",salonIds:["A"]};
  data.set("patients/p",{salonIds:["A"],displayName:"Test",memos:["private"]});
  data.set("observations/o",{...record,recordedAt:fs.Timestamp.now(),images:[]});
  data.set("reports/r",{...record,observationId:"o"});
  data.set("reports/site",{...record,kind:"siteExam",sites:[],target:"skin"});
});
test("only the store or Medipro issues a report, and a new code replaces the previous one",async()=>{
  await assert.rejects(issue("b"),denied);
  const first=await issue("a");
  const report=await open(first.token);
  assert.equal(report.patient.displayName,"Test");
  assert.equal(report.patient.memos,undefined);
  const next=await issue("root");
  await assert.rejects(open(first.token));
  assert.equal((await open(next.token)).kind,"capillary");
  const site=await issue("a","site");
  assert.equal((await open(site.token,"site")).kind,"siteExam");
});
test("archived shared records are not distributed by new or previously issued codes",async()=>{
  const first=await issue("a");
  for(const key of ["patients/p","observations/o","reports/r"])data.get(key).salonIds=["A","B"];
  for(const uid of ["a","b","root"])await assert.rejects(issue(uid),denied);
  await assert.rejects(open(first.token));
});
test("no cross-shop lookup or consent-based sharing, including old clients",async()=>{
  for(const consent of [false,true])await assert.rejects(app.shareCustomer.run({auth:{uid:"a"},data:{consent}}),denied);
});
test("customer and observation must match at issue and display",async()=>{
  const c=await issue("a");
  data.get("observations/o").patientId="another";
  await assert.rejects(issue("a"),denied);
  await assert.rejects(open(c.token));
  assert.equal(validReportOwner({patientId:"p",salonIds:["A"],kind:"siteExam"},{salonIds:["B"]}),false);
  const good="capillary/p/o/images/1-sample.jpg";
  assert.deepEqual(scopedImages([good,"capillary/q/o/images/a.jpg","capillary/p/n/images/b.jpg"],"p","o"),[good]);
});
test("former or unrelated store history is absent from QR output",async()=>{
  for(const [i,salonIds] of [["other",["B"]],["old",[]],["both",["A","B"]],["own",["A"]]])
    data.set("observations/"+i,{patientId:"p",salonIds,recordedAt:fs.Timestamp.fromMillis(5),images:[]});
  const result=await open((await issue("a")).token);
  assert.deepEqual(result.history.map(x=>x.id),["own","o"]);
});

test("QR playback is opt-in, pinned and stops on expiry, replacement, reassignment and reissue",async()=>{
  const current = data.get("observations/o");
  Object.assign(current,{status:"finalized",videos:[{storagePath:clipPath,contentType:"video/mp4"}]});
  data.set("observations/old",{...current,recordedAt:fs.Timestamp.fromMillis(1),
    videos:[{storagePath:clipPath.replace("/o/","/old/"),contentType:"video/mp4"}]});
  const allow=(path=clipPath)=>app.issueClaimToken.run({auth:{uid:"a"},data:{reportId:"r",includeVideoPath:path}});
  const play=(token,videoOffset=0)=>app.openSharedReport.run({data:{token,reportId:"r",videoOffset}});
  const ordinary=await issue("a");
  assert.equal((await open(ordinary.token)).videoAvailable,false);
  await assert.rejects(play(ordinary.token));
  await assert.rejects(allow(clipPath.replace("/o/","/old/")),denied);
  const selected=await allow();
  const result=await open(selected.token);
  assert.equal(result.videoAvailable,true);
  assert.deepEqual(result.observation.data.videos,[]);
  assert.deepEqual(result.previous.data.videos,[]);
  assert.ok(!JSON.stringify(result).includes("/videos/"));
  assert.equal((await play(selected.token)).data,sample.toString("base64"));
  await assert.rejects(play(selected.token,1));
  current.salonIds=["B"];
  await assert.rejects(play(selected.token));
  current.salonIds=["A"];
  version="976";
  await assert.rejects(play(selected.token));
  const another=await allow();
  await assert.rejects(play(selected.token));
  const c=data.get("claims/"+another.claimId);
  c.expiresAt=fs.Timestamp.fromMillis(1);
  await assert.rejects(play(another.token));
  const final=await allow();
  assert.equal((await play(final.token)).mime,"video/mp4");
  await issue("a");
  await assert.rejects(play(final.token));
});

test("issuer follows the record, including a QR issued by headquarters, without private fields",async()=>{
  data.set("salons/A",{name:"Shop A",credit:800,reportIssuer:{name:"Office A",phone:"123",private:"hidden"}});
  data.set("salons/B",{name:"Shop B"});
  for (const id of ["r","site"]) {
    const token=(await issue("root",id)).token;
    const report=await open(token,id);
    assert.deepEqual(report.issuer,{name:"Office A",phone:"123",address:"",logo:""});
    data.set("salons/A",{name:"Shop A"});
    assert.equal((await open(token,id)).issuer.name,"Shop A");
    data.set("salons/A",{name:"Shop A",reportIssuer:{name:"Office A",phone:"123"}});
  }
  const {reportIssuer}=require("../lib/reportIssuer");
  assert.equal(await reportIssuer(["A","B"]),null);
  assert.equal(await reportIssuer(["missing"]),null);
  assert.deepEqual(await reportIssuer([]),{name:"メディプロ医薬",company:true});
});
test("only an active manager can edit public fields at their own active shop",async()=>{
  const save=(uid,salonId,extra={})=>app.saveReportIssuer.run({auth:{uid},data:{salonId,name:" display ",...extra}});
  data.set("salons/B",{name:"registered",credit:700});
  await assert.rejects(save("a","A"),denied);
  await assert.rejects(save("root","B"),denied);
  await assert.rejects(save("b","A"),denied);
  await assert.rejects(save("b","B",{logo:"https://example.invalid/p.jpg"}),{code:"invalid-argument"});
  await save("b","B",{credit:100,company:true});
  assert.deepEqual(data.get("salons/B").reportIssuer,{name:"display",phone:"",address:"",logo:""});
  assert.equal(data.get("salons/B").credit,700);
  data.get("salons/B").active=false;
  await assert.rejects(save("b","B"),denied);
  data.get("salons/B").active=true;
  data.get("staff/b").active=false;
  await assert.rejects(save("b","B"),denied);
});
