import type { ObservationRecord as Visit } from "./api";
import { fingerLabel } from "./compare";
import { comparison, geometry } from "./fieldReview";
import { CountedImage } from "./CountedImage";
import { ObservationResults } from "./ObservationResults";
import { type Item, sixItems, loopMm } from "./observationSix";
import { IssuerMark, IssuerText } from "./ReportIssuer";
import type { ReportGuide } from "./reportGuide";
import { patientSummary } from "./patientSummary";
import { recordedShapes, shapeNotes } from "./shapeReading";
import { patternNumberByCode } from "./patterns";
import { photosFor, evidencePhoto } from "./ScopeViewer";
import { PatternDiagram } from "./PatternDiagram";

type Photo = ReturnType<typeof photosFor>[number];
type Props = {obs:Visit; prev:Visit|null; guide:ReportGuide; qr?:string|null; firstVisit?:boolean; screen?:boolean; historyPending?:boolean};
const date=(v:Visit)=>new Date(v.observedAt).toLocaleDateString("ja-JP",{timeZone:"Asia/Tokyo"});
const codes=(v:Visit)=>recordedShapes(v).map(s=>patternNumberByCode[s.code]).sort((a,b)=>a-b);
const points=(grade:string)=>({A:6,B:5,C:4,D:3,E:2,F:1}[grade]??0);
const refPhoto=(v:Visit)=>{
  const images=photosFor(v);
  return images.find(p=>p.measurement && p.url) ?? images.find(p=>p.url && v.images.some(i=>i.id===p.id&&i.isPrimary)) ??
    images.find(p=>p.url);
};

function resultText(row:Item,visit:Visit){
  if (!row.result) return "―";
  const nums=row.id==="shape"?codes(visit):[];
  const value=nums.length && nums.length<=4 ? "No."+nums.join("・") : row.result.text;
  return value+(row.result.grade?"　"+row.result.grade:"");
}

// The delta comes from the same rounded values that are printed. A missing
// measurement, a limit of resolution or an unmatched site is never a zero.
function difference(row:Item,prior:Item,prev:Visit,obs:Visit,match:ReturnType<typeof comparison>){
  const a=prior.result,b=row.result;
  if(!a || !b)return a?"今回は記録なし":b?"今回が基準です":"次回に確認";
  if(!match.densityDelta)return "条件をそろえて比較";
  const id=row.id;
  if(id==="shape"){
    const left=codes(prev),right=codes(obs);
    const plus=right.filter(x=>!left.includes(x)),minus=left.filter(x=>!right.includes(x));
    if(!plus.length&&!minus.length)return "同じ形を記録";
    if(plus.length+minus.length>3)return "形の組み合わせが変化";
    return [plus.length?"今回のみ No."+plus.join("・"):"",minus.length?"前回のみ No."+minus.join("・"):""].filter(Boolean).join("／");
  }
  if ((id==="speed" || id==="stability") && !match.speedDelta) return "動画の条件を確認";
  if ((id==="width" || id==="spacing") && !match.pairs.every(p=>[p.first,p.last].every(m=>
    m && (id==="width"?geometry(m).width:geometry(m).spacing))))return "同じ範囲で再確認";
  if(a.text===b.text)return "同じ値";
  if(a.text.includes("未満")||b.text.includes("未満"))return "数値を参照";
  const digits=id==="width"||id==="spacing"?0:id==="speed"?2:1;
  const scale=10**digits;
  const shown=(v:number)=>Math.round(Number((digits===0?v/1000:v).toFixed(digits===0?3:digits))*(digits===0?1000:scale));
  const d=shown(b.value)-shown(a.value);
  if(!d)return "同じ値";
  const n=Math.abs(d)/scale;
  if(id==="count")return n+"本"+(d>0?"増加":"減少")+"（1mmあたり）";
  if(id==="speed")return n+" mm/秒 "+(d>0?"速い":"遅い");
  if(id==="stability")return "ばらつきが"+n+"ポイント"+(d>0?"増加":"減少");
  return (n/1000)+" mm"+(d>0?"広い":"狭い");
}

export function threePageComparison(obs:Visit,provided:Visit|null){
  const prev=provided && obs.patientId && provided.patientId===obs.patientId && provided.id!==obs.id &&
    Date.parse(provided.observedAt)<Date.parse(obs.observedAt) ? provided : null;
  const match=prev?comparison(prev,obs):null;
  const before=prev?sixItems(prev):[];
  const rows=sixItems(obs).map((item,i)=>({
    ...item, current:resultText(item,obs),
    previous:prev?resultText(before[i],prev):null,
    change:prev&&match?difference(item,before[i],prev,obs,match):null
  }));
  return {prev,match,rows};
}

function Picture({photo,title}:{photo?:Photo;title:string}){
  return <div className="tp-photo">
    <b>{title}{photo?.zoom && <small>　{photo.zoom}</small>}</b>
    {photo?.url ? <CountedImage src={photo.url} alt={title} measurement={photo.measurement??null}/> :
      <div className="tp-placeholder">写真の記録なし</div>}
  </div>;
}

function siteNote(photo:Photo|undefined){
  const m=photo?.measurement;
  if(!m?.calibrationSource || m.calibrationSource==="saved")return null;
  const geo=geometry(m),widths=m.loopWidth?.widthsUm;
  const max=geo.width?.max;
  const ids=widths?.flatMap((w,i)=>w && Math.round(w)===max?[i+1]:[])??[];
  const gap=geo.widest;
  return [widths?.length===m.count && ids.length===1 && max ? "折り返しの幅が最も広いのは"+ids[0]+"番です。" : "",
    gap?"間隔が最も広いのは"+gap.from+"番と"+gap.to+"番の間です（約"+loopMm(gap.um)+"）。":""].join("");
}

export function ThreePageReport({obs,prev:provided,guide,qr,firstVisit,screen=false,historyPending}:Props){
  const {prev,match,rows}=threePageComparison(obs,provided);
  const result=patientSummary(obs,prev,guide);
  const shapes=recordedShapes(obs);
  const available=rows.filter(r=>r.result);
  const graded=rows.filter(r=>r.result?.grade);
  const score=graded.reduce((sum,r)=>sum+points(r.result!.grade!),0);
  const primary=refPhoto(obs);
  const pair=match?.pairs.find(p=>p.diff!=null)??match?.pairs[0];
  const left=prev?(pair?photosFor(prev)[pair.i]:refPhoto(prev)):primary;
  const right=pair?photosFor(obs)[pair.j]:primary;
  const first=firstVisit && !provided?"初回":"今回";
  const mast=(n:number,title:string)=><>
    <div className="digest-head"><IssuerMark issuer={obs.issuer} size={29}/><b>毛細血管観察レポート</b>
      <IssuerText issuer={obs.issuer} compact/><span>{n} / 3</span></div>
    <div className="digest-id"><b>{obs.subjectName} 様</b><span>{date(obs)}　{fingerLabel(obs.finger)}</span></div>
    {obs.subjectName.includes("（ダミー）") && <b>表示確認用の架空の記録です。</b>}
    <h1 tabIndex={screen?-1:undefined}>{title}</h1>
  </>;
  return <>
    <section className="digest-page tp-sheet tp-top">
      {mast(1,"今回の結果")}
      <div className={"tp-lead"+(result.consult?" tp-alert":"")} role={result.consult?"alert":undefined}>
        {graded.length===2 && <div><small>本数と形の合計</small><strong>{score}</strong> / 12 点</div>}
        <div><b>{result.headline}</b><p>{result.consult?result.facts.join(""):graded.length===2&&graded[0].result?.grade===graded[1].result?.grade?"本数と形はどちらも"+graded[0].result!.grade+"判定です。":graded.map(r=>r.label+"は"+r.result!.grade+"判定です。").join("")}</p></div>
      </div>
      {!!available.length && <div className="tp-values">{available.map(r=><div key={r.id}><b>{r.label}</b><span>{r.current}</span></div>)}</div>}
      {graded.length>0&&<p className="tp-muted">本数と形の評価はアプリ独自の区分です。Ａが６点、Ｆが１点です。</p>}
      {primary && <Picture photo={primary} title={primary.measurement?"番号は本数を数えた位置です":"今回の観察写真"}/>}
      {primary && <p>{siteNote(primary)}</p>}
      {!!shapes.length&&<div className="tp-shapes">{shapes.slice(0,3).map(({code})=>
        <div key={code}><PatternDiagram code={code} title={shapeNotes[code][0]}/>
          <b>No.{patternNumberByCode[code]}　{shapeNotes[code][0]}</b></div>)}</div>}
      {shapes.length>3&&<p>ほか{shapes.length-3}種類。すべての形は全文版で確認できます。</p>}
      <div className="tp-action">{qr && <img src={qr} alt={screen?"受け取りQRコード":"詳細版のQRコード"}/>}
        <div><b>{result.consult?"医師に伝えること":"次回までにできること"}</b>
          <p>{result.action}</p>
          {!result.consult&&result.count&&["C","D","E","F"].includes(result.count.letter)&&<p>ご家庭で血圧を測り、記録しましょう。</p>}
        </div>
      </div>
    </section>
    <section className="digest-page tp-sheet tp-detail rp-measurements">
      {mast(2,"今回の結果と、そう見える理由")}
      <ObservationResults obs={obs} prev={prev} explain/>
      {!available.length&&<div className="tp-guide">
        <h2>次の観察で比べる６項目</h2>
        {["同じ１mmの範囲で見える本数を比べます。","Ｕ字の開き方や曲がり方を、28種類の図と照らし合わせます。","１本の血管がＵ字に折り返す所の外側どうしの幅です。","隣の血管との距離です。本数と合わせて変化を見ます。","血液が１秒間に進む距離です。","動画の前半・中盤・後半で、速さがどのくらい変わるかを見ます。"].map((s,i)=><p key={s}><b>{rows[i].label}</b>　{s}</p>)}
      </div>}
      {available.length<5 && shapes.length>0 && <div className="tp-examples">
        {shapes.slice(0,2).map(({code})=>{
          const p=evidencePhoto(obs,code);
          return <div key={code}><b>No.{patternNumberByCode[code]}　{shapeNotes[code][0]}</b>
            {p?.url&&<div><img src={p.url} alt={p.title}/><small>{p.title}　{p.zoom}</small></div>}
            <p>{shapeNotes[code][1]}</p></div>;
        })}
      </div>}
      {rows.some(r=>(r.id==="width"||r.id==="spacing")&&r.result)&&<p className="tp-ref">
        健康な方の調査での中央値は、折り返しの幅が0.039 mm、間隔が0.143 mmです。
        測り方が異なるため参考値です。　出典　Ingegnoli ほか（PMID 23880032）
      </p>}
    </section>
    <section className="digest-page tp-sheet tp-before">
      {mast(3,"６項目のビフォーアフター")}
      {screen && historyPending && !prev ? <p role="status">前回の記録を確認しています…</p> : <>
      <p>{prev ? match?.densityDelta?"同じ指の同じ場所で、前回と今回の値を比べました。":
        "撮影位置や条件がそろったと確認できないため、各回の記録を並べています。":
        first==="初回"?"今回は初回です。次回も同じ指の同じ場所で比べます。":"今回の記録を、次回の比較にお使いください。"}</p>
      <div className="tp-pair">
        <Picture photo={left} title={prev?"前回　"+date(prev)+"　"+fingerLabel(prev.finger):first+"　"+date(obs)}/>
        {prev?<Picture photo={right} title={"今回　"+date(obs)+"　"+fingerLabel(obs.finger)}/>:
        <div className="tp-photo"><b>次回　　　　年　　　月　　　日</b><div className="tp-placeholder">次回の写真を貼る欄</div></div>}
      </div>
      <table className={prev?"tp-repeat":"tp-first"} aria-label="6項目の変化"><thead><tr><th>項目</th><th>{prev?"前回":first}の結果</th><th>{prev?"今回":"次回"}の結果</th><th>変化</th></tr></thead>
        <tbody>{rows.map((r,i)=><tr key={r.id}><th>{r.label}</th>
          <td data-col={prev?"前回":first}>{r.previous??r.current}</td>
          <td data-col={prev?"今回":"次回"}>{prev?r.current:<span className="tp-write">{["本/mm","型番号","mm","mm","mm/秒","％"][i]}</span>}</td>
          <td data-col="変化">{prev?r.change:!r.result?"最初に測れた値が基準":i===1?"同じ形 ・ 違う形":
           ["増えた・同じ・減った","","広い・同じ・狭い","広い・同じ・狭い","速い・同じ・遅い","波が大きい・同じ・小さい"][i]}</td>
        </tr>)}</tbody>
      </table>
      <p className="tp-muted">{rows.some(r=>!r.result||r.previous==="―")&&"「―」は数値や形の記録がない項目です。"}{!prev&&"次回の結果を書き、変化に丸をつけてください。"}</p>
      </>}
      <h2>変化を見るときのポイント</h2>
      <p>間隔が広がった所では、同じ範囲で本数も減ったかを確かめます。</p>
      <p>形は種類の数に加えて、どの番号の形が写っているかを比べます。</p>
      <p>流れの安定性は、ばらつきの数字が小さいほど動画の中で速さが一定です。</p>
    </section>
  </>;
}
