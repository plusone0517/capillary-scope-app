const { test } = require("node:test");
const assert = require("node:assert/strict");
const { currentClip, canPlay, byteRange, VIDEO_BLOCK } = require("../lib/reportVideo.js");
const owner = { salonIds:["s1"] };
const report = {...owner, observationId:"record1",patientId:"p",claimId:"current"};
const path = "capillary/p/record1/videos/video-177-abc.mp4";
const obs = {...owner,status:"finalized",patientId:"p",videos:[{storagePath:path,contentType:"video/mp4"}]};
const grant = {path,bytes:3210,mime:"video/mp4",generation:"789",salons:["s1"]};

test("QR video requires explicit permission, current QR, matching file and salon",()=>{
  assert.equal(canPlay(grant,"current",report,owner,obs),true);
  for(const bad of [undefined,null,{}, {...grant,generation:""},{...grant,salons:[]},
    {...grant,path:path+"x"},{...grant,bytes:-1},{...grant,mime:"video/webm"}])
    assert.equal(canPlay(bad,"current",report,owner,obs),false);
  assert.equal(canPlay(grant,"old",report,owner,obs),false);
  assert.equal(canPlay(grant,"current",report,{salonIds:["s2"]},obs),false);
  for(const other of [{...obs,patientId:"other"},{...obs,salonIds:["s2"]},{...obs,status:"draft"},
     {...obs,videos:[]},{...obs,videos:[...obs.videos,...obs.videos]}]){
    assert.equal(canPlay(grant,"current",report,owner,other),false);
  }
});
test("No previous visit, other customer, nested filename, still or substituted object",()=>{
  for(const storagePath of [path.replace("/p/","/q/"),path.replace("record1","record0"),
    path.replace("videos","images"),path.replace("video-","video-other/"),path.replace(".mp4",".webm"),
    path.replace(".mp4",".jpg"),"https://example.invalid/file.mp4"]){
    const data={...obs,videos:[{storagePath,contentType:"video/mp4"}]};
    assert.equal(currentClip(report,owner,data),null);
  }
  assert.equal(currentClip({...report,kind:"siteExam"},owner,obs),null);
  assert.equal(canPlay(grant,"current",report,owner,{...obs,videos:[{storagePath:path.replace("abc","xyz"),contentType:"video/mp4"}]}),false);
});
test("Fixed video blocks without arbitrary seek offsets or overrun",()=>{
  const size=VIDEO_BLOCK+5;
  assert.deepEqual(byteRange(0,size),{start:0,end:VIDEO_BLOCK-1});
  assert.deepEqual(byteRange(VIDEO_BLOCK,size),{start:VIDEO_BLOCK,end:size-1});
  for(const n of [1,-1,VIDEO_BLOCK*2,undefined,null,"0",1.1,NaN]) assert.equal(byteRange(n,size),null);
});
