import type { ObservationRecord as Visit } from "./api";
import { measurements } from "./fieldReview";
import { capillaryPatternByCode } from "./patterns";
import { formatSpeed } from "./compare";
import { readCheck, variation, type FlowCheck } from "./flowSegments";

type Level=1|2|3;
type Row={label:string;level:Level;value:string;status:string;detail:string};
const stages={1:"記録待ち",2:"一部を確認",3:"記録がそろった"} as const;
const legend="1 記録待ち　2 一部を確認　3 必要な記録がそろった";
const positive=(n:unknown): n is number=>typeof n==="number" && Number.isFinite(n) && n>0;

export function flowLevels(flow:Pick<Visit,"flowCheck"|"flowSpeedMethod"|"flowSpeedPxPerSec"|"flowSpeedMmPerSec"|"segmentsPx"|"calibrationUmPerPx">):Row[] {
  const manual=flow.flowSpeedMethod==="manual";
  const check=manual?undefined:readCheck(flow.flowCheck);
  const count=check?.parts.filter(positive).length ?? 0;
  const measured=positive(flow.flowSpeedPxPerSec)||positive(flow.flowSpeedMmPerSec);
  const scale=positive(flow.calibrationUmPerPx)&&positive(flow.flowSpeedMmPerSec);
  const parts=check?.parts ?? flow.segmentsPx;
  const cv=flow.flowSpeedMethod==="auto" && measured ? variation(parts) : null;
  const speed:Row={
    label:"血流速度",
    level:measured && scale && count===3 ? 3 : measured||count ? 2 : 1,
    value:measured ? formatSpeed(flow) : count ? count+"区間で動きを確認" : "速度の確認待ち",
    status:manual && measured ? "手動で計測" : count===3 && measured && scale ? "全3区間で速さを計測（mm/秒）" :
      count>0 ? count+"区間で動きを確認"+(measured&&!scale?"・目盛り未確認":"") : measured ? "区間の記録なし" : "動画の計測待ち",
    detail:manual ? "手動で指定した縞から求めた参考値です。" :
      !check ? measured ? "保存済みの参考値です。区間ごとの記録はありません。" :
      "今回は速さの数値はありません。" :
      count<2 ? "平均を求められる区間がそろっていません。" :
      (count===3 ? "動画の前・中・後の平均です。" : "速度を求められた"+count+"区間の平均です。")+(scale?"":"この数値は画面上の移動量です。")
  };
  const stability:Row={
    label:"流れの安定性",
    level:cv!=null && count===3 ? 3 : cv!=null || count>=2 ? 2 : 1,
    value:cv!=null ? "ばらつき "+cv+"％" : check ? count+" / 3 区間を確認" : "区間ごとに確認",
    status:cv!=null ? (count===3 ? "動画の前・中・後を比較" : "保存した速度から計算") :
      count>=2 ? "区間の一部を確認" : "比較できる区間が不足",
    detail:cv!=null ? "速度のばらつきが小さいほど、動画の中で同じような速さで流れています。" :
      "速度のばらつきを計算できる記録がそろっていません。"
  };
  return [speed,stability];
}

export function measurementLevels(obs:Visit):Row[] {
  const codes=[...new Set(obs.patterns.filter(c=>Object.hasOwn(capillaryPatternByCode,c)))];
  const media=[...obs.images,...(obs.patternFrames??[])];
  const located=codes.filter(code=>obs.patternMatches?.some(m=>m.code===code && !m.partial &&
    (m.confidence==="high"||m.confidence==="medium") && m.location &&
    [m.location.x,m.location.y].every(v=>Number.isFinite(v)&&v>=0&&v<=100) &&
    media.some(i=>i.id===m.imageKey&&i.url))).length;
  const n=codes.length;
  const shape:Row={
    label:"血管の形（28型）",level:!n?1:located===n?3:2,
    value:n?n+"種類を記録":"形の確認待ち",
    status:n ? (located===n ? "全"+n+"種類の位置を確認" : n+"種類中"+located+"種類の位置を確認") : "形の記録待ち",
    detail:n ? located===n ? "写真の丸印と模式図を見比べられます。" :
      "位置の記録がない形も含みます。" :
      "今回は形の分類はありません。"
  };
  const fields=measurements(obs);
  const confirmed=Array.from(fields.values()).filter(m=>m.calibrationSource && m.calibrationSource!=="saved").length;
  const hasDensity=Number.isFinite(obs.densityPerMm)&&obs.densityPerMm!=null&&obs.densityPerMm>=0;
  const pending=obs.images.some(i=>i.tipReading&&i.tipReading.kind!=="unclear"&&!obs.densityFields?.some(f=>f.imageKey===i.id));
  const full=confirmed>=2 && confirmed===fields.size;
  const density:Row={
    label:"血管数",level:full?3:hasDensity||pending?2:1,
    value:hasDensity ? obs.densityPerMm+" 本/mm" : pending ? "先端の候補あり" : "本数の確認待ち",
    status:full ? "目盛りを合わせて"+confirmed+"か所で計測" : hasDensity ? (confirmed===1 ? "1か所で目盛りを確認" : "目盛りや位置の確認待ち") : pending ? "先端の候補を確認" : "本数の記録待ち",
    detail:full ? "写真ごとに幅1mmあたりの本数に直し、平均しました。" :
      hasDensity ? confirmed===1 && fields.size===1 ? "この値は１か所の記録です。" :
      "記録された本数を参考値として表示しています。" :
      pending ? "本数はまだ確定していません。" :
      "今回の本数は記録されていません。"
  };
  return [shape,density,...flowLevels(obs)];
}

function LevelRows({items,previous}:{items:Row[];previous?:Row[]}) {
  return <div className="ml-rows">
    {items.map(({label,level,value,detail,status},i)=><div className="ml-row" data-testid="measurement-row" key={label}>
      <strong>{label}</strong>
      <div className="ml-stage">
        <b>レベル{level}　{stages[level]}</b>
        {previous && previous[i].level!==level && <small>前回　レベル{previous[i].level}（{stages[previous[i].level]}）</small>}
      </div>
      <div className="ml-info"><b>{value}</b><span>{status}。{detail}</span></div>
    </div>)}
  </div>;
}

export function MeasurementLevels({obs,prev,compact=false,research=false}:{obs:Visit;prev?:Visit|null;compact?:boolean;research?:boolean}) {
  const items=measurementLevels(obs);
  const check=readCheck(obs.flowCheck);
  // 画面内の移動量は計測・研究用。お客様の速度欄には実長に換算した値だけを表示する。
  const calibrated=positive(obs.calibrationUmPerPx) && positive(obs.flowSpeedMmPerSec);
  if(!research && !calibrated){
    const parts=check?.parts.filter(positive).length ?? 0;
    items[2]={...items[2],value:"未測定",status:parts ? parts+"区間で動きを確認" : "血液の動き",
      detail:"血流の速さは、血液が1秒間に進む距離で表します。"};
  }
  if(obs.densityPerMm==null && !obs.flowSpeedPxPerSec && !obs.flowSpeedMmPerSec && !check){
    const n=new Set(obs.patterns).size;
    const rows=[
      ["形",n ? n+"種類を記録" : "形の記録なし",n?"写真と図で見比べられます。":"写真で形を見直します。"],
      ["本数","本数の記録なし","写真の幅1mmの中で数えます。"],
      ["血流の速さ","速さの記録なし","動画で血液が進む距離を測ります。"],
      ["流れの変化","速さを測ってから確認","動画の始め・中ごろ・終わりで比べます。"]
    ];
    if(compact)return <section className="ml-compact"><b>今回の記録</b><div>
      {rows.map(([key,value,note])=><div key={key}><strong>{key}</strong><span>{value}</span><small>{note}</small></div>)}
    </div></section>;
    return <section className="ml-report r-keep" data-testid="measurement-levels">
      <h2>今回の記録</h2><div className="ml-rows">
      {rows.map(([key,value,note])=><div className="ml-row" data-testid="measurement-row" key={key}>
        <strong>{key}</strong><div>{value}</div><div>{note}</div>
      </div>)}</div>
    </section>;
  }
  if(compact)return <section className="ml-compact" aria-label="4項目の測定レベル">
    <b>測定レベル　<span>{legend}</span></b>
    <p>写真や動画でどこまで確認できたかを示します。健康状態を表す点数ではありません。</p>
    <div>{items.map(r=><div key={r.label}><strong>{r.label}　レベル{r.level}</strong><span>{r.value.replace("（校正値なし）","")}</span><small>{r.status}</small></div>)}</div>
  </section>;
  return <section className="ml-report r-keep" aria-label="4項目の測定レベル" data-testid="measurement-levels">
    <h2>4項目の測定レベル</h2>
    <p>写真や動画でどこまで確認できたかを示します。健康状態を表す点数ではありません。<br/>{legend}</p>
    <LevelRows items={items} previous={prev && prev.id!==obs.id && obs.patientId && prev.patientId===obs.patientId ? measurementLevels(prev) : undefined}/>
    {check && (research || calibrated) && obs.flowSpeedMethod==="auto" && <Intervals check={check} scale={obs.calibrationUmPerPx}/>}
  </section>;
}

function Intervals({check,scale}:{check:FlowCheck;scale:number|null}){
  const max=Math.max(...check.parts.map(p=>p??0));
  const show=check.parts.filter(positive).length>=2;
  return <div className="ml-parts" aria-label="動画の区間別の速度（参考値）">
    {check.parts.map((part,i)=><div key={i}><b>{["前半","中盤","後半"][i]}</b>
      <span>{part==null ? "再確認" : !show ? "動きを確認" : positive(scale) ?
        (part*scale/1000).toFixed(2)+" mm/秒" : part.toFixed(1)+" ピクセル/秒"}</span>
      {show && part!=null && <i aria-hidden="true" style={{width:100*part/max+"%"}}/>}
    </div>)}
  </div>;
}

export function FlowPreview({check,px,scale,manual}:{check:FlowCheck;px:number|null;scale:number|null;manual:boolean}) {
  const items=flowLevels({flowCheck:check,flowSpeedMethod:manual?"manual":"auto",flowSpeedPxPerSec:px,
    flowSpeedMmPerSec:px && scale ? px*scale/1000 : null,calibrationUmPerPx:scale});
  return <div className="ml-report" aria-live="polite">
    <h3>動画で確認できた範囲</h3>
    <LevelRows items={items}/>
    {!manual&&<Intervals check={check} scale={scale}/>}
  </div>;
}
