import type { ObservationRecord as Visit } from "./api";
import { readCheck } from "./flowSegments";
import { comparison } from "./fieldReview";
import { itemMeaning, type ScoringRule, scoreSix, sixItems } from "./observationSix";
import { countFunction, countOutlook } from "./densityReading";
import { ReadingExamples } from "./ReadingExamples";

type Score=NonNullable<ReturnType<typeof scoreSix>>;
function Radar({now,before}:{now:Score;before:Score|null}) {
  const vertices=(percentages:number[])=>percentages.map((v,i)=>{
    const a=i*Math.PI/3;
    return (108+Math.sin(a)*v*.65)+","+(84-Math.cos(a)*v*.65);
  }).join(" ");
  return <div className="six-score">
    <div><b>総合評価　{now.grade}</b><div><strong>{now.total}</strong> / 100点</div>
      {before && <span>前回 {before.total}点　今回 {now.total}点</span>}
      <div>実線は今回{before?"、破線は前回":""}</div>
    </div>
    <svg viewBox="0 0 216 168" role="img" aria-label="6項目の得点率。外側が満点です。">
      {[20,40,60,80,100].map(v=><polygon key={v} points={vertices(now.marks.map(()=>v))} fill="none" stroke="#a9bec7"/>)}
      {before&&<polygon points={vertices(before.marks.map(n=>n.percent))} fill="none" stroke="#6a5266" strokeWidth={2} strokeDasharray="4 3"/>}
      <polygon points={vertices(now.marks.map(n=>n.percent))} stroke="#00665e" strokeWidth={2.5} fill="#007568" fillOpacity=".12"/>
      {["本数","形","幅","間隔","速さ","安定性"].map((t,i)=><text key={t} x={[108,189,189,108,26,26][i]} y={[13,50,125,165,125,50][i]} textAnchor="middle" fill="#163251" fontSize="12">{t}</text>)}
    </svg>
  </div>;
}

export function DensityOutlook({density,overview=false}:{density:NonNullable<ReturnType<typeof countOutlook>>;overview?:boolean}){
  return <div className="six-outlook" data-testid="density-outlook">
      <strong>血管の本数とこれからの見通し</strong>
      {overview && <div><b>{density.letter}の理由</b><span>{density.reason}{density.neighbor}{itemMeaning.count}</span></div>}
      <div><b>多いと</b><span>{countFunction.maintained}</span></div>
      <div><b>減ると</b><span>{countFunction.reduced}</span></div>
      <div><b>これから</b><span><span className="six-change">{density.change}</span>{density.outlook}</span></div>
    </div>;
}

// 受付番号、画像、担当者用の理由や機器の情報を表示データに混ぜない。
export function ObservationResults({obs,prev,compact=false,explain=false,rule}:{
  obs:Visit;prev:Visit|null;compact?:boolean;explain?:boolean;rule?:ScoringRule;
}){
  const rows=sixItems(obs);
  const visible=rows.filter(r=>r.result);
  const score=scoreSix(rows,rule);
  const previous=prev && obs.patientId && prev.patientId===obs.patientId && prev.id!==obs.id && prev.observedAt<obs.observedAt ? prev : null;
  const density=countOutlook(obs,previous);
  const matched=previous ? comparison(previous,obs) : null;
  const prior=previous && (matched?.densityDelta || matched?.speedDelta) ? sixItems(previous) : [];
  const compare=score && matched?.speedDelta ? scoreSix(prior,rule) : null;
  if (!visible.length) return explain ? <p>爪の根元の写真では、細い血管が折り返して並ぶ様子を見ます。動画では、その中を血液が流れる様子を追います。次回は同じ指の同じ場所を見比べましょう。</p> : null;
  const photos=visible.some(r=>r.id!=="speed" && r.id!=="stability");
  const video=visible.some(r=>r.id==="speed" || r.id==="stability");
  const title=photos ? video ? "写真と動画で見えたこと" : "写真で見えたこと" : "動画で見えたこと";
  const speed=rows.some(r=>r.id==="speed" && r.result);
  const stability=rows.some(r=>r.id==="stability" && r.result);
  const check=readCheck(obs.flowCheck);
  const sections=obs.flowSpeedMethod==="auto" && speed && obs.calibrationUmPerPx ?
    (obs.flowCheck==null ? obs.segmentsPx : check?.parts)?.flatMap((v,i)=>{
      if(v==null || v<=0 || !Number.isFinite(v))return [];
      const mm=v*obs.calibrationUmPerPx!/1000;
      return [{title:["前半","中盤","後半"][i],text:mm<0.01?"0.01 mm/秒未満":mm.toFixed(2)+" mm/秒"}];
    }) : undefined;
  const note=!video ? "今回は、写真で確認した項目を載せています。" :
    speed && !stability && obs.flowSpeedMethod==="auto" && obs.flowCheck?.parts?.filter(v=>v!=null).length===2 ?
      "血流の速さは、動きを追えた2区間の平均です。" :
    !speed && stability ? "動画の前半・中盤・後半で、流れの変化を比べました。" :
    "撮影した範囲で確認できた項目を載せています。";
  return <section className={"six-results r-keep"+(compact?" six-compact":"")} aria-label={title} data-testid="six-results">
    <strong className="six-title">{title}</strong>
    {score && <Radar now={score} before={compare}/>}
    <dl>{visible.map(({id,label,result})=>{
      const mark=score?.marks.find(m=>m.id===id);
      const grade=mark?.letter??result!.grade;
      const comparable=(id==="count" && matched?.densityDelta) ||
        ((id==="speed" || id==="stability") && matched?.speedDelta);
      const before=comparable ? prior.find(row=>row.id===id)?.result : null;
      return <div key={id} data-item={id}><dt>{label}</dt>
        <dd>{result!.text}{grade&&<b aria-label={"評価 "+grade}>{grade}</b>}
          {mark&&<span>{mark.points} / {mark.max}点</span>}</dd>
        {!compact && before && <dd className="six-prev">前回　{before.text}</dd>}
        <dd className="six-note">
          {id==="count" && density ? <>
            <span>{explain && !compact ? result!.note : density.reason}</span>
            <span>{compact ? "本数が多いほど高評価です。" : itemMeaning.count}</span>
          </> : id==="shape" ? <>
            <span>{result!.note}</span>
            {!compact && <span>{grade==="F" || obs.referralGiven ? "写真と一緒に医師に相談しましょう。" : "次回も同じ場所で形の変化を見ます。"}</span>}
          </> : <>
            <span>{itemMeaning[id]}</span>
            {!compact && <><span>{result!.note}</span><ReadingExamples id={id}/></>}
          </>}
        </dd>
      </div>;
    })}</dl>
    {density && explain && !compact && <DensityOutlook density={density}/>}
    {visible.length<rows.length && <div className="six-scope">{note}</div>}
    {explain && sections && sections.length>=2 && sections.length<=3 && sections.every(s=>s.title) && <>
      <strong className="six-title six-flow">動画の中で、速さはどう変わった？</strong>
      <dl className="six-segments">{sections.map(s=><div key={s.title}><dt>{s.title}</dt><dd>{s.text}</dd></div>)}</dl>
    </>}
    {explain && !density && <p className="six-guide">同じ指の同じ場所を記録すると、前回と今回の違いを見比べやすくなります。</p>}
  </section>;
}
