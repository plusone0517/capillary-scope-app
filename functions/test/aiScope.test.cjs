// node --test test/aiScope.test.cjs (functions/). No Firebase, network or production keys.
const test = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const vm = require("node:vm");

const company = { scope: "company" };
const A = { scope: "salon", salonId: "A" };
const B = { scope: "salon", salonId: "B" };
const fakeKey = suffix => "fake-for-local-test-only-" + suffix;
const request = (uid, data) => ({auth: {uid}, data});
function fixture() {
  const docs = new Map();
  for (const [uid, role, salonId] of [["root","admin",null],["linked","admin","A"],["a","manager","A"],["b","manager","B"],["member","staff","A"],["none","manager",null]]) {
    docs.set("staff/" + uid, {displayName: uid, active:true, role, salonId});
  }
  for (const id of ["A","B"]) docs.set("salons/" + id, {active:true});
  const secrets = {AI_KEY_ENCRYPTION_KEY: crypto.randomBytes(32).toString("base64")};
  let seq = 0;
  const db = {
    doc(key) { return {key, get: async () => ({exists:docs.has(key),data:()=>docs.get(key)})}; },
    collection(name) {
      assert.equal(name,"auditLogs","must not enumerate other salons");
      return {doc:()=>db.doc(name+"/"+(++seq))};
    },
    batch() {
      const tasks = [];
      return {
        set(ref, patch) { tasks.push(()=>{
          const prev = docs.get(ref.key) || {};
          docs.set(ref.key,{...prev,...patch,...(patch.keys ? {keys:{...prev.keys,...patch.keys}} : {})});
        }); },
        update(ref, patch) { tasks.push(()=>{
          const doc = docs.get(ref.key);
          for (const k of Object.keys(patch)) if (k.startsWith("keys.")) delete doc.keys[k.slice(5)];
        }); },
        commit: async () => tasks.forEach(f=>f()),
      };
    },
    runTransaction: async fn => fn({get:ref=>ref.get(),update:()=>{}}),
  };
  class HttpsError extends Error {constructor(code,msg) {super(msg);this.code=code;}}
  const modules = {
    "node:crypto":crypto,
    "firebase-admin/firestore":{getFirestore:()=>db,FieldValue:{serverTimestamp:()=>1,delete:()=>null,increment:n=>n}},
    "firebase-functions/params":{defineSecret:name=>({value:()=>secrets[name] || ""})},
    "firebase-functions/v2/https":{HttpsError,onCall:(_,handler)=>handler,onRequest:(_,handler)=>handler},
    stripe:class {},
  };
  const calls = [];
  const fakeFetch = async (url,opts)=>{
    calls.push(opts.headers.Authorization);
    return {ok:!String(opts.headers.Authorization).includes("invalid"),status:401,json:async()=>({data:[{id:"gpt-test"}]})};
  };
  for (const name of ["aiProviders","credits","salonAi"]) {
    const source = fs.readFileSync(path.join(__dirname,"../src",name+".ts"),"utf8");
    const js = ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
    const out = modules["./"+name] = {};
    const fn = vm.compileFunction(js,["require","exports","fetch","process"]);
    fn(id=>{assert.ok(modules[id],id);return modules[id];},out,fakeFetch,{env:{}});
  }
  const ai = modules["./salonAi"], cr = modules["./credits"];
  const route = (uid,proExamId) => ai.resolveAiRoute({uid,kind:"capillary",step:"analysis",tier:"standard",proExamId});
  const save = (uid,target,key) => ai.saveSalonAi(request(uid,{...target,provider:"openai",apiKey:key}));
  return {docs,secrets,ai,cr,calls,route,save};
}
test("Company without a salon and two managers have independent keys, staff use only their own salon", async()=>{
  const {save,route,cr,docs,ai,calls} = fixture();
  for (const [uid,target,suffix] of [["a",A,"1111"],["b",B,"2222"],["root",company,"3333"]]) {
    const result=await save(uid,target,fakeKey(suffix));
    assert.equal(result.settings.keys.openai.last4,suffix);
    assert.equal(JSON.stringify(result).includes(fakeKey(suffix)),false);
    assert.equal((await cr.getCreditConfig(request(uid))).ownAi.provider,"openai");
  }
  assert.equal(JSON.stringify([...docs]).includes("fake-for-local-test-only"),false);
  for(const [uid,suffix] of [["a","1111"],["b","2222"],["member","1111"],["root","3333"],["linked","3333"]])
    assert.equal((await route(uid)).route.apiKey,fakeKey(suffix));
  await ai.listSalonAiModels(request("linked",{...company,provider:"openai"}));
  assert.equal(calls.at(-1),"Bearer "+fakeKey("3333"));
  await ai.removeSalonAiKey(request("root",{...company,provider:"openai"}));
  assert.equal(await route("linked"),null);
  assert.equal((await route("member")).route.apiKey,fakeKey("1111"));
});
test("Denied roles cannot view, replace, test or delete keys, including older admin screens", async()=>{
  const {ai,calls,docs} = fixture();
  docs.set("staff/off",{active:false,role:"admin"});
  for(const [uid,scope] of [["member",A],["a",B],["a",company],["root",A],["linked",{salonId:"A"}],["root",{}],["b",A],["off",company],["none",A],["root",{...company,salonId:"A"}]]) {
    for(const action of ["getSalonAi","saveSalonAi","listSalonAiModels","removeSalonAiKey"])
      await assert.rejects(ai[action](request(uid,{...scope,provider:"openai",apiKey:fakeKey("1234")})),{code:"permission-denied"});
  }
  assert.equal(calls.length,0);
  assert.equal(docs.has("companyAi/medipro"),false);
});
test("No admin fallback to any salon, even when assigned to it. Existing company secret still works",async()=>{
  const {save,route,cr,secrets}=fixture();
  await save("a",A,fakeKey("1111"));
  for(const uid of ["root","linked"]){
    assert.equal(await route(uid),null);
    assert.equal((await cr.getCreditConfig(request(uid))).ownAi,null);
    await assert.rejects(cr.startProExam(request(uid,{kind:"capillary"})));
  }
  secrets.OPENAI_API_KEY=fakeKey("default");
  assert.equal((await route("linked")).route.apiKey,secrets.OPENAI_API_KEY);
  await save("root",company,fakeKey("override"));
  assert.equal((await route("linked")).route.apiKey,fakeKey("override"));
});
test("Paid calls must carry a matching salon ticket and never use the custom company key", async()=>{
  const {save,route,docs,secrets}=fixture();
  await save("root",company,fakeKey("3333"));
  secrets.OPENAI_API_KEY=fakeKey("credits");
  await assert.rejects(route("b"));
  const ticket={uid:"b",salonId:"A",kind:"capillary",step:"analysis",expiresAt:Date.now()+30000,tier:"standard",calls:0,maxCalls:2};
  docs.set("proExams/pass",ticket);
  await assert.rejects(route("b","pass"),{code:"permission-denied"});
  ticket.salonId="B";
  assert.equal((await route("b","pass")).route.apiKey,secrets.OPENAI_API_KEY);
});
test("Failed validation preserves the previous key. Stopped salons cannot read or use keys",async()=>{
  const {ai,docs,route,save}=fixture();
  await save("a",A,fakeKey("1111"));
  await assert.rejects(save("a",A,fakeKey("invalid")));
  assert.equal((await route("a")).route.apiKey,fakeKey("1111"));
  docs.get("salons/A").active=false;
  await assert.rejects(ai.getSalonAi(request("a",A)),{code:"permission-denied"});
  await assert.rejects(route("member"),{code:"permission-denied"});
});
