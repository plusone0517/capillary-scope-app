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
