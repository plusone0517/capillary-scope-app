import { useRef, useState } from "react";
import type { ObservationRecord } from "./api";
import { patternNumberByCode } from "./patterns";
import { hasMeasuredSpeed } from "./observationSix";

type RecordParts=Pick<ObservationRecord,"patterns"|"densityPerMm"|"video"|"flowSpeedMmPerSec"|"calibrationUmPerPx"> &
  Partial<Pick<ObservationRecord,"flowCheck"|"flowSpeedMethod"|"status">>;

// 撮影と数値の確認は別の操作。お渡し前に録画も確認する。過去の記録と下書きはそのまま残す。
export function missingItems(record:RecordParts):string[] {
  const result:string[]=[];
  if(!record.patterns.some(p=>Object.hasOwn(patternNumberByCode,p)))result.push("血管の形");
  if(record.densityPerMm==null || !Number.isFinite(record.densityPerMm) || record.densityPerMm<0)result.push("本数");
  const speed=hasMeasuredSpeed({...record,flowSpeedMethod:record.flowSpeedMethod??null});
  if(record.video && !speed)result.push("血流の速さ");
  // 過去の確定済み記録は、動画を付け直さずに再発行できる。
  if(!record.video && record.status==="draft" && !speed)result.push("動画の計測結果");
  return result;
}

type Request={reviewed?:boolean; label:string; note:string; missing:string[]; proceed:()=>void};

// 下書きはいつでも保存可。お渡し・確定・公開済みの記録の変更は操作ごとに確認。
export function useReportSaveCheck(){
  const [request,setRequest]=useState<Request|null>(null);
  const ref=useRef<HTMLDialogElement>(null);
  const active=useRef(false);
  function run(input:Request){
    if(active.current)return;
    if(!input.missing.length){input.proceed();return;}
    const el=ref.current;
    if(!el)return;
    active.current=true;
    setRequest(input);
    if(el.showModal)el.showModal();
    else el.setAttribute("open","");
  }
  function finish(yes:boolean){
    if(!active.current)return;
    active.current=false;
    const el=ref.current;
    if(el?.open){if(el.close)el.close();else el.removeAttribute("open");}
    setRequest(null);
    if(yes)request?.proceed();
  }
  const dialog=<dialog ref={ref} className="rp-print-dialog no-print" aria-label="未記録の項目を確認"
    onCancel={event=>{event.preventDefault();finish(false);}}>
    {request && <div>
      <h2>お渡し内容の確認</h2>
      {request.reviewed
        ? <p>選択した内容でレポートを確定します。<br/>省く項目　<strong>{request.missing.join("・")}</strong></p>
        : <p>今回は<strong>{request.missing.join("・")}</strong>を含めず、確認できた内容を掲載します。撮影や計測の途中の項目は減点しません。</p>}
      <p>{request.note}</p>
      <button autoFocus type="button" onClick={()=>finish(false)}><b>戻って確認する</b></button>
      <button type="button" onClick={()=>finish(true)}>{request.label}</button>
    </div>}
  </dialog>;
  return {run,dialog};
}
