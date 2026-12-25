import { itemNumber } from "./observationSix";

type Axis = {id:string; result:{grade?:string}|null};
const axes = [
  ["count","本数"], ["shape","形"], ["width","折り返し幅"],
  ["spacing","間隔"], ["speed","速さ"], ["stability","安定性"]
] as const;
const rings = "FEDCBA";
function point(index:number, level:number) {
  const angle=index*Math.PI/3;
  return {x:180+Math.sin(angle)*level*15,y:134-Math.cos(angle)*level*15};
}
function polygon(levels:number[]) {
  return levels.map((level,i)=>{
    const {x,y}=point(i,level);
    return x+","+y;
  }).join(" ");
}

export function GradeRadar({rows}:{rows:Axis[]}) {
  const data=axes.map(([id,label])=>{
    const result=rows.find(row=>row.id===id)?.result;
    const grade=result?.grade;
    const level=grade?.length===1 ? rings.indexOf(grade)+1 : 0;
    return {label,level,status:level?grade:result?"数値のみ":"記録なし"};
  });
  const graded=data.filter(d=>d.level>0).length;
  const numeric=data.filter(d=>d.status==="数値のみ").length;
  const recorded=graded+numeric;
  if(!recorded)return <p className="tp-muted">今回は６項目の記録がないため、グラフを表示していません。</p>;
  return <div style={{margin:"16px auto",maxWidth:480,color:"#183d55",textAlign:"center"}}>
    <strong>今回の記録　{recorded} / 6項目</strong>
    <div style={{fontSize:16,lineHeight:1.65,marginTop:4}}>
      A〜Fの評価 {graded}項目　数値のみ {numeric}項目　記録なし {6-recorded}項目
    </div>
    {graded>0 && <>
    <svg style={{display:"block",width:"100%"}} viewBox="0 0 360 268" role="img"
      aria-label={data.map(d=>d.label+" "+d.status).join("、")}>
      {[6,5,4,3,2,1].map(n=><polygon key={n} points={polygon(axes.map(()=>n))}
        stroke="#b1c6cb" fill={n%2?"white":"#f1f7f7"}/>)}
      {axes.map(([id],i)=><line key={id} x1="180" y1="134" x2={point(i,6).x} y2={point(i,6).y} stroke="#afc4ca"/>)}
      {data.every(d=>d.level>0)&&<polygon points={polygon(data.map(d=>d.level))}
        fill="#00796e" fillOpacity=".12" stroke="#00796e" strokeWidth="2"/>}
      {rings.split("").map((letter,i)=><text key={letter} x="166" y={138-15*(i+1)}
        textAnchor="middle" fontSize="11" fill="#415867">{letter}</text>)}
      {data.map(({label,status,level},i)=>{
        const {x,y}=point(i,level);
        return <g key={label}>
          {level>0&&<><line x1="180" y1="134" x2={x} y2={y} stroke="#00796e" strokeWidth="3"/>
            <circle cx={x} cy={y} r="5" fill="#00796e" stroke="white" strokeWidth="1.5"/></>}
          <g transform={"translate("+[180,308,308,180,52,52][i]+" "+[15,84,174,245,174,84][i]+")"} textAnchor="middle">
            <text fontSize="15" fill="#183d55">{itemNumber[axes[i][0]]}{label}</text>
            <text y="18" fontSize="15" fontWeight={level?700:400} fill={level?"#00665e":"#536575"}>{status}</text>
          </g>
        </g>;
      })}
    </svg>
    <div>外側ほど高い評価です。最も外側がA、内側がFです。</div>
    </>}
    {numeric>0 && <div>「数値のみ」は測定済みです。評価の点数は付きません。</div>}
    {recorded<6 && <div>「記録なし」は評価の対象外です。</div>}
  </div>;
}
