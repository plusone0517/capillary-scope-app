import type { ItemId } from "./observationSix";

// 説明用の模式図。幅の例では線の太さを、間隔の例では折り返しの大きさを固定する。
// 写真上の測定線や本人の測定値を示す図とは区別する。
function Sketch({width,wide}:{width:boolean;wide:boolean}){
  const half=width ? (wide ? 20 : 9) : 7;
  const gap=wide ? 62 : 30;
  const centers=width ? [52] : [52-gap/2,52+gap/2];
  const distance=width ? 2*half+4 : gap;
  const x=52-distance/2, end=52+distance/2;
  const y=width ? 55 : 8;
  const tick=width ? 38 : 19;
  return <svg viewBox="0 0 104 64" aria-hidden="true">
    {centers.map(c=><path key={c}
      d={`M${c-half} ${width?40:56} V${22+half*.65} C${c-half} ${width?0:16} ${c+half} ${width?0:16} ${c+half} ${22+half*.65} V${width?40:56}`}
      stroke="#ae3039" strokeWidth="4" strokeLinecap="round" fill="none"/>)}
    <g stroke="#164d80" fill="#164d80">
      <path d={`M${x} ${tick}V${y} M${end} ${tick}V${y}`} strokeDasharray="2 2" fill="none"/>
      <path d={`M${x} ${y}H${end}`} strokeWidth="1.6"/>
      <path d={`M${x} ${y}l5 -3v6z M${end} ${y}l-5 -3v6z`}/>
    </g>
  </svg>;
}

export function ReadingExamples({id}:{id:ItemId}){
  if(id!=="width" && id!=="spacing")return null;
  const width=id==="width";
  const part=width ? "幅" : "間隔";
  return <span className="six-examples" role="img" aria-label={width ?
    "折り返しの幅の例。同じ太さの線で、１本のＵ字の外側から外側までを矢印で示しています。" :
    "血管の間隔の例。同じ形の血管を２本並べ、先端から隣の先端までを矢印で示しています。"}>
    <span><Sketch width={width} wide={false}/>{part}が狭い例</span>
    <span><Sketch width={width} wide/>{part}が広い例</span>
  </span>;
}
