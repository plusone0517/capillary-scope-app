import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const steps=[
  ["撮影の前に","手を楽に置き、指先が冷えているときは室温になじむまで待ちます。指、室温、安静にした時間を記録します。前回と比べるときは、同じ指と位置かを確認します。"],
  ["写真と形","レンズを強く押しつけず、爪の根元で折り返す先端と両側が見えるようにピントを合わせます。反射やブレが少ない写真を選び、丸印の位置と模式図を見比べます。重なりか枝分かれか迷ったら角度を変えて確認します。"],
  ["本数と目盛り","画像の目盛りを確かめ、手前の列の折り返しを１つにつき１本と数えます。行きと戻りを２本に数えません。隣り合う２か所以上で、重複しない範囲を記録します。倍率や機器が変わったら目盛りを確認し直します。"],
  ["動画と血流速度","指とスコープを固定し、同じ場所を約10秒間録画します。動画のあるレポートで「血流速度を測る」を開き、折り返しを避けて、１本の血管のまっすぐな部分に沿って２点を選びます。背景も動いていたら撮り直します。"],
  ["流れの安定性","動画の前・中・後で同じ場所を追えているか確認します。反射で動きが見えないときは光の角度を調整します。３区間の差は、その動画内での速度のばらつきです。"],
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
