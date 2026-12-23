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
// 5ページ版では要点だけを載せる。画面・7ページ版・全文では、実際の測定内容も添える。
// 幅は折り返し全体の外幅。血管径の基準値は使わない（PMC9815820, Fig.2）。
// 指先の冷却と血流速度は PMID 1950141 を参照。今回の原因は推定しない。
export const itemMeaning:Record<ItemId,string>={
  count:"本数が多いほど、同じ幅に毛細血管が密に並んで見えます。",
  shape:"同じ形が何本あっても1種類です。評価では形の特徴を見ます。",
  width:"血管の太さが同じでも、Ｕ字の左右が離れると幅は広くなります。",
  spacing:"隣の血管の先端までの距離です。広いほど、まばらに並んで見えます。",
  speed:"血液が1秒間に進む距離です。大きいほど速く流れています。",
  stability:"ばらつきが小さいほど速さは一定です。大きいほど変化が目立ちます。",
};

type Value = { value: number; text: string; grade?: string; note: string };
export type Item = { id: ItemId; label: string; max: number; result: Value | null };
const positive = (x: unknown): x is number => typeof x==="number" && Number.isFinite(x) && x>0;
const digits = (n: number, places: number) => Number(n.toFixed(places));
export const loopMm = (um: number) => um<1 ? "0.001 mm未満" : digits(um/1000, 3)+" mm";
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
      note:"爪に近い列で、行きと帰りを合わせて1本と数えます。"};
  }
  const codes=[...new Set(obs.patterns.filter(p=>Object.hasOwn(patternNumberByCode,p)))];
  if (codes.length) {
    const flags=[obs.flagGiant,obs.flagHemorrhage,obs.flagLoss,obs.flagRamified].filter(Boolean).length;
    const rating=grade(shapeGrade(codes,flags).score);
    const note=rating==="A" ? "今回は、まっすぐ伸びて先が丸く折り返す形が見えました。" :
      rating==="B" && !obs.referralGiven ? "ゆるい曲がりや交差は、健康な方にも見られます。" :
      rating==="F" || obs.referralGiven ? "詳しく確認したい点は、写真と一緒に医師に伝えましょう。" :
      "次回も同じ場所で、同じ形が見えるか比べましょう。";
    values.shape={value:codes.length,text:codes.length+"種類",grade:rating,note};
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
  if (widthN && positive(widthSum)) values.width={value:widthSum/widthN,text:"平均 "+loopMm(widthSum/widthN),
    note:"折り返しのすぐ下を、外側から外側まで測りました。"+widthN+"本の平均です。"};
  if (gapN && positive(gapSum)) values.spacing={value:gapSum/gapN,text:"平均 "+loopMm(gapSum/gapN),
    note:gapN===1 ? "今回は隣り合う2本の間を測りました。" : "今回は"+gapN+"か所の平均です。広い所と狭い所があるかも写真で見比べましょう。"};

  const speed=obs.flowSpeedMmPerSec;
  const check=readCheck(obs.flowCheck);
  if (positive(speed) && hasMeasuredSpeed(obs)) {
    values.speed={value:speed,text:speed<.01 ? "0.01 mm/秒未満" : speed.toFixed(2)+" mm/秒",
      note:"指先が冷えると、一時的に流れが遅くなることがあります。"};
  }
  // 途中までの測定があるとき、古い3区間の結果へフォールバックしない。
  const parts=obs.flowCheck==null ? obs.segmentsPx : check?.issue==="ok" ? check.parts : undefined;
  const cv=obs.flowSpeedMethod==="auto" && (positive(speed)||positive(obs.flowSpeedPxPerSec))
    ? variation(parts) : null;
  if (cv!=null) values.stability={value:cv,text:"ばらつき "+cv+"％",
    note:cv===0 ? "動画の前半・中盤・後半では、ほぼ同じ速さでした。" : "動画の前半・中盤・後半で、速さの変化を見ています。"};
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
