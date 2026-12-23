export type Kymograph = {
  data: Float32Array; // width * frames、グレースケール 0..255
  width: number;
  frames: number;
  fps: number;
  durationSec: number;
  /**
   * 解析用ピクセル1つが、元の動画の何ピクセルにあたるか（線の向きと縮小時の縦横の丸めを考慮）。
   * 傾き（解析ピクセル/フレーム）を元の動画のピクセル基準に戻すために使う。
   * 校正値（μm/px）は元の動画のピクセルあたりの値なので、速度も
   * 元のピクセル基準でないと mm/秒への換算がずれる。
   */
  pxScale: number;
};

// These gates describe coverage of the recording, never a health score.
// A null third is deliberately different from zero velocity.
export type FlowTrace = {
  algorithm: "ncc-2"|"seek-2";
  sourceW:number; sourceH:number; w:number; h:number;
  durationMs:number; frames:number;
  start:{x:number;y:number}; end:{x:number;y:number};
};

export function readTrace(input:unknown):FlowTrace|undefined {
  const t=input as FlowTrace;
  if(t?.algorithm!=="ncc-2"&&t?.algorithm!=="seek-2")return;
  const {algorithm,sourceW,sourceH,w,h,durationMs,frames,start,end}=t;
  if(![sourceW,sourceH,w,h,durationMs,frames].every(n=>Number.isSafeInteger(n)&&n>0)
    || frames<8 || frames>600 || Math.max(sourceW,sourceH)>65536) return;
  const scale=Math.min(1,960/Math.max(sourceW,sourceH));
  if(w!==Math.max(2,Math.round(sourceW*scale))||h!==Math.max(2,Math.round(sourceH*scale)))return;
  const valid=(p:FlowTrace["start"])=>p&&Number.isFinite(p.x)&&p.x>=0&&p.x<w&&Number.isFinite(p.y)&&p.y>=0&&p.y<h;
  if(!valid(start)||!valid(end)||Math.round(Math.hypot(start.x-end.x,start.y-end.y))<31)return;
  return {algorithm,sourceW,sourceH,w,h,durationMs,frames,
    start:{x:start.x,y:start.y},end:{x:end.x,y:end.y}};
}

export function sameLine(a:FlowTrace,b:FlowTrace) {
  return a.algorithm===b.algorithm && a.sourceW===b.sourceW && a.sourceH===b.sourceH &&
    a.durationMs===b.durationMs && a.w===b.w && a.h===b.h &&
    a.start.x===b.start.x && a.start.y===b.start.y && a.end.x===b.end.x && a.end.y===b.end.y;
}

export type FlowCheck = {
  trace?:FlowTrace;
  version: 1;
  parts: (number | null)[];
  issue: "time" | "line" | "motion" | "contrast" | "direction" | "ok";
};
export const flowHints: Record<FlowCheck["issue"],string> = {
  time: "指を固定し、同じ場所を10秒ほど続けて撮影してください。",
  line: "まっすぐな部分を選び、血管に沿って少し長く線を引いてください。",
  motion: "周囲も一緒に動いています。指とカメラを固定して撮り直してください。",
  contrast: "血管内の動きにピントを合わせ、反射の少ない場所でお試しください。",
  direction: "動きの向きが揃いません。折り返しを避け、片側に線を引いてください。",
  ok: "動画の前・中・後の3区間で動きを確認しました。",
};
export function readCheck(value:unknown):FlowCheck|undefined {
  const v=value as FlowCheck;
  if (v?.version!==1 || typeof v.issue!=="string" || !Object.hasOwn(flowHints,v.issue) || !Array.isArray(v.parts) ||
    v.parts.length!==3 || !Array.from(v.parts).every(x=>x===null || (typeof x==="number" && Number.isFinite(x) && x>0))) return;
  if ((v.issue==="ok")!==v.parts.every(x=>x!==null)) return;
  const trace=readTrace(v.trace);
  return {version:1,issue:v.issue,parts:v.parts.slice(),...(trace?{trace}:{})};
}

function median(ns:number[]) {
  const a=ns.slice().sort((a,b)=>a-b);
  return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;
}

// Normalised cross-correlation at two temporal lags. Require a unique
// displaced peak; static texture, flicker and uncorrelated noise are common.
function shift(data:Float32Array,w:number,a:number,b:number,limit:number) {
  const pad=limit, n=w-2*pad;
  const scores:number[]=[];
  let best=-2,idx=0;
  for(let dx=-limit;dx<=limit;dx++){
    let x=0,y=0,xx=0,yy=0,xy=0;
    for(let k=pad;k<w-pad;k++){
      const u=data[a*w+k],v=data[b*w+k+dx];
      x+=u;y+=v;xx+=u*u;yy+=v*v;xy+=u*v;
    }
    const vx=xx-x*x/n, vy=yy-y*y/n;
    const r=Math.min(vx,vy)>n*2.25 ? (xy-x*y/n)/Math.sqrt(vx*vy) : -2;
    if(r>best){best=r;idx=scores.length}
    scores.push(r);
  }
  if(best<0.72 || idx===0 || idx===2*limit || idx===limit || best-scores[limit]<0.008) return null;
  if(scores.some((r,i)=>Math.abs(idx-i)>2 && best-r<0.014)) return null;
  const left=scores[idx-1],right=scores[idx+1],curvature=2*best-left-right;
  if(!(curvature>0.002))return null;
  return idx-limit+0.5*(right-left)/curvature;
}

function track(k:Kymograph,start:number,end:number,times:number[]) {
  const w=k.width, lim=Math.min(25,Math.floor(w/4));
  if(w<32||end-start<20||k.data.length!==w*k.frames) return null;
  const dt=(times[end-1]-times[start])/(end-start-1);
  if(!(dt>0)) return null;
  const velocities:number[]=[];
  let tested=0;
  for(let i=start;i<end-2;i+=Math.max(1,Math.floor((end-start)/32))){
    tested++;
    const t1=times[i+1]-times[i], t2=times[i+2]-times[i];
    if(t1<dt*0.38||t1>dt*1.8||t2<dt*1.4||t2>dt*2.6) continue;
    const x=shift(k.data,w,i,i+1,Math.ceil(lim/2));
    if(x==null)continue;
    const y=shift(k.data,w,i,i+2,lim);
    if(y==null||x*y<=0||Math.abs(y-x*t2/t1)>Math.max(0.65,Math.abs(y)*0.22))continue;
    velocities.push(y/t2);
  }
  if(velocities.length<Math.max(10,tested*.6))return null;
  const mid=median(velocities);
  const supported=velocities.filter(x=>Math.sign(x)===Math.sign(mid)&&Math.abs(x-mid)<=Math.abs(mid)*.32);
  if(supported.length<tested*.6 || supported.length<velocities.length*.75)return null;
  return median(supported);
}

export function estimateSlope(k:Kymograph) {
  if(!Number.isFinite(k.fps)||k.fps<=0)return null;
  const rate=track(k,0,k.frames,Array.from({length:k.frames},(_,i)=>i/k.fps));
  return rate==null ? null : rate/k.fps;
}

// Analyse thirds independently. A parallel control line moving at the same
// speed is a reason to withhold an interval, not to report a zero.
export function assessFlow(k:Kymograph,times:number[],controls:Float32Array[]=[]):FlowCheck {
  const blank=(issue:FlowCheck["issue"]):FlowCheck=>({version:1,issue,parts:[null,null,null]});
  if(k.width<32)return blank("line");
  if(!(k.durationSec>0) || !Number.isFinite(k.durationSec) || !(k.pxScale>0) || !Number.isFinite(k.pxScale) ||
    times.length!==k.frames || k.data.length!==k.frames*k.width ||
    !times.every((t,i)=>Number.isFinite(t)&&t>=0&&t<=k.durationSec&&(!i||t>times[i-1])))return blank("time");
  let start=0, issue:FlowCheck["issue"]="time";
  const parts:(number|null)[]=[];
  for(let j=1;j<=3;j++){
    let end=start;
    while(end<k.frames && (j===3||times[end]<j*k.durationSec/3))end++;
    let rate:number|null=null;
    if(end-start>=20 && times[end-1]-times[start]>=k.durationSec/4){
      const candidate=track(k,start,end,times);
      if(candidate==null){if(issue!=="motion")issue="contrast"}
      else if(controls.some(data=>{
        const side=track({...k,data},start,end,times);
        return side!=null && Math.abs(side-candidate)<Math.abs(candidate)*.2;
      })) issue="motion";
      else rate=candidate*k.pxScale;
    }
    parts.push(rate);start=end;
  }
  if(parts.some(p=>p!=null&&p>0)&&parts.some(p=>p!=null&&p<0))return blank("direction");
  return {version:1,issue:parts.includes(null)?issue:"ok",parts:parts.map(p=>p==null?null:Math.abs(p))};
}

export function checkedSpeed(result:FlowCheck) {
  const valid=result.parts.filter((x):x is number=>x!=null);
  return valid.length>=2 ? valid.reduce((a,b)=>a+b,0)/valid.length : null;
}
export function segmentSpeeds(k:Kymograph,timestamps:number[]) {
  const r=assessFlow(k,timestamps);
  return r.issue==="ok" ? r.parts as number[] : undefined;
}

// Descriptive population coefficient of variation of three interval estimates.
// No cut-offs for normal/abnormal blood flow.
export function variation(parts:unknown) {
  if(!Array.isArray(parts)||parts.length!==3||!parts.every(x=>Number.isFinite(x)&&x>0))return null;
  const mean=parts.reduce((sum,x)=>sum+x,0)/3;
  const cv=Math.sqrt(parts.reduce((sum,x)=>sum+((x-mean)/mean)**2,0)/3)*100;
  return Number.isFinite(cv) ? Number(cv.toFixed(1)) : null;
}

export function flowText(values:number[] | undefined, scale:number|null) {
  if (!Array.isArray(values) || values.length !== 3 ||
      !values.every(v=>Number.isFinite(v) && v>0)) return null;
  const calibrated=scale!=null && Number.isFinite(scale) && scale>0;
  const factor=calibrated ? scale/1000 : 1;
  const fmt=(v:number) => (v*factor).toFixed(calibrated?2:1);
  const unit = calibrated ? " mm/秒" : " ピクセル/秒";
  return "動画を3区間に分けた自動推定値は、前半から順に"+values.map(fmt).join("、")+unit+
    "です。最大値と最小値の差は"+fmt(Math.max(...values)-Math.min(...values))+unit+"です。";
}
