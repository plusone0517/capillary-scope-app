import { ThreePageReport } from "./ThreePageReport";
import { missingItems, useReportSaveCheck } from "./ReportSaveCheck";
import { IngredientSheet } from "./IngredientSheet";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ObservationRecord as Visit } from "./api";
import { fingerLabel, formatDensity, formatSpeed, primaryImageOf } from "./compare";
import { CountedImage } from "./CountedImage";
import { comparison, fieldSentence, geometry, milestones } from "./fieldReview";
import { loopMm } from "./observationSix";
import { ObservationResults } from "./ObservationResults";
import { PatternAppendix, ReadingKey, ResearchMean } from "./ReportGuidePages";
import { focusExplanation, followLabel, recordedShapes, shapeNotes } from "./shapeReading";
import { patternNumberByCode } from "./patterns";
import { evidencePhoto, photosFor } from "./ScopeViewer";
import { PatternDiagram } from "./PatternDiagram";
import type { ReportGuide } from "./reportGuide";
import { patientSummary } from "./patientSummary";
import { resultAdvice } from "./MatchedAdvice";
import { IssuerMark, IssuerText } from "./ReportIssuer";

type Steps = ReturnType<typeof milestones>;
type Props = { obs: Visit; prev: Visit | null; steps:Steps; qr?:string|null; guide:ReportGuide };
const date = (time:string) => new Date(time).toLocaleDateString("ja-JP");
const name = (code:string) => "No."+patternNumberByCode[code]+" "+shapeNotes[code][0];

export function ThreeVisits({steps}: {steps:Steps}) {
  if (!steps.length) return null;
  return <section aria-label="初回・前回・今回の本数" data-testid="three-visits">
    <div className="sv-steps">
      {steps.map(s=><div key={s.title}><b>{s.title}</b><time>{date(s.time)}</time>
        <strong>{s.value == null ? "―" : s.value+" 本/mm"}</strong></div>)}
    </div>
    <p className="sv-note">各回で見えた範囲の記録です。撮影場所や条件は回ごとに異なることがあります。</p>
  </section>;
}

// 最初のページと詳細は、巻末の図と同じ固定番号を使う。出現順や一致率を番号にしない。
function PatternNumbers({shapes}:{shapes:ReturnType<typeof recordedShapes>}) {
  if (!shapes.length) return null;
  return <div className="rp-numbers" data-testid="pattern-numbers">
    <b>今回の形（全28型）</b>
    <ul>{shapes.map(({code})=><li key={code}>
      <b>No.{patternNumberByCode[code]}</b><span> {shapeNotes[code][0]}</span>
    </li>)}</ul>
  </div>;
}

export function Overview({obs,prev,guide}:Pick<Props,"obs"|"prev"|"guide">) {
  const result=patientSummary(obs,prev,guide);
  return <div data-testid="visit-overview" className="patient-reading">
    <h2 className="r-sec" style={{marginTop:0}}>今回の結果</h2>
    <div data-testid="report-guide" data-level={guide.level}>
      <div className="patient-lead r-keep" role={result.consult ? "alert" : undefined}>
        <p className="r-guide">{result.headline}</p>
        {result.facts.map(line=><p className="r-body" key={line}>{line}</p>)}
        <PatternNumbers shapes={recordedShapes(obs)}/>
      </div>
      <h2 className="r-sec">結果の見方</h2>
      {result.assessment.map((sentence,i)=><p key={i} className="r-body">{sentence}</p>)}
      <div className="patient-next r-keep"><strong>{result.consult?"受診のときに":"次にすること"}</strong><p className="r-body">{result.action}</p></div>
      <ObservationResults obs={obs} prev={prev}/>
    </div>
  </div>;
}

export function Advice({obs,guide}:Pick<Props,"obs"|"guide">) {
  const result=resultAdvice(obs,guide.level==="consult" || obs.referralGiven);
  if(!result)return null;
  return <section className="patient-reading advice-end" data-testid="report-advice">
    <h2 className="r-sec">{result.heading}</h2>
    <div className="patient-hints">
      {result.rows.map(([title,body])=><div key={title} className="r-keep">
        <strong>{title}</strong><p className="r-body">{body}</p>
      </div>)}
    </div>
  </section>;
}

type PageCount = 5 | 7;

function Sheets({obs,prev,steps,qr,guide,total=5}:Props & {total?:PageCount}) {
  const result=patientSummary(obs,prev,guide);
  const source=photosFor(obs);
  const primary=source.find(p=>p.id===primaryImageOf(obs)?.id) ?? source[0];
  const links=prev ? comparison(prev,obs).pairs : [];
  const best=links.find(p=>p.diff!=null) ?? links[0];
  const left=prev ? photosFor(prev)[best?.i ?? Math.max(0,prev.images.findIndex(i=>i.isPrimary))] : null;
  const right=best ? source[best.j] : primary;
  const selected=recordedShapes(obs);
  const second=source.find(p=>p.id!==primary?.id);
  const counted=source.some(p=>p.measurement);
  const hasCount=obs.densityPerMm!=null && Number.isFinite(obs.densityPerMm) && obs.densityPerMm>=0;
  const mast=(page:number,title?:string)=><>
    <div className="digest-head"><IssuerMark issuer={obs.issuer} size={34}/><b>毛細血管観察レポート</b><IssuerText issuer={obs.issuer} compact/><span>{page} / {total}</span></div>
    <div className="digest-id"><span>{obs.subjectName} 様</span><span>{date(obs.observedAt)}　{fingerLabel(obs.finger)}</span></div>
    {page===1 && (obs.issuer?.phone || obs.issuer?.address) && <div className="rp-contact">{obs.issuer.address}　{obs.issuer.phone && "電話 "+obs.issuer.phone}</div>}
    {title && <h1>{title}</h1>}
    {obs.subjectName.includes("（ダミー）") && <b>表示確認用の架空の記録です。</b>}
  </>;
  const image=(p:typeof primary | null,caption:string)=><div>
    <b>{caption}　{p?.title}</b>{p?.zoom && <span className="rp-capture">{p?.zoom}</span>}
    {p?.url ? <CountedImage src={p.url} alt={caption} measurement={p.measurement ?? null}/> : <p>写真の記録なし</p>}
  </div>;
  return <>
    <section className={"digest-page rp-one"+(result.facts.join("").length+result.assessment.join("").length+result.action.length+(obs.summaryNote?.length??0)+(result.count ? 90 : 0)>178 || result.consult || selected.length>3 ? " rp-dense":"")}>
      {mast(1,"今回の観察結果")}
      <div className="sv-summary">
        <strong className={result.consult?"digest-important":undefined}>{result.headline}</strong>
        <p>{result.facts.join("")}</p>
        <PatternNumbers shapes={selected}/>
      </div>
      <h2>結果の見方</h2>
      <p>{result.assessment.join("")}</p>
      {total===7 && result.count && <div className="rp-count-meaning" data-testid="digest-count-meaning">
        <p><b>本数が{result.count.letter}の理由　</b>{result.count.reason}{result.count.neighbor}</p>
        <p><b>この先の見通し　</b>{result.count.change}{result.count.outlook}</p>
      </div>}
      <div className="patient-next"><strong>{result.consult?"受診のときに":"次にすること"}</strong><p>{result.action}</p></div>
      {primary && <div className="digest-main">{image(primary,"観察写真")}</div>}
      {total===5 && <ObservationResults compact obs={obs} prev={prev}/>}
      {obs.summaryNote?.trim() && <p><b>所見のまとめ　</b>{obs.summaryNote.length<=60 ? obs.summaryNote : "所見の全文は詳細版をご覧ください。"}</p>}
    </section>
    <section className={"digest-page rp-two"+((source.length>=3 || steps.length>0) ? " rp-dense":"")}>
      {mast(2,prev?"前回と今回の写真":hasCount?"今回の写真と本数":"今回の写真")}
      {source.length>0 && <div className="digest-pair">
        {prev ? image(left,"前回 "+date(prev.observedAt)) : image(primary,"代表の写真")}
        {prev ? image(right,"今回 "+date(obs.observedAt)) : second && image(second,"別の写真")}
      </div>}
      {prev && <p>{fieldSentence(prev,obs)}</p>}
      {hasCount && !steps.length && <div className="digest-numbers">
        {prev?.densityPerMm!=null && <div>前回の本数<b>{formatDensity(prev.densityPerMm)}</b></div>}
        <div>今回の本数<b>{formatDensity(obs.densityPerMm)}</b></div></div>}
      {steps.length>0 && <ThreeVisits steps={steps}/>}
      {counted && <h2>写真ごとに数えた本数</h2>}
      {source.slice(0,5).map((p,i)=>{
        const m=p.measurement;
        if(!m)return null;
        const g=m.calibrationSource && m.calibrationSource!=="saved" ? geometry(m) : null;
        return <div key={p.id} className="digest-field">
          <div><b>画像{i+1}　{m.count}本 ／ {m.lengthMm.toFixed(2)} mm</b>
            {p.zoom && <span>　{p.zoom}</span>}
            {g?.spacing && <span>　平均間隔 {loopMm(g.spacing.mean)}</span>}
            {g?.width && <span>　折り返しの幅 {loopMm(g.width.mean)}（平均）</span>}
          </div>
        </div>;
      })}
      {source.length>5 && <p>残りの画像は詳細版をご覧ください。</p>}
      {(obs.roomTempC!=null || obs.restMinutes!=null) && <p>{obs.roomTempC!=null && "室温 "+obs.roomTempC+"℃"}　{obs.restMinutes!=null && "安静時間 "+obs.restMinutes+"分"}</p>}
      {hasCount && <ReadingKey obs={obs} compact/>}
      <ResearchMean obs={obs} compact/>
    </section>
    <section className="digest-page rp-three rp-dense">
      {mast(3,selected.length?"写真に写った血管の形":"写真で見る毛細血管")}
      {selected.length>0 ? <p>{focusExplanation(selected)}</p> : <>
        <h2>毛細血管はどの部分？</h2>
        <p>爪の根元では、細い血管が折り返して並んでいます。図のように折り返している部分を一つずつ見ると、どんな形か、何本あるかが分かります。</p>
        <div className="digest-pair">
          <figure><PatternDiagram code="normal" title="折り返しの説明図" className="h-28 w-full"/><figcaption>見方の例です。今回の判定ではありません。</figcaption></figure>
          {primary && image(primary,"今回の写真")}
        </div>
        <p>巻末の参考資料では、毛細血管の形を28種類の図で紹介しています。</p>
      </>}
      {selected.slice(0,3).map(({code,match})=>{
        const p=match ? evidencePhoto(obs,code) : undefined;
        const [,why,symptoms]=shapeNotes[code];
        return <article key={code}>
          <h2>{name(code)}<span>{followLabel(code)}　｜　{match ? match.totalFrames+"枚中"+match.hitFrames+"枚で確認" : "形の記録のみ"}</span></h2>
          <div className="digest-pattern">
            <figure className="rp-numbered-diagram">
              <figcaption>模式図　No.{patternNumberByCode[code]}</figcaption>
              <PatternDiagram code={code} title={name(code)} className="w-full"/>
            </figure>
            {p?.url ? <div className="sv-photo"><CountedImage src={p.url} alt={name(code)} measurement={null}>
              {p.point && <span className="sv-ring" style={{left:p.point.x+"%",top:p.point.y+"%"}}/>}
            </CountedImage></div> : <div className="rp-empty">照合画像の記録なし</div>}
            <div><b>{p?.title}{p?"　":""}見え方の理由</b>{p?.zoom && <small className="rp-capture">{p?.zoom}</small>}<p>{why}</p><p className="rp-check"><b>{code==="elongated"?"血糖との関係":"症状の目安"}　</b>{symptoms}</p></div>
          </div>
        </article>;
      })}
      {selected.length>3 && <p>ほかの{selected.length-3}種類も、巻末の図に「今回」と記しています。</p>}
      <div className="advice-bottom">
        {total===5 && <Advice obs={obs} guide={guide}/>}
        {qr && <div className="digest-foot"><img src={qr} alt="詳細版のQRコード"/><p>詳細版を開く</p></div>}
      </div>
      {total===5 && <IngredientSheet compact/>}
    </section>
    {total===7 && <>
      <section className="digest-page rp-measurements">
        {mast(4,"今回の結果とこれからの見通し")}
        <ObservationResults obs={obs} prev={prev} explain/>
        <Advice obs={obs} guide={guide}/>
      </section>
      <section className="digest-page rp-food">
        {mast(5)}
        <IngredientSheet/>
      </section>
    </>}
    <PatternAppendix obs={obs} digest={total}/>
  </>;
}

type PrintProps = Props & { children:React.ReactNode; initialView:"three"|"full"; firstVisit?:boolean; historyFailed?:boolean; historyPending?:boolean; host?:HTMLElement|null; reviewed?:boolean };
type PrintMode = 3 | PageCount | "full";

// 既存・新規・QR はいずれも、開いた検査のデータから同じ3ページを組み立てる。
export function PrintDigest({children,initialView,host,reviewed=false,...props}:PrintProps) {
  const [full,setFull]=useState(initialView==="full");
  const reader=useRef<HTMLDivElement>(null);
  const jump=(index:number)=>{
    const title=reader.current?.querySelectorAll(".tp-sheet")[index]?.querySelector<HTMLElement>("h1");
    title?.focus({preventScroll:true});
    title?.scrollIntoView({block:"start"});
  };
  const check=useReportSaveCheck();
  const [total,setTotal]=useState<PrintMode|null>(null);
  // Keep the selected print data stable even if the history reconnects while preparing the PDF.
  const [currentOnly,setCurrentOnly]=useState<Props|null>(null);
  const canPrintCurrent=props.historyFailed && !props.historyPending && !props.prev &&
    props.obs.images.every(image=>!!image.url) && (props.obs.patternFrames??[]).every(frame=>!!frame.url);
  const [error,setError]=useState("");
  const dialog=useRef<HTMLDialogElement>(null);
  const root=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if (!total) return;
    const content=total==="full" ? document.getElementById("report-print") : root.current;
    if (!content) {setTotal(null);return;}
    const layout=total==="full"?"large":"digest";
    let stopped=false;
    const images=Array.from(content.querySelectorAll("img"));
    const html=document.documentElement;
    const previous=html.dataset.print;
    const priorTitle=document.title;
    const date=new Date(props.obs.observedAt);
    const stamp=Number.isFinite(date.getTime()) ? new Date(date.getTime()+9*3600000).toISOString().slice(0,16).replace("T","_").replace(/[-:]/g,"") : "";
    const title=["毛細血管観察レポート",stamp,currentOnly?"今回のみ":total==="full"?"全文":total+"P"].filter(Boolean).join("_");
    let timer:number;
    const cleanup=()=>{
      stopped=true;
      if(document.title===title)document.title=priorTitle;
      window.clearTimeout(timer);
      window.removeEventListener("afterprint",done);
      if (html.dataset.print===layout) {
        if(previous && previous!=="digest") html.dataset.print=previous;
        else delete html.dataset.print;
      }
    };
    const done=()=>{
      if(stopped)return;
      cleanup();
      setTotal(null);
      setCurrentOnly(null);
    };
    const fail=(message:string)=>{
      if (stopped)return;
      done();
      setError(message);
      if(dialog.current && !dialog.current.open)dialog.current.showModal();
    };
    timer=window.setTimeout(()=>fail("印刷の準備に時間がかかっています。通信を確認してもう一度お試しください。"),20000);
    // 読み込みに失敗した写真やQRを、空白のまま印刷しない。
    const ready=images.map(async img=>{
      try { await img.decode(); } catch {
        if (!img.complete || !img.naturalWidth) throw new Error("image");
      }
    });
    void Promise.all([document.fonts?.ready,...ready]).then(()=>{
      if (stopped) return;
      window.clearTimeout(timer);
      html.dataset.print=layout;
      window.addEventListener("afterprint",done,{once:true});
      timer=window.setTimeout(done,120000);
      document.title=title;
      try { window.print(); }
      catch { fail("印刷画面を開けませんでした。ブラウザーの設定をご確認ください。"); }
    },()=>fail("写真またはQRコードを読み込めませんでした。レポートを開き直してから印刷してください。"));
    return cleanup;
  },[total,props.obs.observedAt,currentOnly]);

  const choose=(pages:PrintMode,onlyThisVisit=false)=>{
    if(onlyThisVisit ? (!canPrintCurrent || pages!==3) : (props.historyFailed || props.historyPending))return;
    setCurrentOnly(onlyThisVisit ? {obs:props.obs,prev:null,guide:props.guide,steps:props.steps,qr:null} : null);
    dialog.current?.close();
    setError("");
    setTotal(pages);
  };
  const trigger=<button type="button" aria-haspopup="dialog" disabled={total!==null}
    className={"rp-print-trigger"+(host && props.obs.status==="finalized"?" is-primary":"")}
    onClick={()=>{setError("");check.run({
      missing:host && !reviewed?missingItems(props.obs):[],label:"この内容で印刷・PDF保存に進む",
      note:"印刷やPDF保存だけではQRは発行されません。",
      proceed:()=>dialog.current?.showModal()
    });}}>
    {total ? "印刷を準備中…" : "印刷・PDF保存"}
  </button>;
  return <>
    {check.dialog}
    {host ? createPortal(trigger,host) : <div className="no-print mb-3 flex justify-end">{trigger}</div>}
    {typeof document!=="undefined" && createPortal(
      <dialog ref={dialog} className="rp-print-dialog no-print" aria-label="印刷するレポートを選択"
        onClick={e=>{if(e.target===e.currentTarget)dialog.current?.close();}}>
        <div>
          <h2>印刷・PDF保存するレポートを選択</h2>
          <p>PDFにする場合は、次の印刷画面で送信先に「PDFに保存」を選んでください。</p>
          <p>5ページ版と7ページ版は、最後の2ページに28型の解説が付きます。</p>
          {error && <p role="alert">{error}</p>}
          {props.historyFailed && <p role="alert">前回の記録が取得できません。比較を含める場合は、閉じてから履歴を再確認してください。</p>}
          {canPrintCurrent && <button type="button" className="tp-choice" onClick={()=>choose(3,true)}>
            <b>今回の結果だけを印刷・PDF保存</b>
            <span>3ページ。前回比較とQRコードを省き、比較できなかったことを明記します。</span>
          </button>}
          <button type="button" className="tp-choice" disabled={props.historyPending || props.historyFailed} onClick={()=>choose(3)} aria-label="比較版を印刷（A4・3ページ）">
            <b>3ページ　結果とビフォーアフター</b>
            <span>{props.historyFailed?"前回の記録を再確認してください。":props.historyPending?"前回の記録を確認中…":"今回の結果、評価の理由と対策、６項目の比較。初回は次回の記入欄付き。"}</span>
          </button>
          <button type="button" disabled={props.historyPending || props.historyFailed} onClick={()=>choose(5)} aria-label="要約版を印刷（A4・5ページ）">
            <b>5ページ　要約版</b><span>今回の結果、前回との比較、主な形と食品の紹介</span>
          </button>
          <button type="button" disabled={props.historyPending || props.historyFailed} onClick={()=>choose(7)} aria-label="解説版を印刷（A4・7ページ）">
            <b>7ページ　解説版</b><span>写真・動画の観察結果と、食品・料理例を各1ページで紹介</span>
          </button>
          <button type="button" disabled={props.historyPending || props.historyFailed} onClick={()=>choose("full")} aria-label="全文を印刷">
            <b>全文を印刷</b><span>すべての写真や所見を掲載。ページ数は記録の量で変わります。</span>
          </button>
          <button type="button" onClick={()=>dialog.current?.close()}>閉じる</button>
        </div>
      </dialog>,document.body)}
    <nav aria-label="レポートの表示" className="tp-nav no-print">
      {!full && <>
        <button type="button" onClick={()=>jump(0)}>1　結果</button>
        <button type="button" onClick={()=>jump(1)}>2　理由と対策</button>
        <button type="button" onClick={()=>jump(2)}>3　比較</button>
      </>}
      <button type="button" disabled={total!==null} onClick={()=>setFull(v=>!v)}>
        {full?"3ページ版に戻る":"全文を見る"}
      </button>
    </nav>
    {full || total==="full" ? children :
      <div ref={reader} id="scope-reader" data-testid="visit-overview" aria-label="毛細血管観察レポート 3ページ版" role="region">
        <ThreePageReport {...props} screen/>
      </div>}
    {total && total!=="full" && createPortal(<div ref={root} id="scope-digest">{currentOnly?<ThreePageReport {...currentOnly} historyFailed/>:total===3?<ThreePageReport {...props}/>:<Sheets {...props} total={total}/> }</div>,document.body)}
  </>;
}
