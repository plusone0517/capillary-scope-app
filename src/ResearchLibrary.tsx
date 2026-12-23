import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import type {ObservationRecord as Visit} from "./api";
import {sixItems} from "./observationSix";
import {atlas,byId,edition,papers,readingList,searchPapers} from "./literature";

type Entry=typeof atlas[number];
const filters=["ストレス・自律神経",...new Set(papers.map(p=>p.tag).filter(t=>!["ストレス","自律神経"].includes(t)))];
const external={target:"_blank",rel:"noopener noreferrer",referrerPolicy:"no-referrer"} as const;
function Studies({list}:{list:typeof papers}){
  return <ol className="ns-studies">{list.map(p=><li key={p.id}>
    <small>文献 {p.id}　{p.tag}　／　{p.kind}　{p.year}年</small>
    <h3>{p.title}</h3><p>{p.summary}</p>
    <a href={p.url} {...external}>出典を開く ↗</a>
  </li>)}</ol>;
}

function Photo({entry}:{entry:Entry}){
  const {photo,name}=entry;
  const [left,top,width,height]=photo.frame;
  const [x,y,w,h]=photo.spot??[];
  return <span className="ns-clip" style={{transform:"rotate("+photo.rotate+"deg)"}}>
    <span style={{left:left+"%",top:top+"%",width:width+"%",height:height+"%"}}>
      <img alt={name+"の参考写真"} src={import.meta.env.BASE_URL+"guide/"+photo.file} loading="lazy"/>
      {photo.spot && <i style={{left:100*(x-w/2)+"%",top:100*(y-h/2)+"%",width:100*w+"%",height:100*h+"%"}}/>}
    </span>
  </span>;
}
function Gallery({items,select}:{items:Entry[];select:(e:Entry)=>void}){
  return <div className="ns-gallery">{items.map(item=><button key={item.number} onClick={()=>select(item)} type="button">
    <Photo entry={item}/><b>{item.name}</b>
  </button>)}</div>;
}
function Credits(){
  return <p className="ns-credit">参考写真　Borja Gracia Tello, Capillaroscopy.com（<a href="https://creativecommons.org/licenses/by/4.0/" {...external}>CC BY 4.0</a>）。部分拡大・向きの調整・目印の追加。各写真の詳細から原典を開けます。</p>;
}
function Detail({entry:e}:{entry:Entry}){
  return <article className="ns-detail">
    <h3>{e.name}</h3><Photo entry={e}/>
    <a href={e.photo.url} {...external}>{e.photo.title} ↗</a>
    <dl>{[["特徴",e.features],["考えられる背景",e.background],["身体の傾向",e.trend],["生活のヒント",e.tip]].map(([label,text])=>
      <div key={label}><dt>{label}{label==="考えられる背景"&&<small>{e.kind}</small>}</dt><dd>{text}</dd></div>)}</dl>
    <Credits/>
    {e.advice.map(a=><p key={a.url}><a href={a.url} {...external}>{a.title} ↗</a></p>)}
    <h3>関連する文献</h3><Studies list={byId(e.refs)}/>
  </article>;
}
type View="今回の項目"|"文献を探す"|"写真で見る15タイプ";
function Catalog({obs,close}:{obs?:Visit;close:()=>void}){
  const [view,change]=useState<View>(obs?"今回の項目":"文献を探す");
  const [entry,select]=useState<Entry>();
  const [query,search]=useState("");
  const [item,focus]=useState("");
  const [tag,filter]=useState("ストレス・自律神経");
  const dialog=useRef<HTMLDialogElement>(null),body=useRef<HTMLDivElement>(null);
  const oldPosition=useRef(0);
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  useEffect(()=>{
    const el=body.current!;
    el.scrollTop=entry?0:oldPosition.current;
    el.focus({preventScroll:true});
  },[view,entry]);
  const choose=(item:Entry)=>{oldPosition.current=body.current!.scrollTop;select(item)};
  const tabs:View[]=["文献を探す","写真で見る15タイプ"];
  if(obs)tabs.unshift("今回の項目");
  const rows=obs?sixItems(obs).filter(r=>r.result):[];
  const related=readingList(rows.filter(r=>!item||r.id===item).map(r=>r.id),obs?.patterns??[]);
  const results=searchPapers(query,tag);
  return <dialog ref={dialog} className="ns-library no-print" aria-label="研究データ" onCancel={e=>{e.preventDefault();close()}}>
    <header><h2>研究データ</h2><button type="button" onClick={close}>閉じる</button></header>
    <div className="ns-tabs">{tabs.map(t=><button key={t} type="button" aria-pressed={view===t}
      onClick={()=>{oldPosition.current=0;change(t);select(undefined);body.current!.scrollTop=0}}>{t}</button>)}</div>
    <div className="ns-body" ref={body} tabIndex={-1}>
      {entry?<><button className="ns-tool" type="button" onClick={()=>select(undefined)}>一覧に戻る</button><Detail entry={entry}/></>:
      view==="今回の項目"?<>
        {rows.length>0 ? <label>項目で絞り込む　<select aria-label="今回の測定項目" value={item} onChange={e=>focus(e.target.value)}>
          <option value="">今回の全項目</option>
          {rows.map(r=><option key={r.id} value={r.id}>{r.label}</option>)}
        </select></label> : <h3>写真の見比べ方</h3>}
        <p>今回記録した項目に関する参考資料です。研究での数値は、今回の成績や判定基準には使っていません。</p>
        {!!related.photos.length && <><h3>記録した形と見比べる参考写真</h3>
          <Gallery items={related.photos} select={choose}/><Credits/></>}
        <Studies list={related.studies.length?related.studies:byId([1,2,37])}/>
      </>:view==="写真で見る15タイプ"?<>
        <h3>どんな形に見えますか？</h3>
        <p>写真を選ぶと、形の背景や生活のヒントが読めます。観察用の15例で、レポートの28型の番号とは別です。</p>
        <Gallery items={atlas} select={choose}/><Credits/>
      </>:<>
        <div className="ns-search">
          <input type="search" value={query} aria-label="文献を検索" placeholder="血圧、暗算、撮影条件など" onChange={e=>{search(e.target.value);filter("")}}/>
          <select aria-label="テーマ" value={tag} onChange={e=>filter(e.target.value)}>
            <option value="">すべてのテーマ</option>{filters.map(f=><option key={f}>{f}</option>)}
          </select>
        </div>
        {tag==="ストレス・自律神経" && <div className="ns-intro"><h3>緊張すると、指先の流れは変わる？</h3>
          <p>自律神経の一つ、交感神経は皮膚に向かう血管の収縮を調節します。暗算中に流れが遅くなった人たちも、ほぼ変わらなかった人たちもいます。形や速さだけでストレスの強さは判定できません。</p></div>}
        <p role="status">{results.length}件を表示　全{papers.length}件　資料版 {edition}</p>
        {!results.length&&<button type="button" onClick={()=>{search("");filter("")}}>条件をクリア</button>}
        <Studies list={results}/>
      </>}
    </div>
  </dialog>;
}
export function ResearchLibrary({obs}:{obs?:Visit}){
  const [open,set]=useState(false);
  return <><button className="ns-tool no-print" type="button" aria-haspopup="dialog" onClick={()=>set(true)}>研究データ</button>
    {open&&createPortal(<Catalog obs={obs} close={()=>set(false)}/>,document.body)}</>;
}
