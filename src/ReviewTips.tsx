import { useRef, useState } from "react";
import { CountedImage } from "./CountedImage";
import { checkedTips, type DensityMeasurement, type TipChoice } from "./densityCount";
import { tipCounts } from "./tipCounts";
import "./tipReview.css";

const choices=[["usual","よく見る形"],["follow","次回も見比べる"],["skip","形が不鮮明"]] as const;

// 代表写真の、すでに本数を確認した番号にだけ印を付ける。途中の選択は確定前に保存しない。
export function ReviewTips({url,measurement:m,save}:{
  url:string; measurement:DensityMeasurement;save:(value:DensityMeasurement)=>void;
}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [draft,setDraft]=useState<(TipChoice|null)[]>([]);
  const initial=checkedTips(m);
  const count=tipCounts(m);
  const completed=draft.length===m.count && draft.every(c=>c!==null);
  const {tipReview:_,...base}=m;
  const next:DensityMeasurement={...base,tipReview:{version:1,
    marks:m.points.map((p,i)=>({...p,choice:draft[i]??"skip"}))}};
  const canSave=completed && !!checkedTips(next);
  const pending=draft.filter(c=>!c).length;
  return <div className="ns-tip-review">
    <button type="button" className="ns-tip-open" onClick={()=>{
      setDraft(m.points.map((_,i)=>initial?.marks[i]?.choice??null));
      dialog.current?.showModal();
    }}>{initial?"１本ずつの記録を確認":"血管の形を１本ずつ確認"}</button>
    {count && <p>次回も見比べる形　{count.text}</p>}
    <dialog ref={dialog} aria-label="代表写真で血管の形を確認" className="ns-tip-dialog">
      <div className="ns-tip-body">
        <h3>代表写真で血管の形を確認</h3>
        <p>同じ血管を何度も数えないよう、代表写真の番号だけを使います。</p>
        <p>先端が丸いＵ字や軽い曲がりは「よく見る形」、はっきりした枝分かれなどは「次回も見比べる」を選びます。「形が不鮮明」は割合から除きます。</p>
        <p>この記録は次回の比較用です。形の判定や受診案内は変わりません。</p>
        <div className="ns-tip-photo">
          <CountedImage src={url} alt="代表写真と血管の番号" measurement={next}/>
        </div>
        {m.points.map((_,i)=><div key={i} className="ns-tip-row" role="group" aria-label={i+1+"番の血管"}>
          <b>{i+1}番</b>
          {choices.map(([key,label])=><button key={key} type="button"
            aria-pressed={draft[i]===key} onClick={()=>setDraft(draft.map((d,j)=>j===i?key:d))}>
            {label}</button>)}
        </div>)}
        {initial&&<button type="button" onClick={()=>{save(base);dialog.current?.close();}}>１本ずつの記録だけを外す</button>}
      </div>
      <div className="ns-tip-actions">
        <span role="status">{!completed?"残り"+pending+"本":!canSave?"本数と位置を数え直してください":
          tipCounts(next)?.text??"全ての番号を集計から除きます"}</span>
        <button type="button" onClick={()=>dialog.current?.close()}>戻る</button>
        <button type="button" disabled={!canSave} onClick={()=>{if(canSave){save(next);dialog.current?.close();}}}>所見に反映</button>
      </div>
    </dialog>
  </div>;
}
