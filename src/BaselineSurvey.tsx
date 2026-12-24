import {useEffect,useRef,useState} from "react";
import {questions,staffFields,version,notice,type Choices} from "../functions/src/surveySchema";
import {httpsCallable} from "firebase/functions";
import {functions} from "./firebase";
import "./baselineSurvey.css";

type Props={id:string;patientId:string;eligible:boolean;metrics:Record<string,number|null>;done:()=>void};
const send=(data:object)=>httpsCallable(functions,"baselineSurvey",{timeout:20000})(data);
export function BaselineSurvey({id,patientId,eligible,metrics,done}:Props){
 const [page,setPage]=useState(0),[staff,setStaff]=useState<Choices>({}),[answers,setAnswers]=useState<Choices>({});
 const [count,setCount]=useState(""),[watch,setWatch]=useState("");
 const [temp,setTemp]=useState(""),[zoom,setZoom]=useState(""),[research,setResearch]=useState(false);
 const [duplicate,setDuplicate]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[locked,setLocked]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null);
 const requestId=useRef("");
 useEffect(()=>{const d=dialog.current!;d.showModal();return ()=>d.close()},[]);
 useEffect(()=>{dialog.current?.scrollTo?.(0,0);dialog.current?.querySelector("h1")?.focus()},[page]);
 function toggle(key:string,i:number){
   const target=page===0?setStaff:setAnswers;
   target(old=>{
     const next={...old},current=old[key]??[];
     const multi=key==="treatment"&&i!==0&&i!==7;
     const rest=multi?current.filter(v=>v!==0&&v!==7&&v!==i):[];
     const selected=current.includes(i)?rest:[...rest,i];
     if(selected.length)next[key]=selected;else delete next[key];
     return next;
   });
 }
 function finish(){setAnswers({});setResearch(false);setError("");setPage(5)}
 async function save(){
   if(busy||!Object.keys(answers).length)return;
   setBusy(true);setError("");
   try{
     requestId.current ||= crypto.randomUUID();
     await send({action:"save",id,patientId,version,requestId:requestId.current,staff,answers,
       shape:count&&watch?{count:Number(count),watch:Number(watch)}:null,
       research:eligible&&research,metrics,temp:temp===""?null:Number(temp),zoom:zoom===""?null:Number(zoom)});
     finish();
   }catch(e){
     const code=(e as {code?:string}).code;
     if(code==="functions/failed-precondition"){
       setResearch(false);setError("研究同意を確認できません。研究に提供せず保存するか、受付にお伝えください。");
     }else if(code==="functions/already-exists"){
       setDuplicate(true);setLocked(true);setError("すでに回答があります。上書きせずに終了してください。");
     }else{
       setLocked(true);setError("保存の完了を確認できません。再試行できます。終了しても、届いていた回答は残ります。");
     }
   }finally{setBusy(false)}
 }
 const list=page===0?staffFields:page===1?questions.slice(0,4):page===2?questions.slice(4,10):questions.slice(10);
 const values=page===0?staff:answers;
 const canSave=Object.keys(answers).length>0;
 return <dialog className="ns-survey" ref={dialog} aria-labelledby="ns-title" onCancel={e=>e.preventDefault()}>
  <div className="ns-inner">
   <div className="ns-top">N-SCOPE　{page===0?"スタッフ記入":page===5?"回答終了":"任意アンケート　"+page+" / 4"}
    {page<5&&!busy&&<button type="button" onClick={page===0?done:finish}>{locked?"終了する":"回答せずに進む"}</button>}</div>
   <h1 tabIndex={-1} id="ns-title">{["測定条件の確認","今日の体調","普段の生活","測定直前のこと","回答の保存と研究への協力","ご協力ありがとうございました"][page]}</h1>
   {page===0&&<p>分かる範囲で記入し、次の画面でお客様に端末をお渡しください。室温、安静時間、測定した指と日時は観察記録から取得します。</p>}
   {page>0&&page<4&&<p>答えられる項目だけで結構です。もう一度押すと選択を取り消せます。回答しなくても結果を受け取れます。</p>}
   {page<4&&list.map(([key,label,options])=><fieldset key={key}><legend>{label}</legend>
    {options.map((label,i)=><button type="button" key={i} aria-pressed={!!values[key]?.includes(i)} onClick={()=>toggle(key,i)}>{values[key]?.includes(i)?"✓ ":""}{label}</button>)}
   </fieldset>)}
   {page===0&&<form id="ns-staff" onSubmit={e=>{e.preventDefault();setPage(1)}}>
     <label>指先の温度（℃）<input type="number" min="0" max="50" step="0.1" value={temp} onChange={e=>setTemp(e.target.value)}/></label>
     <label>倍率（倍）<input type="number" min="1" max="5000" step="any" value={zoom} onChange={e=>setZoom(e.target.value)}/></label>
     <p>代表写真の同じ範囲で、1本に複数の特徴があっても1回だけ数えてください。未確認なら両方とも空欄にします。</p>
     <label>形を判別できた本数<input type="number" min="1" max="500" required={watch!==""} value={count} onChange={e=>setCount(e.target.value)}/></label>
     <label>そのうち次回も確認したい本数<input type="number" min="0" max={count||500} required={count!==""} value={watch} onChange={e=>setWatch(e.target.value)}/></label>
     <button className="ns-primary">お客様の回答画面へ</button>
   </form>}
   {page===4&&canSave&&<>
    <p>回答した項目は{Object.keys(answers).length}件です。保存を選ぶと、今回の観察に紐づけて体調と測定条件の確認用に保管します。回答はレポートやQRには載りません。</p>
    {eligible?<><p>{notice}</p><label className="ns-check"><input type="checkbox" disabled={busy||locked} checked={research} onChange={e=>setResearch(e.target.checked)}/>今回の回答と測定記録を将来の研究候補として保存することに同意します（任意）</label></>:<p>今回は研究用に提供されません。</p>}
   </>}
   {page===4&&!canSave&&<p>選択した項目はありません。回答を保存せずに終了できます。</p>}
   {error&&<p role="alert">{error}</p>}
   {page>0&&page<5&&<div className="ns-actions">
     {!locked&&<button disabled={busy} onClick={()=>{setPage(page-1);setError("")}}>{page===1?"スタッフに戻す":"戻る"}</button>}
     {page<4?<button className="ns-primary" onClick={()=>setPage(page+1)}>次へ</button>:
       <button className="ns-primary" disabled={busy} onClick={canSave&&!duplicate?save:finish}>{duplicate?"終了する":busy?"保存中…":!canSave?"保存せず終了":locked?"同じ回答で再試行":research?"研究に同意して保存":"研究に提供せず保存"}</button>}
   </div>}
   {page===5&&<><p>スタッフに端末をお返しください。</p><button className="ns-primary" onClick={done}>スタッフ用　結果を確認する</button></>}
  </div>
 </dialog>
}

export function WithdrawSurvey({id,patientId}:Pick<Props,"id"|"patientId">){
 const [message,setMessage]=useState("");
 return <details className="no-print"><summary>アンケートの研究同意を撤回</summary>
 <p>ご本人の希望を確認してください。今回の研究候補を削除します。観察記録と通常の回答は残ります。</p>
 <button type="button" disabled={message==="処理中…"} onClick={async()=>{
   if(!window.confirm("今回のアンケートの研究同意を撤回しますか？"))return;
   setMessage("処理中…");
   try{await send({action:"withdraw",id,patientId});setMessage("今回の回答は研究候補に含まれていません。")}
   catch{setMessage("撤回を確認できません。通信状態を確認して再度お試しください。")}
 }}>撤回を実行する</button><span role="status">{message}</span></details>
}
