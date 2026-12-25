import type { ObservationRecord as Visit } from "./api";
import { densityBand, DENSITY_BANDS } from "./capillaryGrades";
import { shapeGuideByCode } from "./reportGuide";
import { comparison } from "./fieldReview";
import { scoreLetter } from "./examItems";

// 写真での区分。一般の人の予後を推定する境界ではない（PMC9595142）。
// 多い・少ないとどうなるかは、実際に血液が流れる血管の生理についてのみ述べる。
// NCBI Bookshelf NBK53375 ch.5, PMC9788271。写真から皮膚の酸素量を推定しない。
export const countDirection="1mmあたりの本数が多いほど評価はAに近づき、8本以上はすべてAです。";
export const countFunction={
  maintained:"血液の通う毛細血管が多いと、皮膚の細胞の近くまで酸素を運べます。",
  reduced:"血液が流れる毛細血管が減ると、酸素が届きにくい所ができることがあります。",
};

// 上位の区分との差は点数の理由。健康目標や「不足分」として表示しない。
export function countReason(n:number|null|undefined){
  const current=densityBand(n);
  if(!current)return null;
  const {band,letter,value}=current;
  const next=DENSITY_BANDS.find(b=>b.score===band.score+1);
  const reason=band.text+"が"+letter+"の範囲です。";
  const start=next ? Math.ceil(next.min*10)/10 : 0;
  const gap=Math.round((start-value)*10)/10;
  const neighbor=next ? scoreLetter(next.score)+"は"+start+"本からで、今回は"+gap+"本少なめです。" :
    "本数では最も高い評価です。";
  return {value,letter,reason,neighbor,band:band.text};
}

export function countOutlook(obs:Visit,prev:Visit|null) {
  const current=countReason(obs.densityPerMm);
  if(!current)return null;
  const n=current.value;
  const before=prev && !!obs.patientId && prev.patientId===obs.patientId && prev.id!==obs.id &&
    prev.observedAt<obs.observedAt && comparison(prev,obs).densityDelta ? densityBand(prev.densityPerMm)?.value : undefined;
  const direction=before==null?"single":before===n?"same":before>n?"down":"up";
  const difference=before==null ? 0 : Math.round(Math.abs(n-before)*10)/10;
  const change=before==null ? "" : before===n ? "前回と今回の本数は同じです。" :
    "1mmあたりの本数は前回の"+before+"本から"+difference+"本"+(before>n?"減りました。":"増えました。");
  // 受診に関わる所見を「本数が同じだから安心」で打ち消さない。
  const consult=obs.patterns.some(code=>shapeGuideByCode[code]?.level==="consult") || obs.referralGiven || obs.flagGiant || obs.flagLoss || obs.flagRamified || obs.flagHemorrhage;
  const outlook=consult ? "今回の本数と写真を医師に見せて相談しましょう。" :
    n===0 ? "この写真では0本でした。ほかの場所での血流も確認しましょう。" :
    direction==="down" ? "この先も減り続けるときは、指先の冷えや色の変化にも注意しましょう。" :
    direction==="up" ? "この先も"+n+"本前後なら、前回より多い状態を保てています。" :
    direction==="same" ? "次回も"+n+"本前後なら、見える本数は安定しています。" :
    "同じ場所で"+n+"本前後が続けば、本数は安定しています。減り続けるときは、血流の変化も確認しましょう。";
  return {...current,direction,change,outlook,consult};
}
