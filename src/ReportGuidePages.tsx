import type { ObservationRecord as Visit } from "./api";
import { capillaryPatterns, patternNumberByCode } from "./patterns";
import { PatternDiagram } from "./PatternDiagram";
import { focusExplanation, followLabel, gradeReading, recordedShapes, referenceText, shapeNotes, studyMean } from "./shapeReading";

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

// アイコンは各説明の根拠を表す。観察の採点・重症度・疾患推定には使用しない。
const categories = {
  medical: { label:"医学的根拠", short:"医学", detail:"医学で知られている特徴" },
  general: { label:"一般的見解", short:"一般", detail:"図の読み方や日常の目安" },
  research: { label:"研究段階", short:"研究", detail:"一部の人を調べた結果" },
} as const;
type Category = keyof typeof categories;
const categoryOrder:Category[] = ["medical","general","research"];

function ReferenceKey({kind,legend=false}:{kind:Category;legend?:boolean}) {
  const {label,short,detail}=categories[kind];
  return <span className="rp-key-icon" data-kind={kind}>
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none"
      stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      {kind==="medical" ? <>
        <path d="M5 3H3v5a5 5 0 0 0 10 0V3h-2M8 13v2a6 6 0 0 0 12 0v-2"/>
        <circle cx="20" cy="10.5" r="2.5"/><path d="M5 2v2m6-2v2"/>
      </> : kind==="general" ? <>
        <path d="M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4Q16 3 12 6Zm0 0v15"/>
        <path d="M5 8q2-.25 4 1m6 0q2-1.25 4-1"/>
      </> : <>
        <path d="M8 3h8m-6 0v7L3.8 19a1.4 1.4 0 0 0 1.2 2h14a1.4 1.4 0 0 0 1.2-2L14 10V3M7 14h10"/>
        <path d="M10 17h.1m3.9 1h.1"/>
      </>}
    </svg>
    <span>{legend?label:short}{legend&&<small>{detail}</small>}</span>
  </span>;
}

// 図の番号は従来と共通。研究の関連は対象を明示し、個人の原因や診断として扱わない。
const referenceNotes:Record<string,[kind:Category,point:string,detail:string]>={
  normal: ["medical","これが爪の根元に見える基本の形です","血液が指先で折り返すため、逆Ｕ字に見えます。行きの線は戻りの線より細いのが普通です。"],
  vessel_hardening: ["general","線の太さから硬さは分かりません","基本の形より線が太く、先端が丸いのが特徴です。太く見えても動脈硬化とは限りません。"],
  microcirculation_onset: ["general","先が細くても、流れが遅いとは限りません","先端で２本の線が近づいています。血流の速さは、動画で血液の動きを見て確かめます。"],
  allergy_prone: ["general","血管の先だけが見えています","小さな弧の下に続く線は、皮膚の厚さや色によって見えにくくなることがあります。"],
  liver_decline: ["general","短く写るのは血管の一部分です","写真で見えるのは皮膚の表面に近い部分です。低い弧でも、実際の血管が短いとは限りません。"],
  sugar_excess: ["research","寝つきとの関連が報告されています","20〜39歳の男性で輪の幅と寝つきに関連がありました。幅だけで睡眠不足は分かりません。"],
  lipid_excess: ["general","輪の根元が横に開いています","No.6は先端が幅広い形です。こちらは片方の線が斜めに伸び、根元の幅が広がっています。"],
  cardiac_decline: ["medical","奥の横線は、血液を集める静脈の網です","縦に並んだ輪の奥に、細い静脈が透けて見えます。健康な人にも見られます。"],
  hormone_imbalance: ["medical","むくみで輪郭がぼやけることがあります","血管の周りに水分がたまると、線と皮膚の境目が見えにくくなります。"],
  tissue_proliferation: ["medical","枝分かれが目立つときは、皮膚にも注目","皮膚筋炎では、多くの枝分かれとともに、指の関節に赤紫色の発疹が出ることがあります。"],
  deformity: ["medical","軽いねじれは健康な人にも見られます","行きと戻りの線が途中で重なっています。ねじれが少しあるだけで病気とは決まりません。"],
  giant: ["medical","特に太い輪は、出血点と合わせて見ます","太く広がった血管と微小出血の組み合わせは、全身性強皮症の早期に見られることがあります。"],
  hemorrhage: ["medical","小さな傷でも赤黒い点ができます","毛細血管から漏れた血液が点状に見えます。爪の周りをぶつけた後にも起こります。"],
  capillary_loss: ["general","指先に治りにくい傷があれば受診を","血管が減ると列に空白ができます。指先の血流が大きく減ると、傷が治りにくくなります。"],
  tortuous: ["medical","緩やかな曲がりは個人差の一つです","緩く曲がった部分があっても、血液がそこで滞っているとは限りません。"],
  congestion: ["general","色の濃さは血流の速さを表しません","赤い線が密に並ぶと、帯のように濃く見えます。血液の動きは動画で確かめます。"],
  renal_decline: ["research","本数から血圧は分かりません","高血圧の一部の人で本数が少ないとの報告があります。血圧は血圧計で確認します。"],
  autoimmune_lupus: ["general","曲がりの大きさと本数を一緒に見ます","No.15よりも大きくうねる形です。曲がりのほかに、本数や太さに違いがあるかも見ます。"],
  inflammation: ["general","爪の周りに痛みや腫れはありますか","爪の周りの皮膚が赤く、腫れて痛むときは、爪周囲炎のことがあります。"],
  anemia: ["general","淡い色だけでは貧血は分かりません","皮膚の色や厚さで線が薄く写ることがあります。貧血の有無は血液検査で確認します。"],
  crossing: ["general","線が交わっても、血管の合流とは限りません","写真では手前と奥の線が重なるため、隣り合う血管が交差して見えることがあります。"],
  dilated_loop: ["medical","輪の両側が根元から太くなっています","血管の拡張は全身性強皮症や皮膚筋炎で見られます。ほかの所見と合わせて判断します。"],
  corkscrew: ["general","細かな曲がりが連続しています","No.15の緩い曲がりに比べ、短い間隔で何度も向きが変わり、らせん状に見えます。"],
  glomerular: ["general","細い線が集まって糸玉のように見えます","No.12では１本の線自体が太くなっています。こちらは細い線が先端で重なった形です。"],
  comma: ["general","片側が短く、読点のように見えます","No.5は弧の両端がほぼ同じ高さです。この形は片側だけが長く伸びています。"],
  branching_neo: ["medical","枝分かれは血管が伸びる過程でも起こります","１本の途中から細い線が分かれています。単に線が重なって見えるNo.21と区別します。"],
  disarray: ["medical","列の乱れと、血管が減った場所を見ます","全身性強皮症では、血管の減少や枝分かれに伴い、輪の向きや間隔が乱れることがあります。"],
  elongated: ["research","見える長さは年齢によっても違います","20〜39歳と40歳以上で輪の長さに差があった研究があります。個人差もあります。"],
};

const sources=[
  ["日本皮膚科学会「全身性強皮症」Q8・10「皮膚筋炎」Q1　／　NHS「Raynaud’s」",
   "形の分類・観察　DOI 10.1186/s42358-018-0046-4　／　寝つきと輪の幅　PMC9200324"],
  ["日本高血圧学会「家庭で血圧を測定しましょう」／ NHS「Nail problems」「Iron deficiency anaemia」",
   "形と配列　DOI 10.1186/s42358-018-0046-4　／　血圧　PMC9815820　／　年齢　PMC9200324"],
] as const;

export function PatternAppendix({obs,digest}:{obs:Visit;digest?:5|7}) {
  const marked=new Set(obs.patterns);
  return <>{[0,14].map((offset,side)=><section key={offset} className={"rp-sheet"+(digest?" digest-page":"")}
    aria-label={"毛細血管の28型　"+(offset+1)+"〜"+(offset+14)} data-testid="pattern-sheet">
    <div className="digest-head"><b>参考資料　毛細血管の28型</b><strong>No.{offset+1}〜{offset+14}</strong>
      <span>{digest ? (digest-1+side)+" / "+digest : (side+1)+" / 2"}</span></div>
    <div className="rp-preamble">{marked.size>0 ? "「今回」は観察で記録した形です。" : "まず図の下の太字をお読みください。"}28型は見え方の独自の分類です。形だけで病気は診断できません。</div>
    <div className="rp-legend" aria-label="説明の根拠">
      {categoryOrder.map(kind=><ReferenceKey key={kind} kind={kind} legend/>)}
    </div>
    <div className="rp-atlas">
      {capillaryPatterns.slice(offset,offset+14).map(({code})=>{
        const title=shapeNotes[code][0];
        const [kind,point,detail]=referenceNotes[code];
        return <div key={code} className="rp-entry" data-code={code} data-seen={marked.has(code)}>
          <div className="rp-shape">
            <PatternDiagram code={code} title={title+"の参考図"} className="rp-drawing"/>
            <b><span>No.{patternNumberByCode[code]}</span>　{title}</b>
            {marked.has(code)&&<em>今回</em>}
            <ReferenceKey kind={kind}/>
          </div>
          <strong className="rp-point">{point}</strong>
          <div className="rp-detail" data-testid="shape-symptom">{detail}</div>
        </div>;
      })}
    </div>
    <div className="rp-context">{side===0 ?
      "寒さや緊張で指の血管が縮み、指が白や紫に変わるのがレイノー現象です。" :
      "指の色の変化や痛みで日常生活に支障があるときは、医療機関にご相談ください。"}</div>
    <div className="rp-source"><b>出典</b><div>{sources[side].map(line=><div key={line}>{line}</div>)}</div></div>
  </section>)}</>;
}
