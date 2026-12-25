import { useState } from "react";
import type { ObservationRecord as Visit } from "./api";
import { flowHints, readCheck } from "./flowSegments";
import { itemNumber, itemMeaning, type Item } from "./observationSix";
import { ReadingExamples } from "./ReadingExamples";

export type ReviewTarget = "photos" | "video";
const isVideo=(row:Item)=>row.id==="speed" || row.id==="stability";

// Skip is local to one preview. A different visit, changed measurements or new media require a fresh choice.
export function reviewKey(obs:Visit, rows:Item[]){
  return JSON.stringify([obs.id,obs.patientId,obs.status,obs.observedAt,obs.finger,
    obs.images.map(img=>[img.id,img.isPrimary]),obs.video?.storagePath,obs.patterns,
    obs.flagGiant,obs.flagHemorrhage,obs.flagLoss,obs.flagRamified,obs.referralGiven,
    obs.calibrationUmPerPx,obs.flowSpeedMethod,obs.flowCheck,obs.segmentsPx,obs.densityFields,
    rows.map(row=>row.result)]);
}

function videoHint(obs:Visit, missing:Item[]){
  if(!obs.video)return "動画を追加してください。指を固定して1倍で10秒間録画します。";
  const check=readCheck(obs.flowCheck);
  const n=check?.parts.filter(v=>v!=null).length;
  if(check && check.issue!=="ok")return (n===2?"2区間で動きを確認しました。安定性には3区間必要です。":"")+flowHints[check.issue];
  if(missing.some(r=>r.id==="speed") && (obs.flowSpeedPxPerSec??0)>0 && !(Number(obs.calibrationUmPerPx)>0))
    return "動画の目盛りを合わせると、1秒間に進む距離が出ます。";
  if(!missing.some(r=>r.id==="speed"))return "安定性は、動画の前半・中盤・後半を自動計測して比べます。";
  return "保存した動画で血管に沿って2点を選び、血液の動きを確認します。";
}

export function ReportReview({obs, rows, onRetry, onSkip, onExit}:{
  obs:Visit;rows:Item[];onRetry:(target:ReviewTarget)=>void;onSkip:()=>void;onExit:()=>void;
}){
  const [choice,choose]=useState<ReviewTarget>("photos");
  const missing=rows.filter(r=>!r.result);
  const recorded=rows.filter(r=>r.result);
  const photos=missing.filter(r=>!isVideo(r));
  const video=missing.filter(isVideo);
  const both=!!photos.length && !!video.length;
  const target=both ? choice : photos.length ? "photos" : "video";
  const needs=(id:Item["id"])=>photos.some(row=>row.id===id);
  const names=(items:Item[])=>items.map(r=>itemNumber[r.id]+r.label).join("　");
  if(!missing.length)return null;
  const photoHint=obs.images.length===0 ? (obs.video ? "写真を追加するか、保存した動画から静止画を選びます。" : "撮影した写真を追加します。") :
    (needs("shape") ? "写真と図を見比べて形を選びます。" : "")+
    (needs("count") ? "目盛りと血管の先端を確認して本数を記録します。" :
      needs("width") || needs("spacing") ? "目盛りを合わせ、隣り合う先端と両側の輪郭が見える写真で数え直します。" : "");
  const hasMedia=!!(obs.images.length || obs.video);
  const group=(key:ReviewTarget,title:string,items:Item[],hint:string)=>items.length>0 && (
    <label className={"rv-source"+(both && choice===key?" rv-selected":"")}>
      {both && <input type="radio" name="recheck-source" value={key} checked={choice===key}
        aria-label={title+"から確認"} onChange={()=>choose(key)}/>}
      <span><b>{title}　{names(items)}</b><span>{hint}</span></span>
    </label>);
  return <section className="no-print rv-page" data-testid="report-review" aria-labelledby="rv-heading">
    <div className="rv-top"><strong>測定記録を保存済み</strong>
      <button type="button" onClick={onExit}>検査履歴に戻る</button></div>
    <h1 id="rv-heading">レポート作成前の確認</h1>
    <p role="status">確認済み {recorded.length} / 6項目　未確認 {missing.length}項目</p>
    {recorded.length>0 && <p className="rv-recorded">確認済み　{names(recorded)}</p>}
    <details className="rv-meaning">
      <summary>6項目の見方を確認する</summary>
      <p>①・②はA〜Fで評価します。③〜⑥は測定値を表示し、点数は付けません。</p>
      <dl>{rows.map(({id,label,result})=><div key={id}>
        <dt>{itemNumber[id]} {label}</dt>
        <dd>
          <div className="font-bold text-[var(--accent-strong)]">{result
            ? result.text+(result.grade ? "　評価 "+result.grade : "") : "未確認"}</div>
          {itemMeaning[id]}
          {id==="count" && <div>例　6本でC、7本でB、8本以上でA</div>}
          <ReadingExamples id={id}/>
        </dd>
      </div>)}</dl>
    </details>
    <fieldset>
      <legend>{both?"先に確認するものを選んでください":"確認する項目"}</legend>
      {group("photos","写真",photos,photoHint)}
      {group("video","動画",video,videoHint(obs,video))}
    </fieldset>
    <button type="button" className="rv-retry" onClick={()=>onRetry(target)}>
      {target==="photos" ? obs.images.length ? "写真を再読み込みして評価する" : "写真を追加して評価する"
        : obs.video ? "動画を再読み込みして評価する" : "動画を追加して評価する"}
    </button>
    <p>保存後に6項目を再確認します。そろうまで何度でもやり直せます。</p>
    <button type="button" className="rv-skip" onClick={onSkip}>
      {recorded.length ? "確認できた項目だけでレポートを作成" : hasMedia ? "撮影記録だけでレポートを作成" : "基本情報だけでレポートを作成"}
    </button>
    <p>{recorded.length ? "未確認の項目は掲載せず、減点もしません。" : "数値や評価を付けずに作成します。"}この操作では送信も確定もしません。</p>
  </section>;
}
