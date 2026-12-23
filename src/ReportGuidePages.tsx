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

// 巻末資料専用。図は観察時の番号と対応させ、個人への診断・助言とは切り離す。
// 図の見分け方、文献で報告された所見、疾患に伴う症状を区別する。
const referenceNotes:Record<string,[feature:string,label:string,explanation:string]>={
  normal: ["血液が動脈側から入り、先端で折り返して静脈側へ戻る逆Ｕ字の形です。","構造","行きの血管は、戻りの血管より細いのが一般的です。"],
  vessel_hardening: ["基本の形に比べて線が太く、先端で丸く折り返しています。","区別","血管の太さと壁の硬さは別の性質です。硬さはこの写真では測れません。"],
  microcirculation_onset: ["先端に向かって両側の線が近づき、折り返しが細くとがって見えます。","区別","輪の先が細いことと、血液が通る管そのものが細いことは別です。"],
  allergy_prone: ["小さな弧が並び、下へ続く２本の線ははっきり見えません。","背景","皮膚の透けやすさで、血管のどこまで見えるかが変わります。"],
  liver_decline: ["折り返しの頂点から、線が見えなくなる位置までの距離が短い形です。","区別","写真に写った長さは、皮膚の奥まで続く血管の全長とは異なります。"],
  sugar_excess: ["血液が行く側と戻る側が離れ、折り返しが幅の広い弧を描きます。","区別","輪の幅が広くても、１本ずつの血管が太いとは限りません。"],
  lipid_excess: ["輪を作る２本の線のうち、片方が斜めに伸び、根元が横に広がっています。","見分け方","両側がほぼ対称なNo.6に比べ、輪の傾きと左右の開きに差があります。"],
  cardiac_decline: ["縦に並ぶ血管の奥に、横につながった血管の網目が透けて見えます。","構造","皮膚の下で血液を集める細い静脈の網は、健康な人にも見えます。"],
  hormone_imbalance: ["赤い線の周囲がぼやけ、血管と周囲の皮膚との境目が不鮮明です。","背景","周りの組織がむくむと、毛細血管の輪郭が見えにくくなることがあります。"],
  tissue_proliferation: ["１か所から細い枝が何本も伸び、木の枝のように広がります。","関連","皮膚筋炎では、枝分かれや血管の減少に加え、指の関節に赤紫の発疹が出ることがあります。"],
  deformity: ["１つの輪の途中で、行きと戻りの線がねじれて重なっています。","個人差","軽いねじれや交差は、健康な人の毛細血管にも見られます。"],
  giant: ["折り返しの線そのものが、隣の血管よりも著しく太い形です。","関連","著しい拡張と微小出血の組み合わせは、全身性強皮症の早期に見られます。"],
  hemorrhage: ["毛細血管の壁が傷つき、外へ漏れた血液が爪の根元に赤黒い点を作ります。","原因","小さな外傷でも起こります。全身性強皮症では複数の出血点が現れることがあります。"],
  capillary_loss: ["血管の数が減ると、列の一部に折り返しが見えない区間ができます。","症状","全身性強皮症で指先の血流が著しく低下すると、傷が治りにくくなり、潰瘍ができます。"],
  tortuous: ["左右の線が緩やかに曲がりながら、１つの輪を作っています。","個人差","軽い蛇行は健康な人にも見られ、１本ずつ形が違うことがあります。"],
  congestion: ["隣り合う赤い線が太く、密集して帯のように濃く見えます。","区別","色の濃さと血流の速さは別です。血液の動きは動画で観察します。"],
  renal_decline: ["隣り合う輪の間隔が広く、同じ幅に見える本数が少ない列です。","研究","血圧のコントロールが不十分な高血圧の人で、血管密度が低いという報告があります。"],
  autoimmune_lupus: ["左右に大きく向きを変え、長い波のようにうねっています。","個人差","蛇行は健康な人にも見られます。医療では本数や拡張も合わせて評価します。"],
  inflammation: ["血管の線だけでなく、爪を囲む皮膚にも赤みが広がっています。","症状","爪の周りに炎症が起こると、赤みに加えて痛みや腫れが出ることがあります。"],
  anemia: ["赤い線が細く、周りの皮膚との色の差が小さい形です。","背景","皮膚の厚さや色も線の見え方に影響します。写真の濃さから貧血は判定できません。"],
  crossing: ["隣り合う輪の線が重なり、交差して見える部分があります。","見方","平面の写真では、手前と奥の血管が重なります。交点が血管の合流点とは限りません。"],
  dilated_loop: ["行きと戻りの線が、根元から先端までそろって太く見えます。","関連","血管の拡張は、全身性強皮症や皮膚筋炎など複数の病気で報告されています。"],
  corkscrew: ["輪の両側が細かく波打ちながら、先端まで続いています。","見分け方","No.15の緩やかな曲がりと比べ、短い間隔で何度も向きが変わります。"],
  glomerular: ["細い線が先端付近に集まり、小さな糸玉のように丸く見えます。","見分け方","１本の太い線で大きな輪を作るNo.12とは、線の集まり方が違います。"],
  comma: ["片側に曲がった短い線が見え、読点のような形になります。","見分け方","低い弧を描くNo.5に比べ、左右の長さの違いが目立ちます。"],
  branching_neo: ["１本の途中で線が分かれ、複数の細い枝に続いています。","背景","新しい血管が伸びる過程で、枝分かれした複雑な形が現れることがあります。"],
  disarray: ["輪の向き、高さ、隣との間隔がそろわず、列が不規則に見えます。","関連","全身性強皮症では、血管の減少や枝分かれとともに、配列が乱れることがあります。"],
  elongated: ["周囲の輪よりも、折り返しの先端から根元までが長く見えます。","見方","写真で比べられるのは長さです。長さから睡眠時間やストレスの強さは分かりません。"],
};

const referenceSources=[
  ["形・拡張・出血・分枝　ブラジルリウマチ学会の爪郭毛細血管観察指針　DOI 10.1186/s42358-018-0046-4",
   "症状　日本皮膚科学会「全身性強皮症」Q8・Q10「皮膚筋炎」Q1　／　NHS「Raynaud’s」"],
  ["形と配列　DOI 10.1186/s42358-018-0046-4　／　観察条件　DOI 10.25259/IJDVL_514_20",
   "血圧と血管密度　系統的レビュー PMC9815820　／　爪周囲炎　DermNet「Paronychia」"],
] as const;

export function PatternAppendix({obs,digest}:{obs:Visit;digest?:5|7}) {
  const marked=new Set(obs.patterns);
  return <>{[0,14].map((offset,side)=><section key={offset} className={"rp-sheet"+(digest?" digest-page":"")}
    aria-label={"毛細血管の28型　"+(offset+1)+"〜"+(offset+14)} data-testid="pattern-sheet">
    <div className="digest-head"><b>参考資料　毛細血管の28型</b>
      <span>{digest ? (digest-1+side)+" / "+digest : (side+1)+" / 2"}</span></div>
    <div className="rp-title"><b>形の特徴と関連する症状　No.{offset+1}〜{offset+14}</b>
      {marked.size>0 && <span>「今回」は観察で記録した形です。</span>}</div>
    <p className="rp-preamble">28型は見え方を整理した独自の分類です。１つの形だけで病気は診断できません。{side===0
      ? "寒さや緊張で指の血管が縮み、指が白や紫に変わることをレイノー現象といいます。"
      : "血管の密度は、幅１mmに並ぶ血管の本数です。密度から血圧の値は分かりません。"}</p>
    <div className="rp-atlas">
      {capillaryPatterns.slice(offset,offset+14).map(({code})=>{
        const title=shapeNotes[code][0];
        const [feature,label,explanation]=referenceNotes[code];
        return <div key={code} className="rp-entry" data-code={code} data-seen={marked.has(code)}>
          <div><PatternDiagram code={code} title={title+"の参考図"}/>
            <b><span>No.{patternNumberByCode[code]}</span>　{title}</b>
            {marked.has(code)&&<em>今回</em>}
          </div>
          <div><b>特徴　</b>{feature}</div>
          <div className="rp-check" data-testid="shape-symptom"><b>{label}　</b>{explanation}</div>
        </div>;
      })}
    </div>
    <div className="rp-source"><b>出典</b><div>{referenceSources[side].map(line=><div key={line}>{line}</div>)}</div></div>
  </section>)}</>;
}
