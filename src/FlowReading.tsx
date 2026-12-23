import type {ObservationRecord as Visit} from "./api";
import {readCheck,checkedSpeed} from "./flowSegments";
import {byId} from "./literature";
const sources=byId([25,21,23]);

export function FlowReading({obs}:{obs:Visit}){
  const check=readCheck(obs.flowCheck),scale=obs.calibrationUmPerPx;
  if(obs.flowSpeedMethod!=="auto" || check?.issue!=="ok" || !scale || !(scale>0) || !Number.isFinite(scale))return null;
  const mean=checkedSpeed(check);
  if(!mean||obs.flowSpeedMmPerSec!==mean*scale/1000)return null;
  return <aside className="ns-reading">
    <b>緊張すると、指先の流れは変わる？</b>
    <p>緊張すると、自律神経の一つ「交感神経」が指先の血管を縮めることがあります。手の冷えを感じたら、その時の気温や気分も書き留めてみましょう。</p>
    <small>参考文献　{sources.map((p,i)=><a key={p.id} href={p.url} target="_blank" rel="noreferrer noopener">{i>0?"　／　":""}{p.year}年 {p.kind}</a>)}</small>
  </aside>;
}
