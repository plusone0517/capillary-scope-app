import { useRef, useState, type CSSProperties, type PointerEvent } from "react";
import type { ObservationRecord as Visit } from "./api";
import { primaryImageOf, formatSigned } from "./compare";
import { capillaryPatternByCode, patternNumberByCode } from "./patterns";
import { CountedImage } from "./CountedImage";
import { comparison, fieldSentence, geometry, measurements } from "./fieldReview";
import { loopMm } from "./observationSix";
import { zoomLabel } from "./zoomLabel";
import type { DensityMeasurement } from "./densityCount";

type Photo = {
  id: string; url: string; title: string; measurement?: DensityMeasurement; zoom?: string;
  point?: { x: number; y: number } | null; reason?: string;
};
const date = (s:string) => new Date(s).toLocaleDateString("ja-JP");
export function photosFor(obs: Visit): Photo[] {
  const fields = measurements(obs);
  return obs.images.map((i,n)=>({
    id:i.id, url:i.url, title:"画像"+(n+1)+(i.isPrimary ? "（代表）" : ""), measurement:fields.get(i.id),
    zoom: zoomLabel(fields.get(i.id),i.frame),
  }));
}

export function evidencePhoto(obs: Visit, code:string): Photo | undefined {
  if (!obs.patterns.includes(code)) return;
  const match = obs.patternMatches?.find(m=>m.code === code);
  if (!match) return;
  const frame = obs.patternFrames?.find(f=>f.id===match.imageKey);
  const photo = frame ? { id:frame.id, url:frame.url, title:"動画の場面 "+frame.number } :
    photosFor(obs).find(p=>p.id===match.imageKey);
  return photo && {...photo, title:photo.title+(match.partial ? "・一部のみ" : ""), point:match.location, reason:match.reason};
}

const clamp = (v:number,limit:number) => Math.max(-limit, Math.min(v, limit));
const origin = {x:0,y:0};

function Plate({photo, marks}: {photo?:Photo; marks:boolean}) {
  const [error, setError] = useState("");
  if (!photo?.url || error === photo.url) return <span className="sv-empty">{photo ? "画像を表示できません" : "照合写真の記録なし"}</span>;
  return <div className="sv-photo" onErrorCapture={()=>setError(photo.url)}>
    <CountedImage src={photo.url} alt={photo.title} measurement={marks && photo.point == null ? photo.measurement ?? null : null}>
    {marks && photo.point && <span className="sv-ring" data-testid="matched-point"
      style={{left:photo.point.x+"%", top:photo.point.y+"%"}}/>}
    </CountedImage>
  </div>;
}

function Lightbox({photos, labels}: {photos:(Photo|undefined)[]; labels:string[]}) {
  const [zoom,setZoom] = useState(1);
  const [pan,setPan] = useState(origin);
  const [split,setSplit] = useState(50);
  const [wipe,setWipe] = useState(false);
  const [marks,setMarks] = useState(true);
  const drag = useRef<{start:typeof origin; pan:typeof origin; id:number} | null>(null);
  const multiple = photos.length === 2;
  const hasMarks = photos.some(p=>p?.point || p?.measurement);
  const move = (x:number,y:number,z=zoom) => setPan({x:clamp(x,(z-1)*50),y:clamp(y,(z-1)*50)});
  const change = (z:number) => {
    setZoom(z);
    move(pan.x*z/zoom,pan.y*z/zoom,z);
  };
  const onDown = (e:PointerEvent<HTMLDivElement>)=>{
    if (zoom === 1 || !e.isPrimary) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current={start:{x:e.clientX,y:e.clientY},pan,id:e.pointerId};
  };
  const onMove = (e:PointerEvent<HTMLDivElement>)=>{
    const d=drag.current;
    if(!d || d.id!==e.pointerId) return;
    move(d.pan.x+100*(e.clientX-d.start.x)/e.currentTarget.clientWidth,
      d.pan.y+100*(e.clientY-d.start.y)/e.currentTarget.clientHeight);
  };
  const transform = "translate("+pan.x+"%,"+pan.y+"%) scale("+zoom+")";
  return <div className="sv-light" data-testid="scope-viewer" data-zoomed={zoom>1}>
    <div className="sv-tools no-print">
      {multiple && photos.every(p=>p?.url) && <button type="button" aria-pressed={wipe}
        onClick={()=>setWipe(!wipe)}>{wipe ? "左右に並べる" : "スライダーで比較"}</button>}
      <div className="sv-step">
        <button type="button" aria-label="比較画像を縮小" disabled={zoom<=1} onClick={()=>change(zoom-0.5)}>−</button>
        <output aria-label="画面の表示倍率">{zoom.toFixed(1)}倍</output>
        <button type="button" aria-label="比較画像を拡大" disabled={zoom>=5} onClick={()=>change(zoom+0.5)}>＋</button>
      </div>
      {hasMarks && <button type="button" aria-pressed={marks} onClick={()=>setMarks(!marks)}>{marks?"印を隠す":"印を表示"}</button>}
      <button type="button" onClick={()=>{change(1);setSplit(50);setMarks(true);setWipe(false);}}>元に戻す</button>
    </div>
    <div className={"sv-columns"+(multiple?"":" sv-single")}>
      {labels.map((title,i)=><div className="sv-legend" key={i}><b>{title}</b><span>{photos[i]?.title}</span>{photos[i]?.zoom && <small>{photos[i]?.zoom}</small>}</div>)}
    </div>
    <div className={"sv-columns sv-stage"+(wipe?" sv-wipe":"")+(multiple?"":" sv-single")} style={{"--split":split+"%"} as CSSProperties}>
      {photos.map((p,i)=><div className="sv-window" key={i} data-testid="scope-pane"
        style={{touchAction:zoom>1?"none":"pan-y",cursor:zoom>1?"grab":"auto"}}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={()=>drag.current=null}
        onPointerCancel={()=>drag.current=null} onLostPointerCapture={()=>drag.current=null}
        tabIndex={zoom>1?0:-1} role="group" aria-label={labels[i]+"の写真"}
        onKeyDown={e=>{
          if (zoom<=1 || !["ArrowRight","ArrowLeft","ArrowUp","ArrowDown"].includes(e.key)) return;
          e.preventDefault();
          move(pan.x+(e.key==="ArrowRight"?-8:e.key==="ArrowLeft"?8:0), pan.y+(e.key==="ArrowDown"?-8:e.key==="ArrowUp"?8:0));
        }}>
        <div className="sv-move" style={{transform}}><Plate photo={p} marks={marks}/></div>
      </div>)}
      {zoom>1 && <span className="sv-magnification" data-testid="display-zoom">表示 {zoom.toFixed(1)}倍</span>}
      {wipe && <div className="sv-divider no-print"/>}
    </div>
    {wipe && <label className="sv-slider no-print">前回
      <input type="range" aria-label="前回と今回の境目" min="0" max="100" value={split}
        onChange={e=>setSplit(+e.target.value)}/>今回</label>}
    {zoom>1 && <p className="sv-note no-print">画面上の拡大です。撮影時の倍率や測定値は変わりません。写真をドラッグして位置を動かせます。</p>}
    {photos.some(p=>p?.reason) && <div className="sv-columns">
      {photos.map((p,i)=><p className="sv-note" key={i}>{p?.reason}</p>)}
    </div>}
  </div>;
}

export function PhotoDetail({obs}: {obs:Visit}) {
  const [id,setId] = useState("");
  const [opened,setOpened] = useState(false);
  const list = photosFor(obs);
  const photo = list.find(p=>p.id===id) ?? list.find(p=>p.id===primaryImageOf(obs)?.id) ?? list[0];
  if (!photo) return null;
  return <div className="scope-view sv-detail">
    <button type="button" className="no-print" aria-expanded={opened} onClick={()=>setOpened(!opened)}>{opened ? "拡大表示を閉じる" : "写真を拡大して見る"}</button>
    {opened && <>
      {list.length>1 && <div className="sv-tools no-print">{list.map(p=><button type="button" key={p.id} aria-pressed={photo.id===p.id} onClick={()=>setId(p.id)}>{p.title}</button>)}</div>}
      <Lightbox key={photo.id} photos={[photo]} labels={["今回"]}/>
    </>}
  </div>;
}

export function VisitComparison({before:a,after:b}: {before:Visit; after:Visit}) {
  const {pairs} = comparison(a,b);
  const left=photosFor(a), right=photosFor(b);
  const [codes,setCodes]=useState("");
  const [l,setL]=useState(pairs[0]?.i ?? Math.max(0,a.images.findIndex(i=>i.isPrimary)));
  const [r,setR]=useState(pairs[0]?.j ?? Math.max(0,b.images.findIndex(i=>i.isPrimary)));
  if (a.patientId !== b.patientId) return null;
  const patterns = [...new Set([...b.patterns,...a.patterns])].filter(code =>
    capillaryPatternByCode[code] && (evidencePhoto(a,code) || evidencePhoto(b,code)));
  const first = codes ? evidencePhoto(a,codes) : left[l];
  const last = codes ? evidencePhoto(b,codes) : right[r];
  const linked = pairs.find(p=>left[p.i]?.id===first?.id && right[p.j]?.id===last?.id);
  const label = (code:string)=>"No."+patternNumberByCode[code]+" "+capillaryPatternByCode[code]?.name;
  return <section className="scope-view" aria-label="写真を見比べる">
    <p className="sv-lead">{fieldSentence(a,b)}</p>
    {pairs.length>0 && <div className="sv-fields">
      {pairs.map(p=><button type="button" key={p.i} aria-pressed={!codes && l===p.i && r===p.j}
        onClick={()=>{setCodes("");setL(p.i);setR(p.j);}}>
        <span>前回の画像{p.i+1} → 今回の画像{p.j+1}</span>
        {p.first && p.last && <strong>{p.first.densityPerMm} → {p.last.densityPerMm} 本/mm</strong>}
        <span>{p.diff!=null ? "差　"+formatSigned(p.diff,1)+" 本/mm" : p.issue}</span>
      </button>)}
    </div>}
    {!!patterns.length && <div className="sv-tools no-print">
      <button type="button" aria-pressed={!codes} onClick={()=>setCodes("")}>観察写真</button>
      {patterns.map(code=><button key={code} type="button" aria-pressed={codes===code} onClick={()=>setCodes(code)}>{label(code)}</button>)}
    </div>}
    {!codes && (left.length>1 || right.length>1) && <div className="sv-columns no-print">
      {[left,right].map((list,i)=>list.length ? <select aria-label={i?"今回の写真":"前回の写真"} key={i}
        value={i?r:l} onChange={e=>i?setR(+e.target.value):setL(+e.target.value)}>
        {list.map((p,j)=><option key={p.id} value={j}>{p.title}</option>)}
      </select> : <span key={i}/>)}
    </div>}
    {!!codes && <p className="sv-note">{label(codes)}　印は各回の照合位置です。同じ血管かどうかは判定していません。</p>}
    {(first || last) && <>
      <Lightbox key={JSON.stringify([a.id,b.id,l,r,codes,first?.id,last?.id])}
        photos={[first,last]} labels={["前回　"+date(a.observedAt),"今回　"+date(b.observedAt)]}/>
      <p className="sv-note">{linked ? "撮影位置を確認済み" : "撮影位置の一致は未確認"}　写真は枠に合わせて表示しています。{!codes && "番号は写真ごとに数えた順です。"}</p>
    </>}
  </section>;
}

export function FieldGeometry({obs}:{obs:Visit}) {
  const fields=measurements(obs);
  const rows=obs.images.flatMap((img,i)=>{
    const m=fields.get(img.id);
    if(!m || !m.calibrationSource || m.calibrationSource==="saved") return [];
    const {spacing,width,widest,positions}=geometry(m);
    return spacing || width ? [{m,spacing,width,widest,positions,i}] : [];
  });
  if (!rows.length) return null;
  const metric=(s:ReturnType<typeof geometry>["width"])=>s && <>{loopMm(s.mean)}{s.min!==s.max && <small>（{s.min/1000}〜{s.max/1000} mm）</small>}</>;
  return <div className="sv-geometry" data-testid="field-geometry">
    <p className="r-num">写真ごとの血管の分布バランスと折り返しの幅</p>
    <p className="r-small">写真ごとに平均を示します。かっこの中は、最も狭い所から最も広い所までの範囲です。</p>
    {rows.map(({m,spacing,width,widest,positions,i})=><div className="sv-reading" key={i}>
      <b>画像{i+1}</b>
      {spacing && <span>血管の分布バランス（間隔）<strong>{metric(spacing)}</strong></span>}
      {width && <span>折り返しの幅（{width.n}本）<strong>{metric(width)}</strong></span>}
      {spacing && <div className="sv-ruler" role="img" aria-label={"画像"+(i+1)+"の計測線上の先端位置。左から"+positions.map(p=>p.number+"番").join("、")}>
        <div className="sv-track">
          {widest && <div style={{left:widest.start*100+"%",width:(widest.end-widest.start)*100+"%"}}/>}
          {positions.map((p,index)=><span key={p.number} style={{left:p.t*100+"%"}}>
            {positions.length<=16 && <b style={{top:index%2===0 ? -23 : 9}}>{p.number}</b>}
          </span>)}
        </div>
        <small>計測線の始点から終点まで　{m.lengthMm.toFixed(2)} mm</small>
      </div>}
      {widest && <p className="sv-note">図の青い区間（{widest.from}番と{widest.to}番の間）が最も広く、{loopMm(spacing!.max)}でした。</p>}
    </div>)}
  </div>;
}
