import type { ObservationRecord as Visit } from "./api";
import { checkedTips, type DensityMeasurement } from "./densityCount";
import { measurements } from "./fieldReview";

export function tipCounts(m:DensityMeasurement){
  const review=checkedTips(m);
  if(!review)return null;
  const total=review.marks.filter(t=>t.choice!=="skip").length;
  if(!total)return null;
  const numbers=review.marks.flatMap((t,i)=>t.choice==="follow"?[i+1]:[]);
  const n=numbers.length;
  const percent=100*n/total;
  const rate=(100*n%total?"約":"")+Math.round(percent)+"％";
  return {numbers,total,n,percent,rate,text:total+"本中"+n+"本（"+rate+"）",skipped:m.count-total};
}

// 1つの視野に限定する。別の画像や動画に同じ血管が写っていても加算しない。
export function primaryTips(obs:Visit){
  const primary=obs.images.find(p=>p.isPrimary)??obs.images[0];
  if(!primary || obs.images.filter(p=>p.isPrimary).length>1)return null;
  const m=measurements(obs).get(primary.id);
  const result=m && tipCounts(m);
  return result?{...result,id:primary.id}:null;
}
