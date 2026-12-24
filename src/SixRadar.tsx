import type { ObservationRecord as Visit } from "./api";
import { comparison, geometry } from "./fieldReview";
import { sixItems } from "./observationSix";
import { primaryTips } from "./tipCounts";
import "./sixRadar.css";

// 外周は表示用の目盛り。点数・健康の基準・診断には使わない。
// 同じ図上では両回に同じ定規を使い、大きい実測値は目盛りを広げて表示する。
const axes=[
  ["本数／1mm",12,"本"], ["見比べたい形",100,"％"], ["折り返し幅",80,"μm"],
  ["平均の間隔",300,"μm"], ["血流の速さ",.6,"mm/秒"], ["速さのばらつき",20,"％"],
] as const;
function readings(obs:Visit){
  const tips=primaryTips(obs);
  const rows=sixItems(obs);
  const points=rows.map(({id,result})=>{
    if(id==="shape")return tips ? {value:tips.percent,text:tips.rate}:null;
    if(!result || !Number.isFinite(result.value) || result.value<0)return null;
    const text=result.text.replace(/^(1mmに|平均間隔 |平均 |間隔 |ばらつき )/,"");
    return {value:result.value,text};
  });
  return {points,tips};
}

export function radarData(obs:Visit,prev:Visit|null){
  const now=readings(obs);
  const complete=now.points.every(Boolean);
  const current=now.points.filter(Boolean).length;
  let prior:ReturnType<typeof readings>|null=null;
  if(complete && prev && Date.parse(prev.observedAt)<Date.parse(obs.observedAt)){
    const c=comparison(prev,obs);
    const old=readings(prev);
    // 前回を重ねるのは、条件・位置・動画・代表写真がすべて対応したときだけ。
    if(c.densityDelta && c.speedDelta && old.points.every(Boolean) && old.tips && now.tips &&
      !old.tips.skipped && !now.tips.skipped &&
      c.pairs.some(p=>prev.images[p.i]?.id===old.tips!.id && obs.images[p.j]?.id===now.tips!.id) &&
      c.pairs.every(p=>[p.first,p.last].every(m=>m && geometry(m).width?.n===m.count && geometry(m).spacing)))
      prior=old;
  }
  const scales=axes.map(([,limit],i)=>{
    const high=Math.max(now.points[i]?.value??0,prior?.points[i]?.value??0);
    return limit*Math.max(1,Math.ceil(high/limit));
  });
  return {now,prior,scales,complete,show:current>=3};
}

const around=(index:number,radius:number)=>{
  const theta=index*Math.PI/3;
  return {x:207+Math.sin(theta)*radius,y:126-Math.cos(theta)*radius};
};
const xy=(v:{x:number;y:number})=>v.x+","+v.y;
const labels=[[207,14],[289,66],[289,162],[207,229],[125,162],[125,66]] as const;

export function SixRadar({obs,prev}:{obs:Visit;prev:Visit|null}){
  const {now,prior,scales,complete,show}=radarData(obs,prev);
  const tips=now.tips;
  if(!show&&!tips)return null;
  const plot=(data:typeof now,old:boolean)=>{
    const points=data.points.map((v,i)=>v?around(i,v.value/scales[i]*85):null);
    const stroke=old?"#976627":"#11546c";
    const joined=points.every(p=>p!==null);
    return <g data-series={old?"previous":"current"} stroke={stroke} strokeWidth={old?2.3:2.6} strokeLinejoin="round">
      {joined?<polygon points={points.map(xy).join(" ")} strokeDasharray={old?"5 3":undefined}
        fill={old?"none":"#21728d"} fillOpacity=".14"/>:
        points.map((p,i)=>{
          const q=points[(i+1)%6];
          return p&&q?<line key={i} x1={p.x} y1={p.y} x2={q.x} y2={q.y}/>:null;
        })}
      {points.map((p,i)=>p && <circle key={i} data-axis={i} cx={p.x} cy={p.y} r={old?5.5:3.9}
        fill={old?"white":stroke} stroke={old?stroke:"white"} strokeWidth={old?2:1.2}/>)}
    </g>;
  };
  const reading=axes.map(([label],i)=>label+" "+(now.points[i]?.text??"―")).join("、");
  return <section className="ns-radar r-keep" aria-label="６項目の観察結果" data-testid="six-radar">
    {show && <>
      <div className="ns-radar-head"><b>６項目の測定値</b>
        <span>今回</span>{prior&&<span className="ns-previous">前回</span>}
      </div>
      <svg role="img" aria-label={"６項目のレーダーチャート　"+reading} viewBox="0 0 414 254">
        {[1,.75,.5,.25].map(scale=><polygon key={scale} fill={scale===1?"#f2f7f9":"none"}
          stroke={scale===1?"#819ba8":"#b9ccd3"} points={axes.map((_,i)=>xy(around(i,85*scale))).join(" ")}/>)}
        {axes.map(([label,,unit],i)=>{
          const p=around(i,85);
          const [x,y]=labels[i];
          return <g key={label}>
            <title>{label}　外周 {Number(scales[i].toFixed(3))}{unit}</title>
            <line x1={207} y1={126} x2={p.x} y2={p.y} stroke="#adc3cc"/>
            <text x={x} y={y} textAnchor={i%3===0?"middle":i<3?"start":"end"} fill="#19374e" fontSize={14.5}>
              {label}<tspan x={x} dy="18" fill="#105774" fontWeight={700} fontSize="16">{now.points[i]?.text??"―"}</tspan>
            </text>
          </g>;
        })}
        {prior&&plot(prior,true)}
        {plot(now,false)}
      </svg>
    </>}
    {tips&&<div className="ns-tip-result">
      <b>次回も見比べたい形　{tips.text}</b>
      {tips.n>0 && <span>代表写真の{tips.n<=6?tips.numbers.join("・")+"番":"金色の番号"}</span>}
      {!!tips.skipped && <span>形が見える{tips.total}本を集計</span>}
      {prior?.tips&&<span>前回は{prior.tips.text}</span>}
    </div>}
    {show&&<div className="ns-radar-note">各軸は外側ほど値が大きく、面積は健康度を表しません。{!complete&&"記録のある値だけを結んでいます。"}</div>}
    {show&&<details className="no-print"><summary>グラフの目盛りを見る</summary>
      <p>中心は０です。外周の値は項目ごとに異なります。</p>
      <ul>{axes.map(([label,,unit],i)=><li key={label}>{label}　{Number(scales[i].toFixed(3))} {unit}</li>)}</ul>
    </details>}
  </section>;
}
