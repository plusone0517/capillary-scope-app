import type { ItemId } from "./observationSix";

// １本の開きと、同じ範囲・本数での並び方を区別する説明図。本人の測定値ではない。
function Sketch({width,wide}:{width:boolean;wide:boolean}){
  const half=width ? (wide ? 20 : 9) : 5;
  const centers=width ? [52] : wide ? [10,27,77,94] : [10,38,66,94];
  const x=width ? 52-half-2 : centers[1], end=104-x;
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
  return <span className="six-examples" role="img" aria-label={width ?
    "折り返しの幅の例。同じ太さの線で、１本のＵ字の外側から外側までを矢印で示しています。" :
    "血管の分布バランスの例。同じ４本でも、等間隔の並びと中央が広い並びがあります。"}>
    <span><Sketch width={width} wide={false}/>{width?"幅が狭い例":"等間隔の例"}</span>
    <span><Sketch width={width} wide/>{width?"幅が広い例":"偏りの例"}</span>
  </span>;
}
