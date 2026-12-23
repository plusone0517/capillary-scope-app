import type { ObservationRecord as Visit } from "./api";
import { capillaryPatterns, patternNumberByCode } from "./patterns";
import { PatternDiagram } from "./PatternDiagram";
import { focusExplanation, followLabel, gradeReading, recordedShapes, referenceText, shapeNotes, studyMean } from "./shapeReading";
import { LogoMark } from "./Logo";

export function ReadingKey({obs}:{obs:Visit}) {
  return <div className="rp-key r-keep" data-testid="reading-key">
    <strong>今回の評価と理由</strong>
    <div className="rp-letters">
      {gradeReading(obs).map(row=><div key={row.label}><b>{row.label}　{row.grade}</b>{row.why}</div>)}
    </div>
    <div>A〜Fは形の特徴と本数の区分です。健康状態を表す点数ではありません。</div>
  </div>;
}

export function ResearchMean({obs}:{obs:Visit}) {
  return <div className="rp-mean r-keep" data-testid="study-mean">
    <strong>健康な成人の研究との比較</strong>
    <div><b>研究の平均　約{studyMean.toFixed(1)}本/mm</b>　{referenceText(obs)}</div>
    <div>研究では両手の薬指と小指の計4本を測定しました。今回は指1本の記録です。機器や撮影位置でも本数は変わるため、同じ場所での前回との差を重視します。</div>
    <small>本数の参考資料　インドの健康な成人（20〜60歳）Gorasiya ほか（2022）PMC9595142</small>
  </div>;
}

export function FocusList({obs}:{obs:Visit}) {
  const shapes=recordedShapes(obs).slice(0,3);
  return <div className="rp-focus r-keep" data-testid="shape-focus">
    <strong>今回の主な形　最大3種類</strong>
    <div>{focusExplanation(shapes)}</div>
    <ol>{[0,1,2].map(i=>{
      const item=shapes[i];
      if(!item)return <li key={i} className="rp-empty">{i+1}　追加の記録なし</li>;
      const {code,match}=item;
      return <li key={i}><b>No.{patternNumberByCode[code]}　{shapeNotes[code][0]}</b>
        <span>{match ? match.totalFrames+"枚中"+match.hitFrames+"枚で確認" : "形の記録のみ"}</span><span className="rp-check">{followLabel(code)}</span>
      </li>;
    })}</ol>
  </div>;
}

// 同じ見開きを、画面・QR・通常印刷・A4要約に共用。選択された形だけに印を付ける。
export function PatternAppendix({obs,digest=false}:{obs:Visit;digest?:boolean}) {
  const marked=new Set(obs.patterns);
  return <>{[0,14].map((offset,side)=><section key={offset} className={"rp-sheet"+(digest?" digest-page":"")}
    aria-label={"毛細血管の28型　"+(offset+1)+"〜"+(offset+14)} data-testid="pattern-sheet">
    <div className="digest-head"><LogoMark size={32}/><b>毛細血管の28型</b>
      <span>メディプロ医薬　{digest ? (side+4)+" / 5" : "資料 "+(side+1)+" / 2"}</span></div>
    <div className="rp-title"><b>形の見方　No.{offset+1}〜{offset+14}</b>
      <span>「今回」はこの観察で記録した形です。</span></div>
    <div className="rp-preamble">{side===0 ?
      "爪の根元で見える形をアプリ独自に分類しました。生まれつきの違いや血管の重なり、指の押し方で見え方は変わります。写真だけで原因は決められません。" :
      "睡眠不足や強いストレスは、血管の反応や指先の血流に影響することがあります。特定の形だけから、高血圧や睡眠不足、ストレスの強さは判断できません。"}</div>
    <div className="rp-atlas">
      {capillaryPatterns.slice(offset,offset+14).map(({code})=>{
        const [title,why,next]=shapeNotes[code];
        return <div key={code} className="rp-entry" data-code={code} data-seen={marked.has(code)}>
          <div><PatternDiagram code={code} title={title+"の参考図"}/>
            <b><span>No.{patternNumberByCode[code]}</span>　{title}</b>
            {marked.has(code)&&<em>今回</em>}
          </div>
          <div>{why}</div>
          <div className="rp-check">{next}</div>
        </div>;
      })}
    </div>
    <div className="rp-source">参考資料　{side===0 ?
      "形の個人差　DOI 10.1186/s42358-018-0046-4　　指の圧迫・外傷　Best Pract Res Clin Rheumatol 2023, 101849" :
      "高血圧と本数　PMID 32603698　　睡眠と血管の反応　PMID 19910332　　緊張と指先の血流　PMID 2960272"}</div>
  </section>)}</>;
}
