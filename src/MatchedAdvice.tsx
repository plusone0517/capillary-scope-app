import type { ObservationRecord as Visit } from "./api";
import { densityGrade } from "./capillaryGrades";
import { type FieldCounts, fromStoredFields, summarizeFields } from "./densityFields";
import { shapeGuideByCode } from "./reportGuide";

type Evidence = {
  keys:string[]; counts:FieldCounts; density:number|null; patterns:string[];
  flow?:string|null; color?:string|null; flagged:boolean;
};
type Option={title:string; reason:string; check:string; text:string};

// 本人に確認した範囲だけを既存のアドバイス欄に保存する。問診の回答や数値は追加保存しない。
// 画面と印刷で同じ条件を再評価し、所見が外れた助言や旧AIの自由文を自動掲載しない。
// 参考：NHS Raynaud's、DermNet Paronychia、厚労省 e-ヘルスネット「高血圧」。
export function adviceOptions(e:Evidence):Option[] {
  if(e.flagged || e.patterns.some(c=>shapeGuideByCode[c]?.level==="consult"))return [];
  const keys=[...new Set(e.keys)];
  if(!keys.length)return [];
  const options:Option[]=[];
  const summary=summarizeFields(keys,e.counts);
  const calibrated=keys.filter(k=>e.counts[k]?.status==="counted").every(k=>{
    const f=e.counts[k];
    if(f?.status!=="counted")return false;
    const m=f.measurement;
    return !!m.calibrationSource && m.calibrationSource!=="saved" && m.count>0 && m.points.length===m.count &&
      [m.umPerPx,m.lengthMm,m.imageWidthPx,m.imageHeightPx,m.densityPerMm].every(n=>Number.isFinite(n)&&n>0) &&
      Math.abs(m.count/m.lengthMm-m.densityPerMm)<0.055 && (densityGrade(m.densityPerMm).score??6)<=2;
  });
  // 既存の本数区分で、複数の計測がともに少ない場合だけ。血圧の推定には使わない。
  if(calibrated && summary.countedCount>=2 && summary.meanDensity===e.density) {
    options.push({title:"食事",reason:summary.countedCount+"か所で本数が少なめの区分でした（平均"+e.density+"本/mm）。血圧の高低は本数から判断できません。",
      check:"血圧について医療者から減塩を勧められている",
      text:"血圧について受けている減塩の指導に沿って、麺類の汁を残すと、麺や具を減らさずに塩分を控えられます。"});
  }
  const pale=e.color==="pale" && (e.flow==="slow"||e.flow==="stagnant");
  const light=e.patterns.includes("anemia");
  if(pale || light) {
    const reason=pale ? "色は「淡い」、流れは「"+(e.flow==="slow"?"やや遅い":"停滞")+"」と記録されました。" :
      "今回の写真には細く淡い線（No.20）が見られました。見え方だけでは原因は分かりません。";
    options.push(
      {title:"冷え",reason,check:"寒いと指先が冷えて白くなることがある",
        text:"寒いと指先が白くなるときは、急な冷えを避けるため、外出前に手袋を着けましょう。"},
      {title:"ストレス",reason,check:"緊張すると指先が冷えたり白くなったりする",
        text:"緊張で指先が冷えるときは、肩の力を抜き、ゆっくりと息を吐いて呼吸を整えましょう。"},
      {title:"飲み物",reason,check:"カフェインを多くとった日に指の冷えや色の変化が気になる",
        text:"コーヒーを多く飲む日に指先の冷えが気になる場合は、一杯をカフェインのない飲み物に替えてみましょう。"}
    );
  }
  if(e.patterns.includes("inflammation"))options.push({title:"手の保護",reason:"爪の周りに赤みを伴う形（No.19）が記録されました。",
    check:"水仕事のあとに爪の周りの皮膚が荒れる",text:"水仕事で爪の周りが荒れるときは、防水手袋で刺激を減らし、終わったら指先の水分をやさしく拭き取りましょう。"});
  return options;
}

export function resultAdvice(obs:Visit,consult:boolean) {
  if(consult)return {heading:"受診に向けて",rows:[
    ["ご相談の際に","今回のレポートを持参し、指の色の変化や痛みなど、気づいた症状があれば、いつからかを医師に伝えてください。"]
  ]};
  const options=adviceOptions({keys:obs.images.map(i=>i.id),counts:fromStoredFields(obs.densityFields??[]),
    density:obs.densityPerMm,patterns:obs.patterns,flow:obs.flow,color:obs.color,
    flagged:obs.flagGiant||obs.flagHemorrhage||obs.flagLoss||obs.flagRamified||obs.referralGiven});
  const match=options.find(o=>o.text===obs.adviceMemo?.trim());
  if(match)return {heading:"今回の結果に合わせた生活のヒント",rows:[
    ["観察結果",match.reason],[match.title,match.text],
    ...(match.title==="食事"?[]:[["ご相談の目安",match.title==="手の保護" ?
      "赤みが広がるときや、痛み・腫れがあるときは医療機関にご相談ください。" :
      "指の色の変化や痛みが強い場合や、片手だけに起こる場合は医療機関にご相談ください。"]])
  ]};
  return null;
}

export function AdvicePicker({evidence,value,onChange}:{evidence:Evidence;value:string;onChange:(text:string)=>void}) {
  const options=adviceOptions(evidence);
  const current=options.find(o=>o.text===value.trim());
  const legacy=!!value.trim()&&!current;
  return <fieldset className="advice-picker" data-testid="advice-picker">
    <legend>生活のヒント（任意）</legend>
    {legacy && <details><summary>現在の結果と対応しないメモ（自動掲載なし）</summary>
      <p className="whitespace-pre-wrap">{value}</p>
      <p>別の提案を選んで保存すると、このメモが置き換わります。</p>
    </details>}
    {!options.length ? <p>{evidence.flagged||evidence.patterns.some(c=>shapeGuideByCode[c]?.level==="consult") ?
      "医療機関への相談を優先します。" : "今回の記録に対応する生活のヒントはありません。"}</p> :
      <><p>今回の記録に該当する項目だけです。ご本人に確認できたものを１つ選ぶと、下の提案文がレポートとQRに載ります。未選択なら載りません。</p>
        {options.map(o=><label key={o.title}><input type="checkbox" checked={current===o}
          onChange={ev=>onChange(ev.target.checked?o.text:"")}/>
          <span><b>{o.check}</b><small>{o.reason}</small><span>{o.text}</span></span></label>)}</>}
  </fieldset>;
}
