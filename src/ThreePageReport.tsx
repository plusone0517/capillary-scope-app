import { SixRadar } from "./SixRadar";
import { primaryTips } from "./tipCounts";
import { ShapeHighlights } from "./ShapeHighlights";
import { rangeFinding } from "./sixInterpretations";
import { FlowReading } from "./FlowReading";
import type { ObservationRecord as Visit } from "./api";
import { fingerLabel } from "./compare";
import { comparison, geometry } from "./fieldReview";
import { CountedImage } from "./CountedImage";
import { ObservationResults } from "./ObservationResults";
import { type Item, sixItems, loopMm } from "./observationSix";
import { IssuerMark, IssuerText } from "./ReportIssuer";
import type { ReportGuide } from "./reportGuide";
import { reportPriorities, shapeName } from "./reportPriorities";
import { ReadingExamples } from "./ReadingExamples";
import { recordedShapes, shapeNotes } from "./shapeReading";
import { patternNumberByCode } from "./patterns";
import { photosFor, evidencePhoto } from "./ScopeViewer";
import { PatternDiagram } from "./PatternDiagram";

type Photo = ReturnType<typeof photosFor>[number];
type Props = {obs:Visit; prev:Visit|null; guide:ReportGuide; qr?:string|null; firstVisit?:boolean; screen?:boolean; historyPending?:boolean};
const date=(v:Visit)=>new Date(v.observedAt).toLocaleDateString("ja-JP",{timeZone:"Asia/Tokyo"});
const codes=(v:Visit)=>recordedShapes(v).map(s=>patternNumberByCode[s.code]).sort((a,b)=>a-b);
const refPhoto=(v:Visit)=>{
  const images=photosFor(v);
  return images.find(p=>p.measurement && p.url) ?? images.find(p=>p.url && v.images.some(i=>i.id===p.id&&i.isPrimary)) ??
    images.find(p=>p.url);
};

function gapRange(item:Item){
  const r=item.id==="spacing" && item.result?.range;
  if(!r || r.n<2 || loopMm(r.min)===loopMm(r.max))return null;
  return <small className="tp-gap-range">{loopMm(r.min).replace(" mm","")}〜{loopMm(r.max)}</small>;
}

function tipCell(row:Item,visit:Visit){
  const tips=row.id==="shape" && primaryTips(visit);
  return tips?<small className="tp-gap-range">見比べたい形　{tips.n}／{tips.total}本</small>:null;
}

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
  if(!a || !b)return a?"前回のみ":b?"今回が基準です":"―";
  if(!match.densityDelta)return "条件をそろえて比較";
  const id=row.id;
  if(id==="shape"){
    const left=codes(prev),right=codes(obs);
    const plus=right.filter(x=>!left.includes(x)),minus=left.filter(x=>!right.includes(x));
    if(!plus.length&&!minus.length){
      const priorTips=primaryTips(prev),tips=primaryTips(obs);
      if(priorTips && tips && !priorTips.skipped && !tips.skipped && match.pairs.some(p=>
        prev.images[p.i]?.id===priorTips.id && obs.images[p.j]?.id===tips.id && p.diff!=null)
        && priorTips.rate!==tips.rate)return "見比べたい形 "+priorTips.rate+" → "+tips.rate;
      return "同じ形を記録";
    }
    if(plus.length+minus.length>3)return "形の組み合わせが変化";
    return [plus.length?"今回のみ No."+plus.join("・"):"",minus.length?"前回のみ No."+minus.join("・"):""].filter(Boolean).join("／");
  }
  if ((id==="speed" || id==="stability") && !match.speedDelta) return "動画の条件を確認";
  if ((id==="width" || id==="spacing") && !match.pairs.every(p=>[p.first,p.last].every(m=>
    m && (id==="width"?geometry(m).width:geometry(m).spacing))))return "同じ範囲で再確認";
  if(id==="spacing" && a.range && b.range){
    const first=a.range,last=b.range;
    if(first.n===1 || last.n===1)return "分布の比較は２か所から";
    if(a.text===b.text){
      const sameSpan=loopMm(first.min)===loopMm(last.min) && loopMm(first.max)===loopMm(last.max);
      return sameSpan?"平均と範囲は同じ":"平均は同じ・範囲が変化";
    }
  }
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
  return (id==="spacing"?"平均間隔が":"")+(n/1000)+" mm"+(d>0?"広い":"狭い");
}

export function threePageComparison(obs:Visit,provided:Visit|null){
  const prev=provided && obs.patientId && provided.patientId===obs.patientId && provided.id!==obs.id &&
    Date.parse(provided.observedAt)<Date.parse(obs.observedAt) ? provided : null;
  const match=prev?comparison(prev,obs):null;
  const before=prev?sixItems(prev):[];
  const rows=sixItems(obs).map((item,i)=>({
    ...item, current:resultText(item,obs), prior:prev?before[i]:null,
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

function ShapeKey({obs,code}:{obs:Visit;code:string}){
  const photo=evidencePhoto(obs,code);
  const loc=photo?.point;
  const point=loc && [loc.x,loc.y].every(n=>Number.isFinite(n) && n>=0 && n<=100) ? loc : null;
  return <figure className="tp-key">
    <figcaption><b>{shapeName(code)}</b></figcaption>
    <div>
      <PatternDiagram code={code} title={shapeNotes[code][0]}/>
      {photo?.url && <CountedImage src={photo.url} alt={shapeName(code)+"を記録した画像"} measurement={null}>
        {point && <span className="sv-ring" style={{left:point.x+"%",top:point.y+"%"}}/>}
      </CountedImage>}
    </div>
    <small>{photo?.url ? (point?"丸印が該当箇所　":"")+photo.title+"　"+(photo.zoom??""):"形を表す模式図"}</small>
  </figure>;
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
  const {headline,reason,why,next,focus,count,shapes,shapeWhy,consult,hasValue}=reportPriorities(obs,prev,guide,rows);
  const available=rows.filter(r=>r.result);
  const graded=available.filter(r=>r.result?.grade);
  const measured=available.filter(r=>!r.result?.grade);
  const tipReview=primaryTips(obs);
  const primary=(tipReview&&photosFor(obs).find(p=>p.id===tipReview.id))||refPhoto(obs);
  const multi=shapes.length>1;
  const gallery=photosFor(obs).filter(p=>p.url && p.id!==primary?.id);
  const comparable=prev && match?.densityDelta;
  const changes=rows.filter(row=>row.result && row.previous!=="―" && row.change &&
    /増加|減少|広い|狭い|速い|遅い|のみ No\.|組み合わせ|範囲が変化/.test(row.change));
  const same=rows.filter(r=>r.change==="同じ値" || r.change==="同じ形を記録" || r.change==="平均と範囲は同じ");
  const changeText=changes.slice(0,2).map(r=>{
    if(r.id==="count" && count?.change)return count.change.slice(0,-1);
    if(r.id==="shape" && prev){
      const added=shapes.find(s=>!prev.patterns.includes(s.code));
      if(added)return "今回は「"+shapeNotes[added.code][0]+"」も写りました";
      return "前回と写った形の組み合わせが違います";
    }
    if(r.id==="stability")return "速さのばらつきが前回より"+(r.change!.includes("減少")?"小さくなりました":"大きくなりました");
    if(r.id==="spacing")return r.change!.includes("範囲が変化")?
      "平均間隔は同じでも、間隔の広がり方に違いがあります":
      "隣り合う血管の"+r.change+"です";
    return r.label+"は前回より"+r.change+"です";
  }).join("。");
  const gap=rows.find(r=>r.id==="spacing")?.change;
  const together=count?.direction==="up" && gap?.includes("狭い") ?
    "血管どうしの間隔も狭くなり、同じ範囲に前回より多く並んでいます。":
    count?.direction==="down" && gap?.includes("広い") ?
    "血管どうしの間隔も広がり、同じ範囲に写った本数も減っています。":"";
  const conclusion=!prev ? firstVisit?"今回が初回です。次回はこの記録と比べます。":"次回は今回の記録と比べられます。":
    !hasValue?"今回は撮影記録です。今回の欄に判定や数値はありません。":
    !comparable?"撮影した場所や条件を確認できないため、２回の記録を並べました。":
    changeText?changeText+"。":same.length?same.map(r=>r.id==="spacing"?"間隔の平均と範囲":r.label).join("・")+"は前回と同じです。":
    "２回の記録を並べました。両方に値がある項目を比べられます。";
  const pair=match?.pairs.find(p=>obs.images[p.j]?.id===tipReview?.id && p.diff!=null) ??
    match?.pairs.find(p=>p.diff!=null)??match?.pairs[0];
  const left=prev?(pair?photosFor(prev)[pair.i]:refPhoto(prev)):primary;
  const right=pair?photosFor(obs)[pair.j]:primary;
  const first=firstVisit && !provided?"初回":"今回";
  const mast=(n:number,title:string)=><>
    <div className="digest-head"><IssuerMark issuer={obs.issuer} size={29}/><b>毛細血管観察レポート</b>
      <IssuerText issuer={obs.issuer} compact/><span>{n} / 3</span></div>
    <div className="digest-id"><b>{obs.subjectName} 様</b><span>{date(obs)}　{fingerLabel(obs.finger)}</span></div>
    {obs.subjectName.includes("（ダミー）") && <b>見本です。数値は架空のもので、写真の代わりに図を使っています。</b>}
    {n===1 ? <div className={"tp-summary"+(consult?" tp-urgent":"")} role={consult?"alert":undefined}>
      <b>{title}</b>
      <h1 tabIndex={screen?-1:undefined}>{headline}</h1>
      <p>{reason}</p>
    </div> : <h1 tabIndex={screen?-1:undefined}>{title}</h1>}
  </>;
  return <>
    <section className={"digest-page tp-sheet tp-top"+(multi?" sh-multi":"")+(available.length<3?" tp-brief":"")}>
      {mast(1,consult?"医師に相談したいこと":hasValue?"今回の結果":"撮影記録")}
      <div className={multi && primary?"sh-intro":"contents"}>
      <div className={multi && primary?"sh-grades":"contents"}>
      {graded.map(r=><div key={r.id} className="tp-grade">
        <div><b>{r.label}</b><strong>{r.result!.grade}</strong></div>
        <div><b>{r.result!.text}{r.id==="shape" && shapes[0] && "　"+shapeName(shapes[0].code)+(shapes.length>1?" ほか":"")}</b>
          <p>{r.id==="count" && count ? (reason===count.reason+count.neighbor?"同じ幅に多くの血管が写るほど、評価が上がります。":count.reason+count.neighbor):shapeWhy}</p>
        </div>
      </div>)}
      {graded.length>0 && <p className="tp-muted">{!screen && tipReview
        ? <>Ａ〜Ｆはアプリ独自の区分です。<b className="ns-review-summary">見比べたい形　{tipReview.text}</b></>
        : "Ａ〜Ｆは写真に写った本数や形を比べるためのアプリ独自の区分です。"}</p>}
      </div>
      {multi && primary && <Picture photo={primary} title={primary.measurement?"番号は血管の位置です":"今回の観察写真"}/>}
      </div>
      {measured.length>0 && <div className="tp-values">{measured.map(r=><div key={r.id}>
        <b>{r.label}</b><span>{r.current}</span>
        {(r.id==="spacing"||r.id==="width") && <small>{rangeFinding(r.id,r.result!)}</small>}
        {r.id==="stability" && <small>ばらつきが小さいほど、流れは一定です。</small>}
        {r.id==="speed" && <small>１秒間に血液が進む距離です。</small>}
      </div>)}</div>}
      {screen && <SixRadar obs={obs} prev={prev}/>}
      <div className="tp-action">{qr && <img src={qr} alt={screen?"受け取りQRコード":"詳細版のQRコード"}/>}
        <div><b>{consult?"医師に伝えること":hasValue?"コメント":"記録の使い方"}</b>
          <p>{next}</p>{why&&<p>{why}</p>}
        </div>
      </div>
      {multi && primary && siteNote(primary) && <p className="tp-muted">{siteNote(primary)}</p>}
      {multi ? <ShapeHighlights obs={obs} shapes={shapes}/> :
      <div className={primary && shapes.length===1 && !evidencePhoto(obs,shapes[0].code)?.url ? "ns-photo-pair":"ns-photo-row"}>
      {primary && <Picture photo={primary} title={primary.measurement?"今回の写真　番号は血管の位置です":"今回の観察写真"}/>}
      {!!shapes.length && <div className="tp-keys">{shapes.slice(0,3).map(({code})=>
        <ShapeKey key={code} obs={obs} code={code}/>)}</div>}
      </div>}
      {!multi && primary && siteNote(primary) && <p className="tp-muted">{siteNote(primary)}</p>}
      {!hasValue && gallery.length>0 && <div className="tp-gallery">{gallery.slice(0,4).map(p=>
        <Picture key={p.id} photo={p} title={p.title}/>)}</div>}
      {!hasValue && !primary && <div className="tp-blank"><h2>次に相談したいこと</h2>
        <p>どの指が気になりますか？</p>
        <p>気になったのは、いつ、どんなときですか？</p>
        <p>次回、スタッフに聞きたいこと</p>
      </div>}
    </section>
    <section className="digest-page tp-sheet tp-detail rp-measurements">
      {mast(2,hasValue?"結果の見方とコメント":"次の観察で見る６項目")}
      {hasValue ? <ObservationResults obs={obs} prev={prev} explain/> : <div className="tp-guide">
        <p>以下は見方の例です。今回の判定はありません。</p>
        {["血液が通うと、赤い線が写真に写ります。同じ場所で本数が減り続けていないかを見ます。",
          "まっすぐなＵ字や、ゆるい曲がりなどを28種類の図と見比べます。番号は図の名前です。",
          "１本のＵ字の開きです。線の太さが同じでも、開き方で幅が変わります。",
          "隣り合う血管の間隔がそろっているか、本数と一緒に見ます。",
          "血液が１秒間に進む距離です。指先が冷えると一時的に遅くなることがあります。",
          "同じ動画の中での速さの変化です。ばらつきが小さいほど一定の速さで流れています。"].map((s,i)=>
          <div key={rows[i].id}><p><b>{rows[i].label}</b>{s}</p>
            {(i===2||i===3)&&<ReadingExamples id={i===2?"width":"spacing"}/>}</div>)}
      </div>}
      {available.length<=3 && shapes.length===1 && <div className="tp-close">
        <h2>写真で確かめる形</h2>
        {shapes.slice(0,available.some(r=>r.id==="speed")?1:2).map(({code,match:m})=><div key={code}>
          <ShapeKey obs={obs} code={code}/>
          <div>{m && <b>確認した{m.totalFrames}枚のうち{m.hitFrames}枚に写っています。</b>}
            <p>{shapeNotes[code][1]}</p></div>
        </div>)}
        <p className="tp-muted">No.は28種類の図の番号です。数字の大きさは重症度を表しません。</p>
      </div>}
      {available.length===4 && !consult && count && rows.find(r=>r.id==="spacing")?.result && <div className="tp-focus">
        <b>本数と分布バランスを一緒に見ると</b>
        <p>{together || "同じ本数でも、血管が片側に集まると、反対側に広いすき間ができます。"}</p>
        <p>{count.outlook}</p>
      </div>}
      {hasValue && available.length<=3 && <div className="tp-focus"><b>これから見ていくこと</b><p>{focus}</p></div>}
      {!consult && available.some(r=>r.id==="speed") && <FlowReading obs={obs}/>}
    </section>
    <section className="digest-page tp-sheet tp-before">
      {mast(3,prev?"６項目のビフォーアフター":"次回と比べるための記録")}
      {screen && historyPending && !prev ? <p role="status">前回の記録を確認しています…</p> : <>
      <p className="tp-change">{conclusion}</p>
      <div className="ns-radar-pair">
      {!screen && <SixRadar obs={obs} prev={prev}/>}
      <div className="tp-pair">
        <Picture photo={left} title={prev?"前回　"+date(prev)+"　"+fingerLabel(prev.finger):first+"　"+date(obs)}/>
        {prev?<Picture photo={right} title={"今回　"+date(obs)+"　"+fingerLabel(obs.finger)}/>:
        <div className="tp-photo"><b>次回　　　　年　　　月　　　日</b><div className="tp-placeholder">次回の写真を貼る欄</div></div>}
      </div>
      </div>
      <table className={prev?"tp-repeat":"tp-first"} aria-label="6項目の変化"><thead><tr><th>項目</th><th>{prev?"前回":first}の結果</th><th>{prev?"今回":"次回"}の結果</th><th>{prev?"変化":"次回の見どころ"}</th></tr></thead>
        <tbody>{rows.map((r,i)=><tr key={r.id}><th>{r.label}</th>
          <td data-col={prev?"前回":first}>{r.previous??r.current}{gapRange(r.prior??r)}{tipCell(r,prev??obs)}</td>
          <td data-col={prev?"今回":"次回"}>{prev?<>{r.current}{gapRange(r)}{tipCell(r,obs)}</>:<span className="tp-write">{["本/mm","型番号","mm","mm","mm/秒","％"][i]}</span>}</td>
          <td data-col={prev?"変化":"注目点"}>{prev?r.change:
           ["同じ幅に何本見える？","同じ形が写っている？","Ｕ字の開きは変わった？","すき間と本数の変化は？","同じ場所での速さは？","速さに波がある？"][i]}</td>
        </tr>)}</tbody>
      </table>
      <p className="tp-muted">{rows.some(r=>!r.result||r.previous==="―")&&"「―」は数値や形の記録がない項目です。"}{!prev&&"次回の結果を書き込めます。"}</p>
      </>}
      <div className="tp-focus">
        <b>{consult?"優先してほしいこと":prev?"次に確かめたいこと":"次回の見どころ"}</b>
        <p>{focus}</p>
        {!consult && available.some(r=>r.id==="spacing") && count && <p>{available.length!==4 && together || "すき間が広がり、本数も減り続けたら写真を医師に見せましょう。"}</p>}
        {!consult && shapes.length===1 && count && <p>「{shapeName(shapes[0]!.code)}」が同じ場所に写るかも見どころです。</p>}
      </div>
      {rows.some(r=>(r.id==="width"||r.id==="spacing")&&r.result)&&<p className="tp-ref">
        参考　健康な方の調査で真ん中にあたる値は、{rows.filter(r=>(r.id==="width" || r.id==="spacing")&&r.result)
          .map(r=>r.id==="width"?"折り返しの幅が0.039 mm":"間隔が0.143 mm").join("、")}です。
        測り方で値が変わるため、ご自身の変化を重視します。<a href="https://pubmed.ncbi.nlm.nih.gov/23880032/" target="_blank" rel="noreferrer noopener">（出典）</a>
      </p>}
    </section>
  </>;
}
