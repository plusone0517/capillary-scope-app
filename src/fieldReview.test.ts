import { expect, it } from "vitest";
import type { ObservationRecord } from "./api";
import { cleanLinks, comparison, fieldSentence, geometry, milestones } from "./fieldReview";
import { buildMeasurement, type DensityMeasurement } from "./densityCount";
import { summarizeLoopWidths } from "./loopWidth";
import { assessFlow, checkedSpeed, variation, estimateSlope, flowText, segmentSpeeds } from "./flowSegments";

function field(count:number) {
  return buildMeasurement({umPerPx:1,imageWidthPx:1100,imageHeightPx:700,calibrationSource:"auto_scale",
    line:{start:{x:50,y:100},end:{x:1050,y:100}},
    points:Array.from({length:count},(_,i)=>({x:100+100*i,y:140}))})!;
}
function visit(id:string, counts:number[]) {
  return { id, patientId:"1", finger:"left_ring",roomTempC:25,restMinutes:10,restrictionsOk:true,
    observedAt:id==="b"?"2026-02-01":"2026-01-01", calibrationUmPerPx:1, flowSpeedMethod:"auto",
    images:counts.map((_,i)=>({id:id+i,url:"blob:"+i,isPrimary:i===0})),
    densityPerMm:counts.reduce((sum,n)=>sum+n,0)/counts.length,
    densityFields:counts.map((n,i)=>({imageKey:id+i,status:"counted",measurement:field(n)})),
  } as ObservationRecord;
}
const pairs=[{previousId:"a",before:"a1",after:"b0"},{previousId:"a",before:"a0",after:"b1"}];
it("明示した組だけを比較し、写真の順が逆でも位置を取り違えない",()=>{
  const a=visit("a",[6,5]), b=visit("b",[5,8]);
  expect(comparison(a,b).densityDelta).toBe(false);
  b.fieldLinks=pairs;
  expect(comparison(a,b).pairs.map(x=>x.diff)).toEqual([0,2]);
  expect(fieldSentence(a,b)).toContain("今回の画像1は前回と同じ本数、今回の画像2は前回と比べて+2本/mm");
  expect(fieldSentence(a,b)).not.toContain("次回も画像");
  expect(comparison(a,b).densityDelta).toBe(true);
  expect(comparison(a,{...b,patientId:"2"}).pairs).toEqual([]);
  expect(comparison(a,{...b,fieldLinks:pairs.slice(0,1)}).densityDelta).toBe(false);
  expect(comparison(a,{...b,fieldLinks:[{...pairs[0],previousId:"other"}]}).pairs).toEqual([]);
  expect(comparison(a,{...b,images:b.images.slice(1)}).pairs[0]?.diff).toBeNull();
});
it("参照先を保存時の画像に置き換え、重複と不正な値を除外",()=>{
  expect(cleanLinks([null,...pairs,pairs[0],{...pairs[1],after:"b2"}],["b0","b1","b2"],["x","y","z"]))
    .toEqual([{...pairs[0],after:"x"},{...pairs[1],after:"y"}]);
});
it("撮影条件や目盛りが揃わない時は差を断定しない",()=>{
  const a=visit("a",[5,6]), b=visit("b",[7,5]);
  b.fieldLinks=pairs;
  expect(comparison(a,{...b,roomTempC:23}).pairs.every(p=>p.diff===null)).toBe(true);
  expect(comparison(a,{...b,roomTempC:null}).densityDelta).toBe(false);
  expect(comparison(a,{...b,roomTempC:null}).speedDelta).toBe(false);
  expect(comparison(a,{...b,flowSpeedMethod:"manual"}).speedDelta).toBe(false);
  expect(comparison(a,{...b,calibrationUmPerPx:2}).speedDelta).toBe(false);
  a.densityFields[0].measurement!.calibrationSource="saved";
  expect(comparison(a,b).pairs[1].diff).toBeNull();
  b.densityFields[0].measurement!.lengthMm=0.7;
  expect(comparison(a,b).pairs[0].diff).toBeNull();
});
it("先端を傾いた線に投影し、点番号を保ち、未測定の外幅はゼロにしない",()=>{
  const m:DensityMeasurement={...field(3),imageWidthPx:600,imageHeightPx:800,
    line:{start:{x:0,y:0},end:{x:1,y:1}},
    points:[{x:0.3,y:0.3},{x:0.1,y:0.1},{x:0.7,y:0.7}],
    loopWidth:summarizeLoopWidths([35,null,45])};
  const g=geometry(m);
  expect(g.spacing).toEqual({min:200,max:400,mean:300,n:2});
  expect(g.width).toEqual({min:35,max:45,mean:40,n:2});
  expect([g.widest?.from,g.widest?.to]).toEqual([1,3]);
  expect(geometry(field(1)).spacing).toBeNull();
  expect(geometry(field(5)).widest).toBeNull();
});
it("初回未計測はそのまま残し、後日の観察を混ぜない",()=>{
  const rows=[{id:"x",value:null,observedAt:"2025-01-01"},{id:"z",value:10,observedAt:"2026-03-01"}];
  expect(milestones(rows,visit("a",[5]),visit("b",[6])).map(x=>x.value)).toEqual([null,5,6]);
  expect(milestones(rows.slice(1),visit("a",[5]),visit("b",[6]))).toEqual([]);
});
it("動画の3区間は秒数で区切り、無地・短い映像・校正なしを区別する",()=>{
  const k={data:new Float32Array(120*90),width:120,frames:90,fps:30,durationSec:3,pxScale:2};
  const times=Array.from({length:90},(_,i)=>i/30);
  expect(estimateSlope(k)).toBeNull();
  expect(segmentSpeeds(k,times)).toBeUndefined();
  for(let t=0;t<90;t++)for(let x=0;x<120;x++) {
    const d=x-(t%30)*(1+Math.floor(t/30));
    k.data[t*120+x]=125+40*Math.sin(d*0.4)+32*Math.sin(d*0.71);
  }
  const result=segmentSpeeds(k,times);
  expect(result).toHaveLength(3);
  expect(result![2]).toBeGreaterThan(result![0]);
  expect(flowText(result,null)).toContain("ピクセル/秒");
  expect(flowText(result,1)).toContain("mm/秒");
  expect(segmentSpeeds({...k,frames:20},times.slice(0,20))).toBeUndefined();
});

function signal(speeds: (number|null)[],width=120) {
  let seed=1337;
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)-.5;
  const times=Array.from({length:90},(_,i)=>i/30);
  const data=Float32Array.from({length:width*90},(_,j)=>{
    const t=Math.floor(j/width),rate=speeds[Math.floor(t/30)];
    if(rate==null)return 130+rand()*20;
    const x=j%width-rate*t;
    return 130+24*Math.sin(x/5)+19*Math.sin(x/13)+14*Math.sin(x/3.2)+rand();
  });
  return {k:{width,data,frames:90,pxScale:1,fps:30,durationSec:3},times};
}

it("白色雑音、静止像、全体の移動から速度を作らない",()=>{
  for(const v of [null,0]){
    const {k,times}=signal([v,v,v],180);
    expect(estimateSlope(k)).toBeNull();
    expect(checkedSpeed(assessFlow(k,times))).toBeNull();
  }
  const {k,times}=signal([2,2,2]);
  expect(assessFlow(k,times,[k.data]).issue).toBe("motion");
  expect(checkedSpeed(assessFlow(k,times,[k.data]))).toBeNull();
});
it("短い線でも移動量を復元し、区間の向きが違う場合は平均しない",()=>{
  const {k,times}=signal([5,5,5],70);
  expect(checkedSpeed(assessFlow(k,times))).toBeCloseTo(150,0);
  expect(assessFlow(signal([1,-2,1]).k,times).issue).toBe("direction");
  expect(assessFlow(k,times.map(()=>0)).issue).toBe("time");
  expect(assessFlow(signal([1,1,1],20).k,times).issue).toBe("line");
});
it("区間の欠測を0で埋めない。3区間がそろったときだけ変動係数を出す",()=>{
  const {k,times}=signal([1,null,3]);
  const partial=assessFlow(k,times);
  expect(partial.parts[1]).toBeNull();
  expect(variation(partial.parts)).toBeNull();
  expect(checkedSpeed(partial)).toBeCloseTo(60,0);
  expect(checkedSpeed(assessFlow(signal([null,null,2]).k,times))).toBeNull();
  expect(variation([1,2,3])).toBe(40.8);
  expect(variation([0,0,0])).toBeNull();
  expect(variation([Infinity,2,3])).toBeNull();
  expect(variation([2,2,2])).toBe(0);
});

import {readCheck, readTrace, sameLine, type FlowTrace} from "./flowSegments";
import {audit,verifyField} from "./measurementAudit";
const trace:FlowTrace={algorithm:"ncc-2",sourceW:1920,sourceH:1080,w:960,h:540,durationMs:3000,
  frames:90,start:{x:10.25,y:19.8},end:{x:354.6,y:285}};
it("同じ動画データで解析を繰り返しても3区間とばらつきが変わらない",()=>{
  const {k,times}=signal([1,2,3],160);
  const first=assessFlow(k,times);
  expect(first.issue).toBe("ok");
  first.parts.forEach((v,i)=>expect(v).toBeCloseTo(30*(i+1),0));
  const saved=JSON.parse(JSON.stringify({...first,trace}));
  for(let i=0;i<10;i++){
    const again=assessFlow({...k,data:k.data.slice()},times.slice());
    expect(again.parts).toEqual(saved.parts);
    expect(variation(again.parts)).toBe(variation(saved.parts));
  }
  expect(readCheck(saved)?.trace).toEqual(trace);
  expect(sameLine(trace,{...trace,frames:89})).toBe(true);
  expect(sameLine(trace,{...trace,start:trace.end,end:trace.start})).toBe(false);
});
it("線の情報に不備がある場合は線だけを除外し、従来の結果も保持する",()=>{
  const valid={version:1,parts:[10,20,30],issue:"ok"};
  for(const update of [{w:800},{sourceH:0},{frames:601},{durationMs:NaN},{algorithm:"later"},
     {end:trace.start},{start:{x:960,y:5}},{end:{x:85,y:-1}}]){
    expect(readTrace({...trace,...update})).toBeUndefined();
    expect(readCheck({...valid,trace:{...trace,...update}})).toEqual(valid);
  }
  expect(readCheck({...valid,parts:Array(3)})).toBeUndefined();
  expect(readCheck({...valid,trace:{...trace,url:"secret",end:{...trace.end,other:1}}})).toEqual({...valid,trace});
});
it("写真の位置と長さ、動画の換算値を検算し、記録なしを一致としない",()=>{
  const record=visit("a",[5,6]);
  expect(audit(record)).toMatchObject({photo:true,verified:2,expected:2,video:null});
  const f=field(5);
  expect(verifyField({...f,umPerPx:1.02})).toBe(false);
  expect(verifyField({...f,points:[...f.points.slice(1),{x:1.1,y:0}]})).toBe(false);
  record.flowCheck={version:1,issue:"ok",parts:[150,160,170],trace};
  record.flowSpeedPxPerSec=160;
  record.flowSpeedMmPerSec=.16;
  expect(audit(record).video).toBe(true);
  expect(audit({...record,calibrationUmPerPx:2}).video).toBe(false);
  expect(audit({...record,densityPerMm:9}).photo).toBe(false);
});
it("映像サイズや解析方式が違う回を同じ条件の速度として扱わない",()=>{
  const a=visit("a",[5,6]),b=visit("b",[6,5]);
  b.fieldLinks=pairs;
  a.flowCheck={version:1,issue:"ok",parts:[90,120,150],trace};
  b.flowCheck={version:1,issue:"ok",parts:[90,120,150]};
  expect(comparison(a,b).speedDelta).toBe(false);
  b.flowCheck.trace={...trace,sourceW:960,sourceH:540};
  expect(comparison(a,b).speedDelta).toBe(false);
  b.flowCheck.trace={...trace};
  expect(comparison(a,b).speedDelta).toBe(true);
});
