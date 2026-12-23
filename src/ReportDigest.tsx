import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ObservationRecord as Visit } from "./api";
import { fingerLabel, formatDensity, formatSpeed, primaryImageOf } from "./compare";
import { CountedImage } from "./CountedImage";
import { comparison, fieldSentence, geometry, milestones } from "./fieldReview";
import { MeasurementLevels } from "./MeasurementLevels";
import { PatternAppendix, ReadingKey, ResearchMean } from "./ReportGuidePages";
import { followLabel, recordedShapes, shapeNotes } from "./shapeReading";
import { patternNumberByCode } from "./patterns";
import { evidencePhoto, photosFor } from "./ScopeViewer";
import { PatternDiagram } from "./PatternDiagram";
import type { ReportGuide } from "./reportGuide";
import { patientSummary } from "./patientSummary";
import { LogoMark } from "./Logo";

type Steps = ReturnType<typeof milestones>;
type Props = { obs: Visit; prev: Visit | null; steps:Steps; qr?:string|null; guide:ReportGuide };
const date = (time:string) => new Date(time).toLocaleDateString("ja-JP");
const name = (code:string) => "No."+patternNumberByCode[code]+" "+shapeNotes[code][0];

export function ThreeVisits({steps}: {steps:Steps}) {
  if (!steps.length) return null;
  return <section aria-label="初回・前回・今回の本数" data-testid="three-visits">
    <div className="sv-steps">
      {steps.map(s=><div key={s.title}><b>{s.title}</b><time>{date(s.time)}</time>
        <strong>{s.value == null ? "未計測" : s.value+" 本/mm"}</strong></div>)}
    </div>
    <p className="sv-note">各回で見えた範囲の記録です。撮影場所や条件は回ごとに異なることがあります。</p>
  </section>;
}

export function Overview({obs,prev,guide}:Pick<Props,"obs"|"prev"|"guide">) {
  const result=patientSummary(obs,prev,guide);
  return <div data-testid="visit-overview" className="patient-reading">
    <h2 className="r-sec" style={{marginTop:0}}>今回の結果</h2>
    <div data-testid="report-guide" data-level={guide.level}>
      <div className="patient-lead r-keep" role={result.consult ? "alert" : undefined}>
        <p className="r-guide">{result.headline}</p>
        {result.facts.map(line=><p className="r-body" key={line}>{line}</p>)}
      </div>
      <h2 className="r-sec">結果の見方</h2>
      {result.assessment.map((sentence,i)=><p key={i} className="r-body">{sentence}</p>)}
      <h2 className="r-sec">{result.consult ? "受診に向けて" : "生活のヒント"}</h2>
      {obs.adviceMemo?.trim() && <p data-testid="staff-advice" className="r-body whitespace-pre-wrap">{obs.adviceMemo}</p>}
      <div className="patient-hints">
        {result.hints.map(([label,body])=><div key={label} className="r-keep">
          <strong>{label}</strong><p className="r-body">{body}</p>
        </div>)}
      </div>
      {obs.nextNote?.trim() && <p className="r-body whitespace-pre-wrap mt-3"><b>次回の確認　</b>{obs.nextNote}</p>}
    </div>
  </div>;
}

function Sheets({obs,prev,steps,qr,guide}:Props) {
  const result=patientSummary(obs,prev,guide);
  const source=photosFor(obs);
  const primary=source.find(p=>p.id===primaryImageOf(obs)?.id) ?? source[0];
  const links=prev ? comparison(prev,obs).pairs : [];
  const best=links.find(p=>p.diff!=null) ?? links[0];
  const left=prev ? photosFor(prev)[best?.i ?? Math.max(0,prev.images.findIndex(i=>i.isPrimary))] : null;
  const right=best ? source[best.j] : primary;
  const selected=recordedShapes(obs);
  const mast=(page:number,title:string)=><>
    <div className="digest-head"><LogoMark size={36}/><b>毛細血管観察レポート</b><span>メディプロ医薬　{page} / 5</span></div>
    <div className="digest-id"><span>{obs.subjectName} 様</span><span>{date(obs.observedAt)}　{fingerLabel(obs.finger)}</span></div>
    <h1>{title}</h1>
    {obs.subjectName.includes("（ダミー）") && <b>表示確認用の架空の記録です。</b>}
  </>;
  const image=(p:typeof primary | null,caption:string)=><div>
    <b>{caption}　{p?.title}</b>
    {p?.url ? <CountedImage src={p.url} alt={caption} measurement={p.measurement ?? null}/> : <p>写真の記録なし</p>}
  </div>;
  return <>
    <section className={"digest-page rp-one"+(result.facts.join("").length+result.assessment.join("").length+(obs.adviceMemo?.length??0)>178 || result.consult ? " rp-dense":"")}>
      {mast(1,"今回の観察結果")}
      <div className="sv-summary">
        <strong className={result.consult?"digest-important":undefined}>{result.headline}</strong>
        <p>{result.facts.join("")}</p>
      </div>
      <h2>結果の見方</h2>
      <p>{result.assessment.filter(s=>!s.includes("下の「見られた形」")).join("")}</p>
      <ReadingKey obs={obs}/>
      <div className="digest-main">{image(primary,"観察写真")}</div>
      <MeasurementLevels compact obs={obs}/>
      <h2>{result.consult ? "受診に向けて" : "生活のヒント"}</h2>
      {obs.adviceMemo?.trim() && <p>{obs.adviceMemo.length<=72 ? obs.adviceMemo : "担当者からのアドバイスは詳細版をご覧ください。"}</p>}
      {result.hints.map(([title,body])=><p key={title}><b>{title}　</b>{body}</p>)}
    </section>
    <section className={"digest-page rp-two"+(source.length>=4 ? " rp-dense":"")}>
      {mast(2,"前回との比較と本数の見方")}
      <div className="digest-pair">
        {prev ? image(left,"前回 "+date(prev.observedAt)) :
          <div className="rp-first"><b>前回</b>今回が比較の出発点です。次回は同じ指の同じ場所を撮りましょう。</div>}
        {image(right,"今回 "+date(obs.observedAt))}
      </div>
      <p>{prev ? fieldSentence(prev,obs) : "今回の写真を次回の位置合わせに使います。"}</p>
      <div className="digest-numbers"><div>前回の本数<b>{prev ? formatDensity(prev.densityPerMm) : "前回の記録なし"}</b></div>
        <div>今回の本数<b>{formatDensity(obs.densityPerMm)}</b></div></div>
      {steps.length>0 && <ThreeVisits steps={steps}/>}
      <ResearchMean obs={obs}/>
      <h2>今回の写真ごとの計測</h2>
      {source.length===0 && <p>今回は写真の記録がありません。</p>}
      {source.slice(0,5).map((p,i)=>{
        const m=p.measurement;
        const g=m ? geometry(m) : null;
        return <div key={p.id} className="digest-field">
          <div><b>画像{i+1}　{m ? m.count+"本 ／ "+m.lengthMm.toFixed(2)+" mm" : "計測値なし"}</b>
            {g?.spacing && <span>　平均間隔 {g.spacing.mean} µm</span>}
            {g?.width && <span>　ループ外幅の平均 {g.width.mean} µm（{g.width.n}本）</span>}
          </div>
        </div>;
      })}
      {source.length>5 && <p>残りの画像は詳細版をご覧ください。</p>}
      <p>室温　{obs.roomTempC==null?"記録なし":obs.roomTempC+"℃"}　　安静時間　{obs.restMinutes==null?"記録なし":obs.restMinutes+"分"}</p>
    </section>
    <section className={"digest-page rp-three"+(qr||obs.summaryNote?.trim() ? " rp-dense":"")}>
      {mast(3,"今回の主な形とその理由")}
      <p>記録のある形を最大3種類、画像で確認できた割合の高い順に掲載します。枚数には動画の場面を含む場合があります。形の番号は巻末の図と対応しています。</p>
      {[0,1,2].map(i=>{
        const row=selected[i];
        if(!row) return <div className="rp-blank" key={i}>第{i+1}欄　{!i?"今回は形の記録がありません。":"追加の形は記録されていません。"}</div>;
        const {code,match}=row;
        const p=match ? evidencePhoto(obs,code) : undefined;
        const [,why,next]=shapeNotes[code];
        return <article key={code}>
          <h2>{name(code)}<span>{followLabel(code)}　｜　{match ? match.totalFrames+"枚中"+match.hitFrames+"枚で確認" : "形の記録のみ"}</span></h2>
          <div className="digest-pattern">
            <PatternDiagram code={code} title={name(code)} className="h-full w-full"/>
            {p?.url ? <div className="sv-photo"><CountedImage src={p.url} alt={name(code)} measurement={null}>
              {p.point && <span className="sv-ring" style={{left:p.point.x+"%",top:p.point.y+"%"}}/>}
            </CountedImage></div> : <div className="rp-empty">照合画像の記録なし</div>}
            <div><b>{p?.title}{p?"　":""}見え方の理由</b><p>{why}</p><p className="rp-check">{next}</p></div>
          </div>
        </article>;
      })}
      {selected.length>3 && <p>ほかの{selected.length-3}種類も、巻末の図に「今回」と記しています。</p>}
      <h2>次回に向けて</h2>
      <p>{guide.level==="consult" ? guide.headline : obs.nextNote?.trim() && obs.nextNote.length<=64 ? obs.nextNote : "同じ指と撮影位置で、形と本数を確認します。"}</p>
      {obs.summaryNote?.trim() && <p>{obs.summaryNote.length<=60 ? obs.summaryNote : "所見の全文は詳細版をご覧ください。"}</p>}
      <div className="digest-foot">{qr && <img src={qr} alt="詳細版のQRコード"/>}
        <p>{qr && "QRコードから詳細版を開けます。"}測定レベルは画像で確認できた範囲です。詳しい評価の基準は詳細版に掲載しています。</p>
      </div>
    </section>
    <PatternAppendix obs={obs} digest/>
  </>;
}

export function PrintDigest(props:Props) {
  const [open,setOpen]=useState(false);
  const root=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if (!open || !root.current) return;
    let stopped=false;
    const images=Array.from(root.current.querySelectorAll("img"));
    const done=()=>{
      if (document.documentElement.dataset.print==="digest") delete document.documentElement.dataset.print;
      if (!stopped) setOpen(false);
    };
    let timer=window.setTimeout(done,20000);
    void Promise.all([document.fonts.ready,...images.map(img=>img.decode().catch(()=>{}))]).then(()=>{
      if (stopped) return;
      clearTimeout(timer);
      document.documentElement.dataset.print="digest";
      window.addEventListener("afterprint",done,{once:true});
      timer=window.setTimeout(done,120000);
      try { window.print(); }
      catch { done(); }
    });
    return ()=>{
      stopped=true;
      clearTimeout(timer);
      window.removeEventListener("afterprint",done);
      done();
    };
  },[open]);
  return <div className="no-print mb-3 flex justify-end">
    <button type="button" className="min-h-12 rounded border border-[var(--accent)] px-4 text-base font-bold text-[var(--accent)]"
      disabled={open} onClick={()=>setOpen(true)}>{open?"印刷を準備中…":"要約版を印刷（A4・5ページ）"}</button>
    {open && createPortal(<div ref={root} id="scope-digest"><Sheets {...props}/></div>, document.body)}
  </div>;
}
