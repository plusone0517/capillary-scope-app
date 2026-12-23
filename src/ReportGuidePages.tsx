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
  general: { label:"一般的見解", short:"一般", detail:"見え方の理由・確認の目安" },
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
    ["medical","爪の根元では、血液の行きと戻りの道が先端でつながり、逆Ｕ字になります。",1],
    ["general","よく見られる基本の形です。高血糖や高血圧は健診の数値で確認します。"],
  ],
  vessel_hardening: [
    ["medical","高血糖が長く続くと、細い血管が傷つき、血液が流れにくくなります。",16],
    ["research","２型糖尿病でHbA1cが７％以上の群は、７％未満の群より血管が太めでした。",3],
  ],
  microcirculation_onset: [
    ["general","輪の傾きでも先は細く写ります。形だけで冷えが原因とは分かりません。"],
    ["medical","冷えや緊張で血管が縮み、指が白くなるのがレイノー現象です。",4],
  ],
  allergy_prone: [
    ["medical","皮膚に対して血管が垂直に近い角度で立つと、先端だけが見えます。",2],
    ["general","根元が皮膚の奥に隠れているため、血管が途中で切れたように見えます。"],
  ],
  liver_decline: [
    ["medical","血管の傾きで短く見えます。",10],
    ["general","実際は見える部分より長いことも。"],
    ["research","20〜39歳の女性では、飲酒の頻度が高い人ほど輪が短い傾向がありました。",5],
  ],
  sugar_excess: [
    ["general","行きと戻りの線の間隔が広い形です。血管そのものの太さとは別です。"],
    ["research","20〜39歳の男性で、寝つきの良さと輪の幅との関連が報告されています。",5],
  ],
  lipid_excess: [
    ["general","片側が斜めに伸びると根元が開きます。血液中の脂質の量は分かりません。"],
    ["research","40歳以上の男性で、喫煙頻度が高いほど輪の幅が広いとの報告があります。",5],
  ],
  cardiac_decline: [
    ["medical","横線は血液を集める静脈の網です。",1],
    ["general","健康な人でも皮膚を通して見えます。"],
    ["research","関節リウマチの人で、静脈の網が目立つ例も報告されています。",2],
  ],
  hormone_imbalance: [
    ["medical","皮膚がむくむと輪郭がぼやけます。",1],
    ["general","爪の周りに腫れがないか確かめます。"],
    ["research","２型糖尿病や肥満症の人で、体重の変化と、肌と血管の色の差が関連しました。",6],
  ],
  tissue_proliferation: [
    ["medical","細い血管が新たに伸びると枝のように見えます。皮膚筋炎でも見られます。",1],
    ["general","指の関節の赤紫の発疹は皮膚科へ。"],
    ["research","糖尿病の人で枝分かれが多い傾向です。",8],
  ],
  deformity: [
    ["medical","輪の中で２本の線が重なる形です。",2],
    ["general","健康な人にも見られます。"],
    ["research","２型糖尿病で腹部肥満の人に、輪の中の交差が多いという報告があります。",7],
  ],
  giant: [
    ["medical","全身性強皮症では、細い血管が傷み、輪が大きく広がることがあります。",1],
    ["general","小さな出血点があり、冷えると指が白や紫になる場合は医師に相談を。"],
  ],
  hemorrhage: [
    ["medical","血管から漏れた血液が点に見えます。",1],
    ["general","爪の周りの小さな傷でも起こります。"],
    ["research","糖尿病の人で、こうした微小出血が多く見られたとの報告があります。",8],
  ],
  capillary_loss: [
    ["medical","血管が減ると列に空白ができます。",1],
    ["general","血流が途切れて写らない場合もあります。"],
    ["research","糖尿病の人で、毛細血管が見えない部分が多いとの報告があります。",8],
  ],
  tortuous: [
    ["medical","軽い曲がりは健康な人にもあります。",1],
    ["research","家族性高コレステロール血症の子どもで曲がった血管が多く見られました。",9],
    ["general","成人の脂質は血液検査で確認します。"],
  ],
  congestion: [
    ["general","赤い線が密に並ぶと、帯のように濃く見えます。濃さは血流の速さとは別です。"],
    ["medical","寒さで白くなった指に血流が戻ると、一時的に赤くなることもあります。",4],
  ],
  renal_decline: [
    ["medical","血流が途切れると線が見えません。",10],
    ["research","高血圧が続く人で、血が流れる毛細血管の本数が少ないとの報告があります。",11],
    ["general","朝と夜の家庭血圧を記録しましょう。"],
  ],
  autoimmune_lupus: [
    ["medical","免疫の病気の一つ、全身性エリテマトーデスで長く曲がった血管が見られます。",1],
    ["general","指の色の変化に関節痛や発疹が伴うときは、医師に伝えましょう。"],
  ],
  inflammation: [
    ["medical","爪の周りの小さな傷から細菌が入ると、炎症で赤く腫れることがあります。",12],
    ["general","ささくれを引いた後などに、痛みや腫れが増すときは早めに受診を。"],
  ],
  anemia: [
    ["medical","赤血球が少ししか通らないと、線が見えにくくなります。",10],
    ["general","肌の色や厚さでも薄く見えます。貧血が気になる場合は血液検査で確認します。"],
  ],
  crossing: [
    ["general","手前と奥を通る別々の輪が重なると、交差しているように見えます。"],
    ["medical","血液はそれぞれの輪を通ります。交差が見えても血管が合流したとは限りません。",2],
  ],
  dilated_loop: [
    ["medical","組織が酸素不足になると、毛細血管が広がることがあります。",2],
    ["research","喫煙者と非喫煙者を各30人比べた研究で、喫煙者に拡張が多く見られました。",13],
  ],
  corkscrew: [
    ["general","短い間隔で何度も曲がると、らせんのように巻いて見えます。"],
    ["research","皮膚の病気、乾癬（かんせん）の人で巻いた血管が多いとの報告があります。",14],
  ],
  glomerular: [
    ["general","細い線が先端で重なると丸く見えます。１本が太くなるNo.12と区別します。"],
    ["research","乾癬のある人の爪の根元で、糸玉に似た血管を観察した報告があります。",15],
  ],
  comma: [
    ["general","片方が皮膚の奥に隠れると、曲がった部分だけが読点のように見えます。"],
    ["medical","写真で見えるのは赤血球が通る部分です。血管の壁自体は写りません。",10],
  ],
  branching_neo: [
    ["medical","組織が酸素不足になると、新しい血管が枝のように伸びることがあります。",17],
    ["general","指の皮膚が硬くなったり、曲げづらくなったりしたら医師に相談を。"],
  ],
  disarray: [
    ["medical","全身性強皮症では、血管が減って新しい枝が伸び、列が乱れることがあります。",1],
    ["general","指先に治りにくい傷があるときは、早めに医療機関へ相談を。"],
  ],
  elongated: [
    ["medical","爪の根元では血管が皮膚に沿います。",2],
    ["general","奥まで透けると長く写ります。"],
    ["research","２型糖尿病でHbA1cが７％以上の群は、７％未満の群より血管が長めでした。",3],
  ],
};

// 番号は付録の両ページで共通。外部資料へのリンクに閲覧中のレポートのURLを付けない。
const pubmed=(pmid:number)=>"https://pubmed.ncbi.nlm.nih.gov/"+pmid+"/";
const references: Record<number,string> = {
  1:"https://doi.org/10.1186/s42358-018-0046-4",
  2:pubmed(34877857),
  3:pubmed(37424059),
  4:"https://qa.dermatol.or.jp/qa7/s1_q08.html",
  5:"https://doi.org/10.1371/journal.pone.0269661",
  6:pubmed(40490186),
  7:pubmed(34150434),
  8:pubmed(40332561),
  9:pubmed(37146675),
  10:pubmed(11136289),
  11:"https://pmc.ncbi.nlm.nih.gov/articles/PMC9815820/",
  12:"https://www.gloshospitals.nhs.uk/our-services/services-we-offer/trauma-orthopaedics/hand-clinic/infection-in-the-hand-and-wrist/paronychia-infection-of-the-nail-bed/",
  13:pubmed(30877018),
  14:pubmed(22892767),
  15:"https://www.termedia.pl/Original-paper-r-nEvaluation-of-the-nailfold-skin-capillaroscopic-modifications-of-psoriatic-patients-and-levels-of-the-transforming-growth-factor-and-vascular-endothelial-growth-factor-an-initiative-%2C7%2C17969%2C1%2C1.html",
  16:"https://dmic.jihs.go.jp/general/about-dm/060/020/02.html",
  17:"https://pmc.ncbi.nlm.nih.gov/articles/PMC3828842/",
};
const sources=[
  ["1 形・強皮症 DOI 10.1186/s42358-018-0046-4　2 観察 34877857　3 血糖 37424059　4 日本皮膚科学会「全身性強皮症」",
   "5 生活習慣 PMC9200324　6 体重 40490186　7 腹部肥満 34150434　8 糖尿病 40332561",
   "10 血流 11136289　16 糖尿病情報センター「糖尿病の慢性合併症」　末尾の８桁は医学文献番号（PMID）"],
  ["1 形・強皮症 DOI 10.1186/s42358-018-0046-4　2 観察 34877857　3 血糖 37424059　4 日本皮膚科学会「全身性強皮症」",
   "9 脂質 37146675　10 血流 11136289　11 血圧 PMC9815820　12 NHS「Paronychia」",
   "13 喫煙 30877018　14 乾癬 22892767　15 乾癬 Termedia 17969　17 新生血管 PMC3828842　８桁はPMID"],
] as const;

export function PatternAppendix({obs,digest}:{obs:Visit;digest?:5|7}) {
  const marked=new Set(obs.patterns);
  return <>{[0,14].map((offset,side)=><section key={offset} className={"rp-sheet"+(digest?" digest-page":"")}
    aria-label={"毛細血管の28型　"+(offset+1)+"〜"+(offset+14)} data-testid="pattern-sheet">
    <div className="digest-head"><b>参考資料　毛細血管の28型　なぜこの形に見える？</b><strong>No.{offset+1}〜{offset+14}</strong>
      <span>{digest ? (digest-1+side)+" / "+digest : (side+1)+" / 2"}</span></div>
    <div className="rp-preamble">{marked.size>0 ? "「今回」は記録した形です。" : "図の下の説明を読み比べてください。"}28型は独自の分類です。形だけで個人の原因や病気は特定できません。</div>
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
              <span>{text.split(/(高血糖|高血圧|寝つき|飲酒の頻度|喫煙頻度|関節リウマチ|皮膚筋炎|腹部肥満|全身性強皮症|レイノー現象|家族性高コレステロール血症|全身性エリテマトーデス|喫煙者と非喫煙者|乾癬|HbA1c|朝と夜の家庭血圧)/).map((part,i)=>i%2?<strong key={i}>{part}</strong>:part)}{source&&<a href={references[source]} target="_blank" rel="noopener noreferrer"
                aria-label={"出典"+source+"を開く"} className="rp-cite">[{source}]</a>}</span>
            </li>)}
          </ul>
        </div>;
      })}
    </div>
    <div className="rp-context">{side===0 ?
      "HbA1cは過去１〜２か月の血糖の目安です。７％は研究で２つのグループに分けた値です。" :
      "「研究」は似た特徴を調べた結果です。指の変色や痛みが続くときは医療機関にご相談ください。"}</div>
    <div className="rp-source"><b>出典</b><div>{sources[side].map(line=><div key={line}>{line}</div>)}</div></div>
  </section>)}</>;
}
