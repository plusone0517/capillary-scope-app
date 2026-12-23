import type { ObservationRecord as Visit } from "./api";
import { capillaryPatterns, patternNumberByCode } from "./patterns";
import { measurements } from "./fieldReview";
import { PatternDiagram } from "./PatternDiagram";
import { focusExplanation, followLabel, gradeReading, recordedShapes, referenceText, shapeNotes, studyMean } from "./shapeReading";

export function ReadingKey({obs,compact}:{obs:Visit;compact?:boolean}) {
  const rows=gradeReading(obs).filter(r=>r.grade!=="―");
  if(!rows.length)return null;
  return <div className="rp-key r-keep" data-testid="reading-key">
    {!compact && <strong>今回の評価と理由</strong>}
    <div className="rp-letters">
      {rows.map(row=><div key={row.label}><b>{row.label}　{row.grade}</b>{row.why}</div>)}
    </div>
    <div>A〜Fは形の特徴と本数の区分です。健康状態を表す点数ではありません。</div>
  </div>;
}

export function ResearchMean({obs,compact}:{obs:Visit;compact?:boolean}) {
  if(obs.densityPerMm==null || !Number.isFinite(obs.densityPerMm) || obs.densityPerMm<0 || !measurements(obs).size || !["left_ring","right_ring","left_little","right_little"].includes(obs.finger))return null;
  if(compact)return <div className="rp-mean">
    <b>参考　健康な成人の研究平均は約{studyMean.toFixed(1)}本/mm</b>
    <div>{referenceText(obs)} 研究は指4本の平均で、今回と条件が異なります。</div>
    <small>Gorasiya ほか（2022）PMC9595142</small>
  </div>;
  return <div className="rp-mean r-keep" data-testid="study-mean">
    <strong>健康な成人の研究との比較</strong>
    <div><b>研究の平均　約{studyMean.toFixed(1)}本/mm</b>　{referenceText(obs)}</div>
    <div>研究では両手の薬指と小指の計4本を測定しました。今回は指1本の記録です。機器や撮影位置でも本数は変わるため、同じ場所での前回との差を重視します。</div>
    <small>本数の参考資料　インドの健康な成人（20〜60歳）Gorasiya ほか（2022）PMC9595142</small>
  </div>;
}

export function FocusList({obs}:{obs:Visit}) {
  const shapes=recordedShapes(obs).slice(0,3);
  if(!shapes.length)return null;
  return <div className="rp-focus r-keep" data-testid="shape-focus">
    <strong>写真で見るポイント</strong>
    <div>{focusExplanation(shapes)}</div>
    <ol>{shapes.map(({code,match},i)=>{
      return <li key={i}><b>No.{patternNumberByCode[code]}　{shapeNotes[code][0]}</b>
        <span>{match ? match.totalFrames+"枚中"+match.hitFrames+"枚で確認" : "形の記録のみ"}</span><span className="rp-check">{followLabel(code)}</span>
      </li>;
    })}</ol>
  </div>;
}

// アイコンは各説明の根拠を表す。観察の採点・重症度・疾患推定には使用しない。
const categories = {
  medical: { label:"医学的根拠", short:"医学", detail:"体の仕組み・病気との関係" },
  general: { label:"一般的見解", short:"一般", detail:"気づきやすい症状・相談の目安" },
  research: { label:"研究段階", short:"研究", detail:"調査した集団での傾向" },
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
type Note = [kind:Category,text:string,source?:number];
const referenceNotes:Record<string,[Note,Note,Note?]>={
  normal: [
    ["medical","行きと帰りの血管が先でつながる、よく見られる形です。",1],
    ["general","この形でも、冷えると指が白くなり、しびれる人がいます。",18],
  ],
  vessel_hardening: [
    ["medical","曲がりで線が重なります。",2],
    ["general","強い渇きや頻尿は内科へ。",19],
    ["research","２型糖尿病でHbA1cが７％以上の人は、７％未満の人より太めでした。",3],
  ],
  microcirculation_onset: [
    ["medical","血管の傾きで細く見えます。寒さや緊張で血管が縮むこともあります。",18],
    ["general","冷水で指が白や紫になり、しびれたり痛んだりするのがレイノー現象です。",18],
  ],
  allergy_prone: [
    ["medical","血管が皮膚の奥に向かって立つと、手前の先端だけが見えます。",2],
    ["general","痛みや腫れのない指でも見られます。血管が切れた跡とは限りません。"],
  ],
  liver_decline: [
    ["medical","奥に傾くと短く見えます。",10],
    ["general","症状のない人にも見られます。"],
    ["research","若い女性で、飲酒の頻度と血管の長さに関連がありました。",5],
  ],
  sugar_excess: [
    ["medical","２本の線の間が広い形です。",2],
    ["general","寝つきにくい日が続いていますか。"],
    ["research","若い男性で、寝つきと輪の幅に関連がありました。",5],
  ],
  lipid_excess: [
    ["medical","左右の線が外へ広がっています。",2],
    ["general","指先に冷えやしびれもありますか。"],
    ["research","中高年の男性で、喫煙頻度と輪の幅に関連がありました。",5],
  ],
  cardiac_decline: [
    ["medical","奥の静脈が透けて見えます。",1],
    ["general","朝、指の関節が腫れ、こわばって握りにくい日が続くなら受診を。",20],
    ["research","関節リウマチでも見られます。",2],
  ],
  hormone_imbalance: [
    ["medical","皮膚のむくみや光の反射で、血管の境目がぼやけます。",1],
    ["general","爪の周りの赤みや腫れが強まり、押すと痛むときは早めに受診を。",12],
  ],
  tissue_proliferation: [
    ["medical","細い血管が枝のように伸びる変化は、皮膚筋炎でも見られます。",1],
    ["general","指の関節の赤い発疹と階段の上りにくさが重なるときは受診を。",21],
  ],
  deformity: [
    ["medical","行きと戻りの線が重なる形です。",2],
    ["general","症状のない人にも見られます。"],
    ["research","２型糖尿病で腹部肥満のある人に、こうした交差が多いとの報告です。",7],
  ],
  giant: [
    ["medical","全身性強皮症で、細い血管が傷み、輪が大きく広がることがあります。",1],
    ["general","寒いと指が白や紫になる、指のむくみやつっぱりが続くときは受診を。",4],
  ],
  hemorrhage: [
    ["medical","漏れた血液が点に見えます。",1],
    ["general","傷がなくても繰り返すなら受診を。",4],
    ["research","糖尿病の人のうち、網膜症のある人に出血点が多く見られました。",8],
  ],
  capillary_loss: [
    ["medical","血管が減ると列が途切れます。",1],
    ["general","指先の傷が治りにくいなら受診を。",4],
    ["research","糖尿病で網膜症のある人に、血管の見えない部分が多いとの報告です。",8],
  ],
  tortuous: [
    ["medical","ゆるい曲がりは健康な人にもあります。血管の通り道には個人差があります。",1],
    ["general","寒さでしびれるときは、指先が白や紫に変わるかも見てください。",18],
  ],
  congestion: [
    ["medical","赤い線が重なって濃く見えます。色の濃さと流れの速さは別です。",10],
    ["general","寒さで白くなった指に血流が戻ると、赤くなり痛むことがあります。",18],
  ],
  renal_decline: [
    ["medical","血流が見えず間が空きます。",10],
    ["general","症状がなくても家庭血圧を確認。",22],
    ["research","高血圧の人では、血液が流れる毛細血管が少ない傾向がありました。",11],
  ],
  autoimmune_lupus: [
    ["medical","全身性エリテマトーデスという免疫の病気でも強い曲がりが見られます。",1],
    ["general","指の変色と一緒に関節の痛みや発疹が出るときは医師に相談を。",18],
  ],
  inflammation: [
    ["medical","ささくれなどの傷から細菌が入ると、爪の周りに炎症が起きます。",12],
    ["general","赤く腫れて熱を持つ、ズキズキした痛みや膿がある場合は早めに受診を。",12],
  ],
  anemia: [
    ["medical","赤血球の流れや皮膚との色の差で薄く写ります。写真で貧血は測れません。",10],
    ["general","顔色が悪く、だるさや息切れが続く場合は、内科で血液検査を。",23],
  ],
  crossing: [
    ["medical","奥と手前の血管が重なって見えます。別々の血管が合流したとは限りません。",2],
    ["general","痛みやしびれのない人にも見られます。交差は血管の詰まりを示しません。"],
  ],
  dilated_loop: [
    ["medical","輪の両側が広がっています。",1],
    ["general","冷えで指が白くなり、しびれや痛みを繰り返すときは受診を。",18],
    ["research","喫煙者に多いとの報告です。",13],
  ],
  corkscrew: [
    ["medical","血管が何度も曲がり巻いています。",2],
    ["general","赤い発疹に白い皮が重なるときは、皮膚科で相談しましょう。",24],
    ["research","乾癬の人に多いとの報告です。",14],
  ],
  glomerular: [
    ["medical","先端が糸玉のように見えます。",2],
    ["general","爪に小さなくぼみがいくつもあり、爪が浮くときは皮膚科へ。",25],
    ["research","乾癬の人での報告があります。",15],
  ],
  comma: [
    ["medical","皮膚の奥に血管の片側が隠れると、曲がった部分だけが写ります。",2],
    ["general","痛みがなくても見える形です。途中で血管が切れたとは限りません。"],
  ],
  branching_neo: [
    ["medical","周囲に酸素が足りないと、新しい血管が枝のように伸びることがあります。",17],
    ["general","指の皮膚がつっぱる、指がむくんで曲げにくいときは医師に相談を。",4],
  ],
  disarray: [
    ["medical","全身性強皮症では血管が減り、新しい枝が伸びて列が乱れることがあります。",1],
    ["general","指先の治りにくい傷、皮膚の硬さや色の変化がある場合は早めに受診を。",4],
  ],
  elongated: [
    ["medical","根元まで写ると長く見えます。",2],
    ["general","血糖値は健診で確認します。",19],
    ["research","2型糖尿病の方で、血糖値が高めの群は毛細血管が平均して長めでした。",3],
  ],
};

// 図の番号とは別に、出典番号は両ページで共通にする。
const pubmed=(pmid:number)=>"https://pubmed.ncbi.nlm.nih.gov/"+pmid+"/";
const references: Record<number,string> = {
  1:"https://doi.org/10.1186/s42358-018-0046-4",
  2:pubmed(34877857),
  3:pubmed(37424059),
  4:"https://www.nanbyou.or.jp/entry/4026",
  5:"https://doi.org/10.1371/journal.pone.0269661",
  7:pubmed(34150434),
  8:pubmed(40534817),
  10:pubmed(11136289),
  11:pubmed(32603698),
  12:"https://www.gloshospitals.nhs.uk/our-services/services-we-offer/trauma-orthopaedics/hand-clinic/infection-in-the-hand-and-wrist/paronychia-infection-of-the-nail-bed/",
  13:pubmed(30877018),
  14:pubmed(22892767),
  15:"https://www.termedia.pl/Original-paper-r-nEvaluation-of-the-nailfold-skin-capillaroscopic-modifications-of-psoriatic-patients-and-levels-of-the-transforming-growth-factor-and-vascular-endothelial-growth-factor-an-initiative-%2C7%2C17969%2C1%2C1.html",
  17:"https://pmc.ncbi.nlm.nih.gov/articles/PMC3828842/",
  18:"https://www.nhs.uk/conditions/raynauds/",
  19:"https://dmic.jihs.go.jp/general/about-dm/010/010/01.html",
  20:"https://www.nhs.uk/conditions/rheumatoid-arthritis/symptoms/",
  21:"https://www.nanbyou.or.jp/entry/4079",
  22:"https://www.nhs.uk/conditions/high-blood-pressure/",
  23:"https://www.nhs.uk/conditions/iron-deficiency-anaemia/",
  24:"https://www.nhs.uk/conditions/psoriasis/",
  25:"https://qa.dermatol.or.jp/qa38/q21.html",
};
const sources=[
  ["1 形 DOI 10.1186/s42358-018-0046-4　2 観察 34877857　3 血糖 37424059　4 難病情報センター「全身性強皮症」",
   "5 生活習慣 PMC9200324　7 腹部肥満 34150434　8 糖尿病網膜症 40534817　10 血流 11136289　12 NHS 爪周囲炎",
   "18 NHS レイノー現象　19 糖尿病情報センター　20 NHS 関節リウマチ　21 難病情報センター「皮膚筋炎」　８桁はPMID"],
  ["1 形 DOI 10.1186/s42358-018-0046-4　2 観察 34877857　3 血糖 37424059　4 難病情報センター「全身性強皮症」",
   "10 血流 11136289　11 血圧 32603698　12 NHS 爪周囲炎　13 喫煙 30877018　14 乾癬 22892767　15 乾癬 Termedia 17969",
   "17 新生血管 PMC3828842　18 NHS レイノー現象　19 糖尿病情報センター　22〜24 NHS 血圧・貧血・乾癬　25 日本皮膚科学会　８桁はPMID"],
] as const;

export function PatternAppendix({obs,digest}:{obs:Visit;digest?:5|7}) {
  const marked=new Set(obs.patterns);
  return <>{[0,14].map((offset,side)=><section key={offset} className={"rp-sheet"+(digest?" digest-page":"")}
    aria-label={"毛細血管の28型　"+(offset+1)+"〜"+(offset+14)} data-testid="pattern-sheet">
    <div className="digest-head"><b>参考資料　毛細血管の28型　形の理由と気になる症状</b><strong>No.{offset+1}〜{offset+14}</strong>
      <span>{digest ? (digest-1+side)+" / "+digest : (side+1)+" / 2"}</span></div>
    <div className="rp-preamble">{marked.size>0 ? "「今回」は記録した形です。" : ""}28型は独自の分類です。症状は体調を振り返る目安で、形だけで病気は決まりません。</div>
    <div className="rp-legend" aria-label="説明の根拠">
      {categoryOrder.map(kind=><ReferenceKey key={kind} kind={kind} legend/>)}
    </div>
    <div className="rp-atlas">
      {capillaryPatterns.slice(offset,offset+14).map(({code})=>{
        const title=shapeNotes[code][0];
        const notes=referenceNotes[code].filter((note):note is Note=>note!==undefined);
        return <div key={code} className="rp-entry" data-code={code} data-seen={marked.has(code)}>
          <div className="rp-shape">
            <PatternDiagram code={code} title={title+"の参考図"} className="rp-drawing"/>
            <b><span>No.{patternNumberByCode[code]}</span>　{title}</b>
            {marked.has(code)&&<em>今回</em>}
          </div>
          <ul className="rp-detail" data-testid="shape-symptom">
            {notes.map(([kind,text,source])=><li className="rp-point" key={kind}>
              <ReferenceKey kind={kind}/>
              <span>{text.split(/(血糖値|高血圧|寝つき|飲酒の頻度|喫煙頻度|皮膚筋炎|関節リウマチ|腹部肥満|全身性強皮症|全身性エリテマトーデス|乾癬|HbA1c|網膜症|白や紫|しびれ|発疹|息切れ|膿|傷が治りにくい|強い渇き|むくみ|関節の痛み)/).map((part,i)=>i%2?<strong key={i}>{part}</strong>:part)}{source&&<a href={references[source]} target="_blank" rel="noopener noreferrer"
                aria-label={"出典"+source+"を開く"} className="rp-cite">[{source}]</a>}</span>
            </li>)}
          </ul>
        </div>;
      })}
    </div>
    <div className="rp-context">{side===0 ?
      "HbA1cは過去１〜２か月の血糖の目安です。網膜症は、目の奥の細い血管が傷む病気です。" :
      "「研究」は集団で見られた傾向です。指の変色や痛みが続くときは、医療機関にご相談ください。"}</div>
    <div className="rp-source"><b>出典</b><div>{sources[side].map(line=><div key={line}>{line}</div>)}</div></div>
  </section>)}</>;
}
