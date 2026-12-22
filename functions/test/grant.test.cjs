// In-memory callable tests. No external requests, real accounts, keys or payments.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("firebase-admin/firestore");
const {randomUUID} = require("node:crypto");
let seq = 0;
const docs = new Map();
const doc = path => ({path,id:path.split("/")[1],get:async()=>({exists:docs.has(path),data:()=>docs.get(path)})});
const db = {doc,collection: name=>({doc:()=>doc(name+"/"+(++seq)),where:(field,op,value)=>({
  get:async()=>{const rows=[...docs].filter(([k,d])=>k.startsWith(name+"/")&&d[field]===value).map(([,d])=>({data:()=>d}));
    return {docs:rows,empty:!rows.length};}
})}),runTransaction:async fn=>{
  const next = new Map(docs);
  const set=(ref,data)=>next.set(ref.path,{...next.get(ref.path),...data});
  const out=await fn({get:r=>r.get(),set,update:set,create:(r,data)=>{assert(!next.has(r.path));set(r,data)}});
  for (const [k,v] of next) docs.set(k,v);
  return out;
}};
require.cache[require.resolve("firebase-admin/firestore")].exports = {...fs,getFirestore:()=>db};
process.env.OPENAI_API_KEY="dummy-test-value";
process.env.STRIPE_SECRET_KEY="none";
const api=require("../lib/credits");
const run=(name,uid,data)=>api[name].run({auth:uid?{uid}:undefined,data});
const grant=(args={},uid="root")=>run("grantSalonCredit",uid,{
  salonId:"A",salonName:"店A",expectedBalance:70,amountYen:1234,note:"特典",requestId:randomUUID(),...args
});
const trial=on=>run("setSalonCreditTrial","root",{salonId:"A",on});
const balance=()=>docs.get("creditAccounts/A").balance;
test.beforeEach(()=>{
 docs.clear();
 for (const [uid,role] of [["root","admin"],["off","admin"],["a","staff"],["m","manager"]])
   docs.set("staff/"+uid,{active:uid!=="off",role,salonId:uid==="root"?null:"A",displayName:uid});
 docs.set("salons/A",{active:true,name:"店A"});
 docs.set("creditAccounts/A",{balance:70});
 docs.set("creditAccounts/B",{balance:30});
});
test("admin adds once, records statement and audit, grant works without checkout", async()=>{
 const requestId=randomUUID();
 assert.deepEqual(await grant({requestId}),{balance:1304,duplicate:false});
 assert.deepEqual(await grant({requestId}),{balance:1304,duplicate:true});
 await assert.rejects(grant({requestId,amountYen:50}));
 assert.equal(balance(),1304);
 assert.equal(docs.get("creditAccounts/B").balance,30);
 const ledger=docs.get("creditLedger/grant_"+requestId);
 assert.deepEqual([ledger.type,ledger.byUid,ledger.note,ledger.balanceAfter],["grant","root","特典",1304]);
 assert.equal([...docs.keys()].filter(k=>k.startsWith("auditLogs/")).length,1);
 assert.equal((await run("getCreditConfig","a")).live,true);
 const ticket=await run("startProExam","a",{kind:"capillary",tier:"standard",step:"analysis"});
 assert.equal(balance(),1284);
 await run("refundProExam","a",{proExamId:ticket.proExamId});
 assert.equal(balance(),1304);
});
test("no self-grant, invalid values, stale balance, stopped or missing stores",async()=>{
 for(const uid of ["off","a","m",null])await assert.rejects(grant({},uid),{code:uid?"permission-denied":"unauthenticated"});
 for(const amountYen of [0,-10,0.1,100001,"1000",null,NaN])await assert.rejects(grant({amountYen}));
 for(const args of [{salonId:"missing"},{salonName:"店B"},{expectedBalance:75},{requestId:"bad"},{note:"x".repeat(101)}])
   await assert.rejects(grant(args));
 docs.get("salons/A").active=false;
 await assert.rejects(grant());
 assert.equal(balance(),70);
 assert.equal([...docs.keys()].filter(k=>k.includes("Ledger")).length,0);
});
test("trial topups and refunds do not alter paid or granted credits", async()=>{
 await grant();
 await trial(true);
 await assert.rejects(grant({expectedBalance:1304}));
 const account=()=>docs.get("creditAccounts/A");
 assert.equal(account().trialBalance,1000);
 await run("createCreditCheckout","a",{amountYen:1000});
 assert.equal(account().trialBalance,2000);
 const ticket=await run("startProExam","a",{kind:"skin",trial:true});
 assert.equal(account().trialBalance,1900);
 await trial(false);
 assert.equal(account().trialBalance,0);
 await run("refundProExam","a",{proExamId:ticket.proExamId});
 assert.equal(balance(),1304);
 await trial(false);
 assert.equal(balance(),1304);
});
test("do not reset ambiguous legacy balances",async()=>{
 docs.get("salons/A").creditTrial=true;
 docs.set("creditLedger/mixed",{type:"charge",salonId:"A"});
 await assert.rejects(trial(false));
 assert.equal(balance(),70);
 assert.equal(docs.get("salons/A").creditTrial,true);
});
