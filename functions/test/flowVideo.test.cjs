const {test} = require("node:test");
const assert = require("node:assert/strict");
const {measurementClip,measurementPart}=require("../lib/flowVideo");
const staff = {active:true,role:"staff",salonId:"a"};
const patient = {salonIds:["a"]};
const clip = {storagePath:"capillary/p/o/videos/video-clip.webm",contentType:"video/webm"};
const obs = {...patient,patientId:"p",videos:[clip],status:"draft"};
test("計測用の動画は確定前でも同じ店舗の担当者に限り取得できる",()=>{
  for(const role of ["staff","manager","admin"]) assert.equal(measurementClip("o",{...staff,role},patient,obs).path,clip.storagePath);
  for(const user of [undefined,{...staff,active:false},{...staff,role:"other"},{...staff,salonId:"b"}])
    assert.equal(measurementClip("o",user,patient,obs),null);
  assert.equal(measurementClip("o",staff,{salonIds:["a","b"]},obs),null);
  assert.equal(measurementClip("o",staff,patient,{...obs,salonIds:["b"]}),null);
});
test("別の顧客、別の検査、差し替え後のファイルと異なる版を混ぜない",()=>{
  assert.equal(measurementClip("other",staff,patient,obs),null);
  assert.equal(measurementClip("o",staff,patient,{...obs,patientId:"other"}),null);
  assert.equal(measurementClip("o",staff,patient,{...obs,videos:[]}),null);
  const block = 2*1024*1024;
  assert.deepEqual(measurementPart(0,undefined,block+3,"72"),{start:0,end:block-1});
  assert.deepEqual(measurementPart(block,"72",block+3,"72"),{start:block,end:block+2});
  for(const v of [undefined,"71",72])assert.equal(measurementPart(block,v,block+3,"72"),null);
  assert.equal(measurementPart(1,"72",block+3,"72"),null);
});
