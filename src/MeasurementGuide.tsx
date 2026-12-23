import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const steps=[
  ["撮影の前に","手を楽に置き、指先が冷えているときは室温になじむまで待ちます。指、室温、安静にした時間を記録します。前回と比べるときは、同じ指と位置かを確認します。"],
  ["写真と形","ガイド撮影は1倍・1倍・2倍・3倍・3倍の順です。手動では倍率を自分で選べます。全自動は開始から2秒後に1枚目を撮ります。次は3秒で位置を合わせ、2秒のカウントで撮ります。強く押さず、血管の折り返しと両側にピントを合わせます。"],
  ["本数と目盛り","画像の目盛りを確かめ、手前の列の折り返しを１つにつき１本と数えます。行きと戻りを２本に数えません。本数は1倍で撮った最初の2枚で、重複しない範囲を確認し、「この結果を記録する」を押します。倍率や機器が変わったら目盛りを確認し直します。"],
  ["動画と血流速度","ガイド撮影と全自動は5枚の後に1倍に戻ります。指とスコープを固定し、「動画を録画する」を押します。動画のあるレポートで「血流速度を測る」を開き、折り返しを避けて、１本の血管のまっすぐな部分に沿って２点を選びます。背景も動いていたら撮り直します。"],
  ["流れの安定性","３区間の差は、動画の中での速さのばらつきです。保存した自動計測は「保存した線を呼び出す」で再解析し、３区間を照合します。撮り直しの検証では、位置・倍率・押し当てる力をそろえ、別の記録として比べます。"],
  ["お渡し前の確認","測定レベルは記録がどこまでそろったかを示します。写真を拡大しても元の測定値は変わりません。生活のヒントは今回の所見とご本人の話が両方当てはまる場合のみ選び、相談の案内があるときはそちらを優先します。"],
];

export function GuideSheet() {
  return <section className="measure-sheet">
    <header><b>Ｎ血流スコープ　／　スタッフ用資料</b><h2 id="measure-guide-title">測り方ガイド</h2></header>
    <ol>{steps.map(([title,body],i)=><li key={title}>
      <span>{String(i+1).padStart(2,"0")}</span><div><h3>{title}</h3><p>{body}</p></div>
    </li>)}</ol>
    <footer>メディプロ医薬　　撮影・計測の操作資料</footer>
  </section>;
}

function GuideDialog({dismiss}:{dismiss:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    document.body.dataset.measureGuide="open";
    return ()=>{dialog.close();delete document.body.dataset.measureGuide;};
  },[]);
  return createPortal(<dialog ref={ref} className="measure-dialog" aria-labelledby="measure-guide-title"
    onCancel={dismiss} onClick={e=>{if(e.target===e.currentTarget)dismiss();}}>
    <div className="guide-buttons"><button type="button" onClick={()=>window.print()}>ガイドだけを印刷</button>
      <button type="button" onClick={dismiss} autoFocus>閉じる</button></div>
    <GuideSheet/>
  </dialog>,document.body);
}

export function MeasurementGuide() {
  const [open,setOpen]=useState(false);
  return <><button type="button" aria-haspopup="dialog" className="open-measure-guide no-print"
    onClick={()=>setOpen(true)}>測り方ガイド</button>
    {open && <GuideDialog dismiss={()=>setOpen(false)}/>}</>;
}
