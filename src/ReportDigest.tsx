import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ObservationRecord as Visit } from "./api";
import { fingerLabel, formatDensity, formatSpeed, primaryImageOf } from "./compare";
import { CountedImage } from "./CountedImage";
import { comparison, fieldSentence, geometry, measurements, milestones } from "./fieldReview";
import { flowText } from "./flowSegments";
import { capillaryPatternByCode, patternNumberByCode } from "./patterns";
import { evidencePhoto, photosFor } from "./ScopeViewer";
import { PatternDiagram } from "./PatternDiagram";
import type { ReportGuide } from "./reportGuide";
import { LogoMark } from "./Logo";

type Steps = ReturnType<typeof milestones>;
type Props = { obs: Visit; prev: Visit | null; steps:Steps; qr?:string|null; guide:ReportGuide };
const date = (time:string) => new Date(time).toLocaleDateString("ja-JP");
const name = (code:string) => "No."+patternNumberByCode[code]+" "+capillaryPatternByCode[code]?.name;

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

export function Overview({obs,prev}:Pick<Props,"obs"|"prev">) {
  const n=measurements(obs).size;
  const hits=obs.patterns.filter(c=>evidencePhoto(obs,c)?.url);
  const lead=obs.densityPerMm!=null ?
    (n>1 ? n+"か所の平均で" : "")+"1mmあたり"+obs.densityPerMm+"本を確認しました" :
    obs.images.length ? "今回の観察写真は"+obs.images.length+"枚です" : "今回の観察記録";
  const common=prev && prev.finger===obs.finger ? obs.patterns.filter(c=>!!capillaryPatternByCode[c] && prev.patterns.includes(c)) : [];
  const range=Array.from(measurements(obs).entries()).map(([key,m])=>({
    photo:1+obs.images.findIndex(i=>i.id===key),value:m.densityPerMm
  })).sort((a,b)=>a.value-b.value);
  const spread=n>1 && range[0].value!==range[n-1].value ?
    "画像"+range[0].photo+"では"+range[0].value+"本/mm、画像"+range[n-1].photo+"では"+range[n-1].value+"本/mmでした。" : "";
  const summary = common.length ? "前回と今回の両方で、"+common.slice(0,2).map(name).join("、")+
    (common.length>2?"など":"")+"に近い形が記録されています。" :
    hits.length ? "28型のうち、"+hits.slice(0,2).map(name).join("、")+(hits.length>2?"など":"")+"の照合写真があります。" :
    n>0 ? "写真の番号は、実際に数えた先端の位置を示します。" : "";
  return <div className="sv-summary" data-testid="visit-overview">
    <strong>{lead}</strong>
    {(spread || summary) && <p className="r-body">{spread}{summary}</p>}
    {prev && <p className="r-small">{comparison(prev,obs).assessment}</p>}
  </div>;
}

function Sheets({obs,prev,steps,qr,guide}:Props) {
  const source=photosFor(obs);
  const primary=source.find(p=>p.id===primaryImageOf(obs)?.id) ?? source[0];
  const links=prev ? comparison(prev,obs).pairs : [];
  const best=links.find(p=>p.diff!=null) ?? links[0];
  const left=prev ? photosFor(prev)[best?.i ?? Math.max(0,prev.images.findIndex(i=>i.isPrimary))] : null;
  const right=best ? source[best.j] : primary;
  const selected=obs.patterns.filter(code=>!!capillaryPatternByCode[code]).sort((a,b)=>
    Number(capillaryPatternByCode[b].clinical)-Number(capillaryPatternByCode[a].clinical) ||
    Number(!!evidencePhoto(obs,b))-Number(!!evidencePhoto(obs,a)));
  const mast=(page:number,title:string)=><>
    <div className="digest-head"><LogoMark size={36}/><b>毛細血管観察レポート</b><span>メディプロ医薬　{page} / 3</span></div>
    <div className="digest-id"><span>{obs.subjectName} 様</span><span>{date(obs.observedAt)}　{fingerLabel(obs.finger)}</span></div>
    <h1>{title}</h1>
    {obs.subjectName.includes("（ダミー）") && <b>表示確認用の架空の記録です。</b>}
  </>;
  const image=(p:typeof primary | null,caption:string)=><div>
    <b>{caption}　{p?.title}</b>
    {p?.url ? <CountedImage src={p.url} alt={caption} measurement={p.measurement ?? null}/> : <p>写真の記録なし</p>}
  </div>;
  return <>
    <section className="digest-page">
      {mast(1,"今回の観察結果")}
      {guide.level==="consult" && <strong className="digest-important">{guide.headline}</strong>}
      <Overview obs={obs} prev={prev}/>
      <div className="digest-main">{image(primary,"観察写真")}</div>
      <div className="digest-numbers">
        <div>本数（1mmあたり）<b>{formatDensity(obs.densityPerMm)}</b></div>
        <div>血流速度（参考値）<b>{formatSpeed(obs)}</b></div>
      </div>
      {obs.flowSpeedMethod==="auto" && <p>{flowText(obs.segmentsPx,obs.calibrationUmPerPx)}</p>}
      <h2>今回の目安</h2>
      <p>{guide.headline}</p>
      {obs.summaryNote?.trim() && obs.summaryNote.length<=180 ? <p>{obs.summaryNote}</p> :
        <p>{obs.summaryNote ? "所見の全文は詳細版をご覧ください。" : "次のページに写真ごとの記録をまとめました。"}</p>}
    </section>
    <section className="digest-page">
      {mast(2, prev ? "前回と今回の比較" : "次回と比べるための記録")}
      {prev && <div className="digest-pair">
        {image(left,"前回 "+date(prev.observedAt))}{image(right,"今回 "+date(obs.observedAt))}
      </div>}
      <p>{prev ? fieldSentence(prev,obs) : "次回は今回と同じ指を選び、写真を重ねて位置を合わせます。"}</p>
      {prev && <div className="digest-numbers"><div>前回の本数<b>{formatDensity(prev.densityPerMm)}</b></div>
        <div>今回の本数<b>{formatDensity(obs.densityPerMm)}</b></div></div>}
      <ThreeVisits steps={steps}/>
      <h2>今回の写真ごとの計測</h2>
      {source.map((p,i)=>{
        const m=p.measurement;
        const g=m ? geometry(m) : null;
        return <div key={p.id} className="digest-field">
          {!prev && p.url && <img src={p.url} alt=""/>}
          <div><b>画像{i+1}　{m ? m.count+"本 ／ "+m.lengthMm.toFixed(2)+" mm" : "計測値なし"}</b>
            {g?.spacing && <span>　平均間隔 {g.spacing.mean} µm</span>}
            {g?.width && <span>　ループ外幅の平均 {g.width.mean} µm（{g.width.n}本）</span>}
          </div>
        </div>;
      })}
      <p>撮影時の室温　{obs.roomTempC==null?"記録なし":obs.roomTempC+"℃"}　　安静時間　{obs.restMinutes==null?"記録なし":obs.restMinutes+"分"}</p>
    </section>
    <section className="digest-page">
      {mast(3,"28型との照合と次回の確認")}
      {!selected.length && <p>今回は形の記録がありません。</p>}
      {selected.slice(0,3).map(code=>{
        const p=evidencePhoto(obs,code);
        return <article key={code}>
          <h2>{name(code)}</h2>
          <div className="digest-pattern">
            <PatternDiagram code={code} title={name(code)} className="h-full w-full"/>
            {p?.url ? <div className="sv-photo"><CountedImage src={p.url} alt={name(code)} measurement={null}>
              {p.point && <span className="sv-ring" style={{left:p.point.x+"%",top:p.point.y+"%"}}/>}
            </CountedImage></div> : <p>照合写真の記録なし</p>}
            <p>{p?.title}<br/>{p?.reason && p.reason.length<=72 ? p.reason : p?.point ? "丸印が照合した位置です。" : "詳しい所見は詳細版をご覧ください。"}</p>
          </div>
        </article>;
      })}
      {selected.length>3 && <p>ほか{selected.length-3}種類を記録しています。全ての形は詳細版でご覧いただけます。</p>}
      <h2>次回に向けて</h2>
      <p>{guide.level==="consult" ? guide.headline : obs.nextNote || "同じ指と撮影位置で、形と本数を確認します。"}</p>
      {obs.adviceMemo && <p>{obs.adviceMemo.length<=120 ? obs.adviceMemo : "アドバイスの全文は詳細版をご覧ください。"}</p>}
      <div className="digest-foot">{qr && <img src={qr} alt="詳細版のQRコード"/>}
        <p>{qr && "QRコードから詳細版を開けます。"}この資料は観察の要約です。所見と撮影条件は詳細版で確認できます。</p>
      </div>
    </section>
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
      disabled={open} onClick={()=>setOpen(true)}>{open?"印刷を準備中…":"要約版を印刷（A4・3ページ）"}</button>
    {open && createPortal(<div ref={root} id="scope-digest"><Sheets {...props}/></div>, document.body)}
  </div>;
}
