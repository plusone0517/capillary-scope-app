import type { ObservationRecord as Visit } from "./api";
import { densityGrade, shapeGrade } from "./capillaryGrades";
import { scoreLetter } from "./examItems";
import { geometry, measurements } from "./fieldReview";
import { flowHints, readCheck, variation } from "./flowSegments";
import { patternNumberByCode } from "./patterns";

export const items = [
  ["count", "血管の本数", 20], ["shape", "血管の形", 20],
  ["width", "折り返しの幅", 15], ["spacing", "血管の間隔", 15],
  ["speed", "血流の速さ", 15], ["stability", "流れの安定性", 15],
] as const;
export type ItemId = typeof items[number][0];
type Value = { value: number; text: string; grade?: string; note: string };
export type Item = { id: ItemId; label: string; max: number; result: Value | null };
const positive = (x: unknown): x is number => typeof x==="number" && Number.isFinite(x) && x>0;
const digits = (n: number, places: number) => Number(n.toFixed(places));
const mm = (um: number) => um<1 ? "0.001 mm未満" : digits(um/1000, 3)+" mm";
const grade = (score: number|null) => score==null ? undefined : scoreLetter(score);

export function hasMeasuredSpeed(obs:Pick<Visit,"flowSpeedMmPerSec"|"calibrationUmPerPx"|"flowCheck"|"flowSpeedMethod">) {
  if (!positive(obs.flowSpeedMmPerSec) || !positive(obs.calibrationUmPerPx)) return false;
  if (obs.flowCheck==null || obs.flowSpeedMethod==="manual") return true;
  const confirmed=readCheck(obs.flowCheck);
  return !!confirmed && confirmed.parts.filter(positive).length>=2;
}

export function sixItems(obs: Visit): Item[] {
  const values: Partial<Record<ItemId, Value>> = {};
  const n=obs.densityPerMm;
  if (n!=null && Number.isFinite(n) && n>=0) {
    values.count={value:n,text:"1mmに"+n+"本",grade:grade(densityGrade(n).score),
      note:"爪に近い列の、幅1mmあたりの本数です。"};
  }
  const codes=[...new Set(obs.patterns.filter(p=>Object.hasOwn(patternNumberByCode,p)))];
  if (codes.length) {
    const flags=[obs.flagGiant,obs.flagHemorrhage,obs.flagLoss,obs.flagRamified].filter(Boolean).length;
    values.shape={value:codes.length,text:codes.length+"種類",grade:grade(shapeGrade(codes,flags).score),
      note:"写真の形と巻末の図を同じ番号で示します。"};
  }

  // 画像をまたぐ隙間や、折り返しを見つけられなかった箇所は数に入れない。
  // 先端を修正したあとに残った古い集計値は使わない。
  let widthSum=0, widthN=0, gapSum=0, gapN=0;
  for (const m of measurements(obs).values()) {
    if (!m.calibrationSource || m.calibrationSource==="saved") continue;
    const {spacing,positions}=geometry(m);
    const widths=m.loopWidth?.widthsUm;
    if (widths && widths.length===m.count) for (const w of widths) {
      if (positive(w)) {widthSum+=w; widthN++;}
    }
    if (spacing && positions.length>1) {
      gapSum+=(positions[positions.length-1]!.t-positions[0]!.t)*m.lengthMm*1000;
      gapN+=positions.length-1;
    }
  }
  if (widthN && positive(widthSum)) values.width={value:widthSum/widthN,text:"平均 "+mm(widthSum/widthN),
    note:"折り返しの外側から外側まで、"+widthN+"本の平均です。"};
  if (gapN && positive(gapSum)) values.spacing={value:gapSum/gapN,text:"平均 "+mm(gapSum/gapN),
    note:"隣り合う先端の間を"+gapN+"か所で測りました。"};

  const speed=obs.flowSpeedMmPerSec;
  const check=readCheck(obs.flowCheck);
  if (positive(speed) && hasMeasuredSpeed(obs)) {
    values.speed={value:speed,text:speed<.01 ? "0.01 mm/秒未満" : speed.toFixed(2)+" mm/秒",
      note:"血液が1秒間に進む距離の目安です。"};
  }
  // 途中までの測定があるとき、古い3区間の結果へフォールバックしない。
  const parts=obs.flowCheck==null ? obs.segmentsPx : check?.issue==="ok" ? check.parts : undefined;
  const cv=obs.flowSpeedMethod==="auto" && (positive(speed)||positive(obs.flowSpeedPxPerSec))
    ? variation(parts) : null;
  if (cv!=null) values.stability={value:cv,text:"ばらつき "+cv+"％",
    note:"前半・中盤・後半の速さが近いほど、この値は小さくなります。"};
  return items.map(([id,label,max])=>({id,label,max,result:values[id]??null}));
}

export function staffSteps(obs: Visit, rows=sixItems(obs)) {
  const missing=new Set(rows.filter(row=>!row.result).map(row=>row.id));
  const hints:string[]=[];
  if (missing.has("shape")) hints.push("「編集する」で写真と模式図を見比べ、写っている形を選びます。");
  if (missing.has("count")) hints.push("目盛りを合わせ、爪に近い列の折り返しを数えます。");
  else if (missing.has("width") || missing.has("spacing")) {
    hints.push("目盛りを確認し、隣り合う先端と両側の輪郭がはっきりした写真で本数を確認します。");
  }
  if (missing.has("speed") || missing.has("stability")) {
    const issue=readCheck(obs.flowCheck)?.issue;
    if (!obs.video) hints.push("指を固定して1倍で10秒間録画し、「編集する」で動画を追加します。");
    else if (issue && issue!=="ok") hints.push(flowHints[issue]);
    else if (missing.has("speed") && positive(obs.flowSpeedPxPerSec) && !positive(obs.calibrationUmPerPx))
      hints.push("動画の目盛りを合わせて、速さを保存します。");
    else if (missing.has("stability") && !missing.has("speed"))
      hints.push("安定性も見る場合は、動画を自動計測して前半・中盤・後半を確認します。");
    else hints.push("「血流速度を測る」で保存した動画を開き、まっすぐな血管に沿って2点を選びます。");
  }
  return hints;
}

// 配点と採点基準は別。項目の値から点への換算は、機器で検証した同一版の
// 基準が6項目ともそろっている場合だけ使う。未入力・範囲外は加点も減点もしない。
export type ScoringRule = {
  version:string;
  points:(item:ItemId, value:Value)=>number|null;
};
export function totalLetter(points:number) {
  return points>=90?"A":points>=80?"B":points>=70?"C":points>=60?"D":points>=50?"E":"F";
}
export function scoreSix(rows:Item[], rule?:ScoringRule) {
  if(!rule?.version.trim() || rows.length!==items.length)return null;
  const marks=[];
  for(const [id,label,max] of items){
    const result=rows.find(row=>row.id===id)?.result;
    if(!result || !Number.isFinite(result.value))return null;
    const points=rule.points(id,result);
    if(points==null || !Number.isFinite(points) || points<0 || points>max)return null;
    const percent=points/max*100;
    const letter=totalLetter(percent);
    if(result.grade && result.grade!==letter)return null;
    marks.push({id,label,max,points,percent,letter});
  }
  const total=Math.round(marks.reduce((sum,r)=>sum+r.points,0));
  return {version:rule.version,marks,total,grade:totalLetter(total)};
}
