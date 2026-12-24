// @vitest-environment jsdom
// レポートの標準の並びと、数えた位置の重ね表示のテスト（実際に描画して確かめる）。
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ObservationRecord } from "./api";
import { normalizeConsent, UNCONFIRMED_CONSENT } from "./consent";
import { consentReportRows } from "./consentText";
import { CountedImage } from "./CountedImage";
import type { DensityMeasurement } from "./densityCount";
import { cleanMatches, matchedFrames, selectedMatches } from "./reportMatches";
import { aggregateCandidates } from "./aiAnalysis";
import { readTips } from "./tipReading";
import { zoomLabel } from "./zoomLabel";
import { adviceOptions, resultAdvice } from "./MatchedAdvice";
import { ReportBody as SavedReport } from "./ReportView";

// The existing tests cover the complete report, including consent and research fields.
function ReportBody(props:React.ComponentProps<typeof SavedReport>){
  return <SavedReport {...props} initialView="full"/>;
}
import { missingItems } from "./ReportSaveCheck";
import { radarData, SixRadar } from "./SixRadar";
import { normalizeMeasurement } from "./densityCount";
import { primaryTips } from "./tipCounts";
import { shapeComments, orderedShapes } from "./shapeComments";
import { capillaryPatterns } from "./patterns";
import { countOutlook, countReason } from "./densityReading";
import { ObservationResults } from "./ObservationResults";
import { summarizeLoopWidths } from "./loopWidth";
import { sixItems, scoreSix, staffSteps, type ScoringRule } from "./observationSix";

afterEach(cleanup);

const measurement: DensityMeasurement = {
  method: "manual_tap",
  points: [
    { x: 0.3, y: 0.3 },
    { x: 0.5, y: 0.32 },
    { x: 0.7, y: 0.35 },
  ],
  line: { start: { x: 0.25, y: 0.2 }, end: { x: 0.75, y: 0.25 } },
  umPerPx: 1.25,
  calibrationSource: "auto_scale",
  imageWidthPx: 1600,
  imageHeightPx: 900,
  lengthMm: 1,
  count: 3,
  densityPerMm: 3,
};

function obs(over: Partial<ObservationRecord> = {}): ObservationRecord {
  const record = obsBase(over);
  // 本番のデータ層と同じく、1枚だけ数えた記録は、代表画像の視野として持たせる。
  if (!("densityFields" in over)) {
    record.densityFields =
      record.densityMeasurement && record.images[0]
        ? [{ imageKey: record.images[0].id, status: "counted", measurement: record.densityMeasurement }]
        : [];
  }
  return record;
}

function linked(over: Partial<ObservationRecord> = {}) {
  return obs({...over, fieldLinks:[{previousId:"o-1", before:"img-1", after:"img-1"}]});
}
function prior(density: number, patterns=["normal","tortuous"]) {
  return obs({ id:"o-1", observedAt:"2026-08-28T01:30:00.000Z", patterns, densityPerMm:density,
    densityMeasurement:{...measurement, count:4, points:[...measurement.points,{x:0.6,y:0.32}],
      densityPerMm:density, lengthMm:4/density} });
}

function obsBase(over: Partial<ObservationRecord> = {}): ObservationRecord {
  return {
    id: "o-2",
    patientId: "p-1",
    reportId: null,
    receiveToken: null,
    subjectName: "確認 太郎",
    subjectId: null,
    observedAt: "2026-11-28T01:30:00.000Z",
    finger: "left_ring",
    roomTempC: 23,
    restMinutes: 15,
    restrictionsOk: true,
    densityPerMm: 3,
    flow: "good",
    color: "bright_red",
    flagGiant: false,
    flagHemorrhage: false,
    flagLoss: false,
    flagRamified: false,
    patterns: ["normal", "tortuous"],
    changeVsPrev: null,
    adviceMemo: "湯船につかる日を増やしてみましょう。",
    referralGiven: false,
    summary: "今回の観察のまとめです。",
    summaryNote: null,
    nextNote: "次回は3か月後を目安にします。",
    status: "draft",
    finalizedAt: null,
    images: [{ id: "img-1", url: "blob:one", isPrimary: true }],
    video: null,
    calibrationUmPerPx: null,
    flowSpeedPxPerSec: null,
    flowSpeedMmPerSec: null,
    flowSpeedMethod: null,
    trialName: null,
    trialGroup: null,
    interventions: [],
    consent: { ...UNCONFIRMED_CONSENT },
    consentRecord: { formVersion: null, recordedAt: null },
    densityMeasurement: measurement,
    customer: null,
    ...over,
  } as ObservationRecord;
}

const headings = () => screen.getAllByRole("heading", { level: 2 }).filter(h=>!h.closest(".ingredient-sheet")).map((h) => h.textContent?.trim());

describe("レポートの標準の並び", () => {
  it("項目がそろっているときは、決まった順に並ぶ", () => {
    const prev = obs({ id: "o-1", observedAt: "2026-08-28T01:30:00.000Z", densityPerMm: 4, densityMeasurement: null });
    render(
      <ReportBody
        obs={obs({ summaryNote: "スタッフが書いたまとめです。" })}
        prev={prev}
        history={[
          { id: "o-1", observedAt: prev.observedAt, value: 4 },
          { id: "o-2", observedAt: "2026-11-28T01:30:00.000Z", value: 3 },
        ]}
      />,
    );
    expect(headings()).toEqual([
      "今回の結果",
      "結果の見方",
      "今回の観察画像",
      "見られた形",
      "所見のまとめ",
      "計測値と所見",
      "本数の推移",
      "前回との比較（ビフォアアフター）",
      "撮影の条件",
      "今回の評価",
      "毛細血管について",
    ]);
  });

  it("記録の無い項目だけを省き、残りの順は変えない", () => {
    render(<ReportBody obs={obs({ adviceMemo: null, nextNote: null })} history={[{ id: "o-2", observedAt: "2026-11-28T01:30:00.000Z", value: 3 }]} />);
    expect(headings()).toEqual([
      "今回の結果",
      "結果の見方",
      "今回の観察画像",
      "見られた形",
      "計測値と所見",
      "撮影の条件",
      "今回の評価",
      "毛細血管について",
    ]);
  });

  it("今回の評価：形の整いと本数を A〜F で出し、前回からの変化を添える", () => {
    const prev = prior(7.2,["normal"]);
    const sameRange = {...measurement, lengthMm:5, count:36, densityPerMm:7.2,
      points:Array.from({length:36},(_,i)=>({x:0.26+i*0.013,y:0.32}))};
    prev.densityFields = [{imageKey:"img-1",status:"counted",measurement:sameRange}];
    render(<ReportBody obs={linked({ densityPerMm: 6.4, patterns: ["sugar_excess"],
      densityMeasurement:{...sameRange,count:32,densityPerMm:6.4,points:sameRange.points.slice(0,32)} })} prev={prev} />);
    const chart = screen.getByTestId("capillary-grade-chart");
    const rows = Array.from(chart.querySelectorAll('[data-testid="site-grade-row"]'));
    expect(rows.map((r) => r.querySelector('[data-testid="site-grade-letter"]')!.textContent)).toEqual(["C", "C"]);
    expect(rows[0]!.textContent).toContain("継続して見たい形が1種");
    expect(rows[0]!.textContent).toContain("前回 A → 今回 C");
    expect(rows[1]!.textContent).toContain("1mmあたり6.4本");
    expect(rows[1]!.textContent).toContain("前回 B → 今回 C");
    // お客様向けには、仮の区切りの注記を出さない（研究用の表示だけ）。
    expect(chart.textContent).not.toContain("仮");
  });

  it("写真・形・測定・撮影条件のあとに評価の根拠をまとめる", () => {
    render(<ReportBody obs={obs({ patterns: ["normal"] })} />);
    const lines = screen.getAllByTestId("grade-basis-line").map((el) => el.textContent ?? "");
    expect(lines).toHaveLength(2);
    const basis=screen.getByTestId("grade-basis");
    for(const t of ["今回の観察画像","見られた形","今回の評価","撮影の条件"]){
      expect(screen.getByRole("heading",{name:t}).compareDocumentPosition(basis)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(lines[0]).toContain("ヘアピン型");
    expect(lines[1]).toContain("7本以上");
  });

  it("研究用の表示のときだけ、本数の区切りが仮のものと出す", () => {
    render(<ReportBody obs={obs({ patterns: ["normal"] })} trialMode />);
    expect(screen.getByTestId("capillary-grade-chart").textContent).toContain("仮のもの");
  });

  it("本数が3本/mm以下の回は、形が正常でも「今の状態を保ちましょう」にしない", () => {
    render(<ReportBody obs={obs({ densityPerMm: 3, patterns: ["normal"] })} />);
    expect(document.body.textContent).not.toContain("今の状態を保ちましょう");
  });

  it("本数は大きく出し、数えた本数・範囲・前回との差（事実だけ）を添える", () => {
    const prev = prior(4);
    render(<ReportBody obs={linked()} prev={prev} />);
    const card = screen.getAllByText("本数（1mmあたり）")[0].closest("div")!;
    expect(card.textContent).toContain("3 本/mm");
    expect(card.textContent).toContain("数えた本数 3本／範囲 1.00 mm");
    expect(card.textContent).toContain("前回 4 本/mm（−1 本）");
    // 良し悪しを言う言葉は出さない。
    expect(document.body.textContent).not.toMatch(/改善|悪化|良くな|悪くな/);
  });

  it("2か所で数えた回は、平均を本数にして、それぞれの値を添える", () => {
    const second: DensityMeasurement = { ...measurement, count: 4, densityPerMm: 4 };
    const two = obs({
      densityPerMm: 3.5,
      images: [
        { id: "img-1", url: "blob:one", isPrimary: true },
        { id: "img-2", url: "blob:two", isPrimary: false },
      ],
      densityFields: [
        { imageKey: "img-1", status: "counted", measurement },
        { imageKey: "img-2", status: "counted", measurement: second },
      ],
    });
    render(<ReportBody obs={two} />);
    const card = screen.getByText("本数（1mmあたり）").closest("div")!;
    expect(card.textContent).toContain("3.5 本/mm");
    expect(card.textContent).toContain("2か所で数えた平均（3、4 本/mm）");
    expect(card.textContent).toContain("画像ごとに3〜4 本/mm");
    expect(card.textContent).toContain("画像2　1.00 mmで4本");
    expect(card.textContent).not.toContain("数えた本数");
    // 観察画像（代表画像）には、その画像で数えた位置を重ねる。
    expect(screen.getByText(/番号の点/)).toBeTruthy();
  });

  it("評価できないとした画像は平均に入れない。代表画像で数えていなければ、位置は重ねない", () => {
    const o = obs({
      densityPerMm: 3,
      images: [
        { id: "img-1", url: "blob:one", isPrimary: true },
        { id: "img-2", url: "blob:two", isPrimary: false },
      ],
      densityFields: [
        { imageKey: "img-1", status: "not_evaluable" },
        { imageKey: "img-2", status: "counted", measurement },
      ],
    });
    render(<ReportBody obs={o} />);
    const card = screen.getByText("本数（1mmあたり）").closest("div")!;
    expect(card.textContent).toContain("3 本/mm");
    expect(card.textContent).toContain("数えた本数 3本／範囲 1.00 mm");
    expect(screen.queryByText(/番号の点/)).toBeNull();
    expect(document.body.textContent).not.toMatch(/μm\/px|ピクセル|校正値/);
  });

  it("消した画像の記録が残っていても、いまある画像のぶんだけで判断する", () => {
    const second: DensityMeasurement = { ...measurement, count: 5, densityPerMm: 5 };
    const o = obs({
      densityPerMm: 3,
      densityFields: [
        { imageKey: "img-1", status: "counted", measurement },
        { imageKey: "img-gone", status: "counted", measurement: second },
      ],
    });
    render(<ReportBody obs={o} />);
    const card = screen.getByText("本数（1mmあたり）").closest("div")!;
    expect(card.textContent).toContain("数えた本数 3本／範囲 1.00 mm");
  });

  it("本数の記録が無い回は形を載せ、空の本数欄や数えた位置を出さない", () => {
    render(<ReportBody obs={obs({ densityPerMm: null, densityMeasurement: null })} />);
    const visible=screen.getByTestId("six-results");
    expect(visible.querySelector('[data-item="shape"]')).toBeTruthy();
    expect(visible.querySelector('[data-item="count"]')).toBeNull();
    expect(visible.textContent).not.toMatch(/総合評価|記録なし|0点/);
    expect(screen.queryByText(/番号の点/)).toBeNull();
  });

  it("手で書き換えた本数と数えた記録が食い違うときは、数えた位置を出さない", () => {
    render(<ReportBody obs={obs({ densityPerMm: 8 })} />);
    expect(screen.queryByText(/番号の点/)).toBeNull();
    expect(screen.queryByText(/数えた本数/)).toBeNull();
  });

  it("形は平易な説明に正式名称と番号を添える", () => {
    render(<ReportBody obs={obs()} />);
    const names = screen.getAllByRole("heading", { level: 3 }).filter(h=>!h.closest(".ingredient-sheet")).map((h) => h.textContent);
    expect(names[0]).toBe("No.15 ゆるやかな曲がり（蛇行）");
    expect(names[1]).toBe("No.1 まっすぐな折り返し（正常）");
  });

  it("臨床フラグがあるときは、受診案内が先頭の「今回の結果」に出る", () => {
    render(<ReportBody obs={obs({ patterns: ["tortuous", "hemorrhage"], flagHemorrhage: true })} />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("医療機関への受診をおすすめします");
    expect(alert.textContent).toContain("微小出血");
    expect(alert.textContent).toContain("このレポートをお持ち");
    expect(screen.getByTestId("shape-tip").textContent).toContain("医療機関");
    expect(headings().slice(0,3)).toEqual(["今回の結果","結果の見方","今回の観察画像"]);
    expect(headings().at(-1)).toBe("受診に向けて");
    expect(screen.getByTestId("report-advice").textContent).not.toContain("麺類");
    expect(headings().filter(h=>h==="今回の結果")).toHaveLength(1);
    const second = screen.getAllByRole("heading", { level: 2 })[1]!;
    expect(alert.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("目盛りの合わせ方は研究用の撮影条件にだけ出す", () => {
    const {rerender}=render(<ReportBody obs={obs()} />);
    expect(document.body.textContent).not.toContain("μm/px");
    rerender(<ReportBody obs={obs()} trialMode/>);
    expect(screen.getByText("自動で読み取り（1.25 μm/px）")).toBeTruthy();
  });
});

describe("レポートの書き方（結論から読める）", () => {
  it("後半に、毛細血管についての短い説明を出す（確かめた数字だけ）", () => {
    render(<ReportBody obs={obs()} />);
    const intro = screen.getByTestId("capillary-intro").textContent ?? "";
    expect(intro).toContain("酸素や栄養");
    expect(intro).toContain("爪の根元");
    // 「10万km・地球2周半」（約100年前の試算）、「9,000〜19,000km」（元の論文に数字が無い）、
    // 「血管全体の何%」（資料ごとに数字が違い、出典が示されていない）は書かない。
    expect(intro).not.toMatch(/10万|地球|99|9,000|19,000|%|％|km/);
  });

  it("結果を先に、見た目と生活のヒントを平易な言葉で書く", () => {
    render(<ReportBody obs={obs({ patterns: ["tortuous", "elongated", "disarray"], densityPerMm: null, densityMeasurement: null })} />);
    const guide = screen.getByTestId("report-guide");
    expect(guide.getAttribute("data-level")).toBe("watch");
    expect(guide.getAttribute("role")).toBeNull();
    expect(guide.textContent).toContain("ゆるやかに曲がっている血管");
    expect(guide.textContent).toContain("3種類");
    expect(guide.textContent).toContain("血糖値が高めのグループ");
    expect(guide.textContent).not.toContain("本数と血流の速さの記録がありません");
    expect(screen.queryByTestId("report-advice")).toBeNull();
    expect(document.body.textContent).not.toContain("湯船につかる");
    expect(document.body.textContent).not.toContain("次回は3か月後");
    const shapes = screen.getByRole("heading", { level: 2, name: "見られた形" });
    const conditions = screen.getByRole("heading", { level: 2, name: "撮影の条件" });
    expect(guide.compareDocumentPosition(shapes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(guide.compareDocumentPosition(conditions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: "次回について" })).toBeNull();
  });

  it("前回があるときは、本数の差を事実として書く", () => {
    const prev = prior(4);
    render(<ReportBody obs={linked()} prev={prev} />);
    expect(screen.getByTestId("report-guide").textContent).toContain(
      "1mmあたりの本数は前回の4本から1本減りました。",
    );
  });

  it("一般向けは見えた形と実行しやすい生活のヒントを示し、型名から臓器の状態を推測しない",()=>{
    render(<ReportBody obs={obs({patterns:["tortuous","liver_decline"],adviceMemo:null})}/>);
    expect(screen.queryByTestId("report-advice")).toBeNull();
    expect(document.body.textContent).not.toMatch(/150人|68人|詳細確認|カフェインを控え/);
    expect(screen.getAllByTestId("shape-symptom")).toHaveLength(28);
    expect(screen.queryByTestId("shape-view")).toBeNull();
    expect(document.body.textContent).not.toContain("肝臓に負担がかかっている");
  });
  it("曲がりと交差を混同せず、確認済みの本数と撮影条件を伝える",()=>{
    const {rerender}=render(<ReportBody obs={obs({patterns:["tortuous"],densityPerMm:3.5})}/>);
    expect(screen.getByTestId("report-guide").textContent).toContain("1mmあたり3.5本");
    expect(screen.getByTestId("report-guide").textContent).toContain("少なめ");
    expect(screen.getByTestId("capillary-grade-chart").textContent).toContain("ゆるやかに曲がって");
    expect(document.body.textContent).not.toContain("健康な方にも多い形だけ");
    rerender(<ReportBody obs={obs({patterns:["crossing"]})} prev={prior(7)}/>);
    expect(screen.getByTestId("report-guide").textContent).toContain("交差して");
    expect(screen.getByTestId("report-guide").textContent).not.toContain("減りました");
  });
  it("研究表示でも臓器の状態の推測・無関係な生活指導を渡さない",()=>{
    render(<ReportBody obs={obs({patterns:["tortuous","liver_decline","congestion"]})} trialMode/>);
    expect(screen.getAllByTestId("shape-known")).toHaveLength(2);
    expect(screen.getAllByTestId("shape-level")).toHaveLength(3);
    expect(document.body.textContent).not.toMatch(/休肝日|未病の見方|肝臓に負担|湯船につかる/);
  });

  it("個別に確認した提案だけを表示し、所見が消えた場合や受診時は掲載しない",()=>{
    const data=obs({flow:"slow",color:"pale"});
    const options=adviceOptions({keys:["a"],counts:{},density:null,flow:"slow",color:"pale",patterns:[],flagged:false});
    const memo=options.find(x=>x.title==="ストレス")!.text;
    expect(resultAdvice(data,false)).toBeNull();
    const {rerender}=render(<ReportBody obs={{...data,adviceMemo:memo}}/>);
    const advice=screen.getByTestId("report-advice");
    expect(advice.textContent).toContain("やや遅い");
    expect(advice.textContent).toContain("緊張で指先が冷える");
    expect(advice.textContent).not.toMatch(/カフェイン|減塩|オメガ3|麺類/);
    expect(screen.getByTestId("grade-basis").compareDocumentPosition(advice)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    rerender(<ReportBody obs={{...data,adviceMemo:memo,color:"bright_red"}}/>);
    expect(screen.queryByTestId("report-advice")).toBeNull();
    rerender(<ReportBody obs={{...data,adviceMemo:memo,flagLoss:true}}/>);
    expect(screen.getByTestId("report-advice").textContent).toContain("受診に向けて");
    expect(screen.getByTestId("report-advice").textContent).not.toContain("緊張で指先が冷える");
  });
  it("本数の手入力・単独の1枚・旧目盛り・確認なしでは減塩を提案しない",()=>{
    const a={status:"counted" as const,measurement};
    const d={keys:["a","b"],counts:{a,b:a},density:3,patterns:["normal"],flagged:false};
    expect(adviceOptions(d).map(o=>o.title)).toEqual(["食事"]);
    expect(adviceOptions({...d,keys:["a"]})).toHaveLength(0);
    expect(adviceOptions({...d,density:8})).toHaveLength(0);
    expect(adviceOptions({...d,counts:{a,b:{...a,measurement:{...measurement,calibrationSource:"saved"}}}})).toHaveLength(0);
    const visit=obs({images:[{id:"a",url:"a",isPrimary:true},{id:"b",url:"b",isPrimary:false}],
      densityFields:[{...a,imageKey:"a"},{...a,imageKey:"b"}],adviceMemo:null});
    expect(resultAdvice(visit,false)).toBeNull();
    expect(resultAdvice({...visit,adviceMemo:adviceOptions(d)[0].text},false)?.rows[1][0]).toBe("食事");
  });
  it("食品と料理例を成分より先に紹介し、サプリメントは末尾の注意事項だけに記載する",()=>{
    render(<ReportBody obs={obs({images:[],patterns:[],densityPerMm:null,densityFields:[]})}/>);
    const sheet=screen.getByTestId("ingredient-sheet");
    expect(sheet.querySelectorAll("article")).toHaveLength(4);
    expect(sheet.textContent).not.toMatch(/ゼアキサンチン|黄斑|AREDS/);
    expect(sheet.querySelector("h2")?.textContent).toBe("身近な食品と含まれる成分");
    expect(Array.from(sheet.querySelectorAll("article h3"),h=>h.textContent)).toEqual(["さば・いわし","オートミール","純ココア","りんごとシナモン"]);
    for(const article of Array.from(sheet.querySelectorAll("article"))) {
      expect(article.querySelector("p")?.textContent?.length).toBeGreaterThan(12);
      expect(article.querySelector("p strong")).not.toBeNull();
      expect(article.querySelector("p")?.querySelector("strong")).toBeNull();
      expect(article.textContent).not.toContain("サプリ");
    }
    expect(sheet.querySelector("header")?.textContent).not.toContain("サプリ");
    expect(sheet.querySelector("footer")?.textContent).toContain("サプリメント");
    expect(sheet.nextElementSibling).toBe(screen.getAllByTestId("pattern-sheet")[0]);
    for(const name of ["セイロンシナモン","オメガ3","カカオフラバノール","オーツ麦β-グルカン"])expect(sheet.textContent).toContain(name);
    expect(document.body.textContent).not.toMatch(/測り方ガイド|２点を選|2点を選|ピントを合わせ|目盛りを合わせま|撮りましょう/);
    expect(screen.queryByTestId("report-advice")).toBeNull();
  });

  it("自動で組み立てたまとめは出さず、スタッフが書いたまとめだけを出す", () => {
    const { unmount } = render(<ReportBody obs={obs()} />);
    expect(screen.queryByText("所見のまとめ")).toBeNull();
    expect(screen.queryByText("今回の観察のまとめです。")).toBeNull();
    unmount();
    render(<ReportBody obs={obs({ summaryNote: "スタッフが書いたまとめです。" })} />);
    expect(screen.getByText("所見のまとめ")).toBeTruthy();
    expect(screen.getByText("スタッフが書いたまとめです。")).toBeTruthy();
    expect(screen.getByTestId("report-guide").textContent).not.toContain("スタッフが書いたまとめです。");
  });

  it("形の記録が無い回は本数を載せ、形の評価を空欄で出さない", () => {
    render(<ReportBody obs={obs({ patterns: [] })} />);
    expect(screen.queryByText("今回は、形の記録がありません。")).toBeNull();
    expect(screen.getByTestId("six-results").querySelector('[data-item="shape"]')).toBeNull();
    expect(screen.getAllByTestId("site-grade-row")).toHaveLength(1);
    expect(screen.getByTestId("report-guide").getAttribute("data-level")).toBe("watch");
  });
});

describe("レポートの同意の記録", () => {
  const confirmed = normalizeConsent({
    aiAnalysis: "granted",
    method: "screen",
    caseUse: "granted",
    caseScope: "internal",
    futureResearch: "declined",
  });

  it("同意を確かめた回は、選んだ内容・確認した日・確かめ方・文面の版が、いちばん最後の項目に出る", () => {
    render(
      <ReportBody
        obs={obs({
          consent: confirmed,
          consentRecord: { formVersion: "draft-2026-11-29", recordedAt: "2026-11-28T20:00:00.000Z" },
        })}
      />,
    );
    const all = headings();
    expect(all[all.length - 1]).toBe("同意の記録");
    const section = screen.getByRole("heading", { level: 2, name: "同意の記録" }).parentElement!;
    expect(section.textContent).toContain("AIによる解析のために、画像と所見を送ること：同意します");
    expect(section.textContent).toContain(
      "事例として紹介すること：施設の中だけ（スタッフの研修、来店された方へのご説明）",
    );
    expect(section.textContent).toContain("将来の研究に使うこと：同意しません");
    expect(section.textContent).toMatch(/確認した日：2026年11月2[89]日/);
    expect(section.textContent).toContain("説明を画面でご覧いただき、その場で選んでいただきました。");
    expect(section.textContent).toContain("（文面の版：draft-2026-11-29）");
  });

  it("同意を確かめていない回は、この項目を出さない", () => {
    render(<ReportBody obs={obs()} />);
    expect(screen.queryByRole("heading", { level: 2, name: "同意の記録" })).toBeNull();
  });

  it("スタッフが入力した記録は、そのとおりに書く", () => {
    render(<ReportBody obs={obs({ consent: { ...confirmed, method: "staff" } })} />);
    const section = screen.getByRole("heading", { level: 2, name: "同意の記録" }).parentElement!;
    expect(section.textContent).toContain("スタッフが記録しました。");
    expect(section.textContent).not.toContain("画面でご覧いただき");
  });

  it("一部だけ確かめた回は、確かめていない項目をそのとおりに書く", () => {
    const rows = consentReportRows(normalizeConsent({ aiAnalysis: "granted" }));
    expect(rows.map((r) => r.value)).toEqual(["同意します", "まだ確認していません", "まだ確認していません"]);
    expect(consentReportRows(UNCONFIRMED_CONSENT)).toEqual([]);
    expect(
      consentReportRows(normalizeConsent({ caseUse: "granted", caseScope: "anonymous" }))[1].value,
    ).toBe("お名前など個人が分かる情報を外して、施設の外でも（資料、ホームページ、講座など）");
  });
});

describe("数えた位置の重ね表示", () => {
  function load(img: HTMLElement, w: number, h: number) {
    Object.defineProperty(img, "naturalWidth", { value: w, configurable: true });
    Object.defineProperty(img, "naturalHeight", { value: h, configurable: true });
    fireEvent.load(img);
  }

  it("数えたときと同じ形の画像には、点と範囲を重ねる", () => {
    render(<CountedImage src="blob:one" alt="代表の観察画像" measurement={measurement} />);
    load(screen.getByAltText("代表の観察画像"), 800, 450);
    const overlay = screen.getByRole("img", { name: /数えた位置（3本）/ });
    expect(overlay.querySelectorAll("circle")).toHaveLength(3);
    expect(overlay.getAttribute("viewBox")).toBe("0 0 1600 900");
  });

  it("数えた画像には、その画像の目盛りの値から計算した目盛りを重ねる", () => {
    render(<CountedImage src="blob:one" alt="代表の観察画像" measurement={measurement} />);
    load(screen.getByAltText("代表の観察画像"), 800, 450);
    const bar = screen.getByTestId("scale-bar");
    const label = bar.querySelector("text")?.textContent ?? "";
    expect(label).toMatch(/^(1|0\.5|0\.2|0\.1) mm$/);
    // 線の長さ（ピクセル）× 1ピクセルの長さ ＝ 表示している長さ。
    const first = bar.querySelector("line")!;
    const lengthPx = Number(first.getAttribute("x2")) - Number(first.getAttribute("x1"));
    expect((lengthPx * measurement.umPerPx) / 1000).toBeCloseTo(Number.parseFloat(label), 5);
  });

  it("縦横の比が違う画像（別の画像）には重ねない", () => {
    render(<CountedImage src="blob:one" alt="代表の観察画像" measurement={measurement} />);
    load(screen.getByAltText("代表の観察画像"), 800, 600);
    expect(screen.queryByRole("img", { name: /数えた位置/ })).toBeNull();
  });

  it("数えた記録が無ければ、画像だけを出す", () => {
    render(<CountedImage src="blob:one" alt="代表の観察画像" measurement={null} />);
    load(screen.getByAltText("代表の観察画像"), 800, 450);
    expect(screen.queryByRole("img", { name: /数えた位置/ })).toBeNull();
  });
});

describe("実画像と28型の照合", () => {
  it("本数未記録の照合写真は同じ画像の倍率のみを表示する",()=>{
    const base={frameWidth:640,frameHeight:480,cameraZoom:null};
    render(<ReportBody obs={obs({
      images:[{id:"first",url:"blob:one",isPrimary:true,frame:{...base,digitalZoom:1,fraction:1}},
        {id:"next",url:"blob:two",isPrimary:false,frame:{...base,digitalZoom:3,fraction:1/3}}],
      densityPerMm:null, densityFields:[], densityMeasurement:null,patterns:["tissue_proliferation"],
      patternMatches:[{code:"tissue_proliferation",reason:"観察",confidence:"high",imageKey:"next",partial:false,totalFrames:2,hitFrames:1}]
    })}/>);
    const match=screen.getByTestId("pattern-evidence");
    expect(match.textContent).toContain("ズーム 3倍");
    expect(match.textContent).not.toContain("ズーム 1倍");
    expect(match.closest("article")?.textContent).toContain("階段");
  });
  const matches = selectedMatches(aggregateCandidates([
    { previewUrl:"blob:photo", candidates:[
      {code:"normal", confidence:"medium", reason:"最初の候補", location:{x:40,y:20}},
      {code:"tortuous", confidence:"medium", reason:"外した候補"},
    ] },
    { previewUrl:"blob:frame", candidates:[
      {code:"normal", confidence:"high", reason:"中央に折り返しが並ぶ", location:{x:61,y:38}},
    ] },
  ]), ["normal"], new Set(["blob:frame"]));

  it("最も確かだった場面を一度だけ保存し、同じ場面にだけ印を重ねる", () => {
    const frame = {previewUrl:"blob:frame", dataBase64:"AA", mimeType:"image/jpeg" as const};
    expect(matchedFrames([frame], [...matches, ...matches])).toHaveLength(1);
    const saved = cleanMatches(matches, ["normal"], ["blob:photo","blob:frame"], ["img-1","still-2"]);
    expect(saved).toHaveLength(1);
    expect(JSON.stringify(saved)).not.toContain("blob:");
    render(<ReportBody obs={obs({patternMatches:saved, patternFrames:[{id:"still-2",url:"blob:exact",number:2}]})} />);
    const result = screen.getByTestId("pattern-evidence");
    expect(result.textContent).toContain("動画の場面 2（一部のみ）");
    expect(result.textContent).toContain("2枚のうち2枚");
    expect(result.textContent).not.toMatch(/中央に折り返しが並ぶ|AIの確信度/);
    expect(result.textContent).not.toMatch(/外した候補|最初の候補/);
    expect(result.querySelector("img")?.src).toBe("blob:exact");
    const dot = screen.getByTestId("pattern-location");
    expect([dot.style.left, dot.style.top]).toEqual(["61%", "38%"]);
  });

  it("削除した画像、解除した型、不正な位置は使わず、位置不明の理由は残す", () => {
    expect(cleanMatches(matches, [], ["blob:frame"])).toEqual([]);
    expect(cleanMatches(matches, ["normal"], ["blob:other"])).toEqual([]);
    const saved = cleanMatches([{...matches[0], location:{x:-1,y:38}}], ["normal"], ["blob:frame"], ["img-1"]);
    render(<ReportBody trialMode obs={obs({patternMatches:saved})} />);
    expect(screen.queryByTestId("pattern-location")).toBeNull();
    expect(screen.getByText("中央に折り返しが並ぶ")).toBeTruthy();
  });

  it("自動の先端候補は、計測値・評価に混ぜず、評価できない画像の候補を隠す", () => {
    render(<ReportBody obs={obs({densityPerMm:null, densityMeasurement:null, patterns:[],
      images:[{id:"a",url:"blob:a",isPrimary:true,tipReading:{kind:"image",count:9}},
        {id:"b",url:"blob:b",isPrimary:false,tipReading:{kind:"scale",count:5,lengthMm:1}}],
      densityFields:[{imageKey:"b",status:"not_evaluable"}]})} />);
    expect(document.body.textContent).not.toContain("先端候補 9本");
    expect(document.body.textContent).not.toContain("先端候補 5本");
    expect(document.body.textContent).not.toContain("9 本/mm");
    const lead=screen.getByTestId("report-guide").textContent;
    expect(lead).toContain("指先の写真を記録しました");
    expect(lead).toContain("血管の折り返しを確認しましょう");
    expect(screen.queryByTestId("reading-key")).toBeNull();
    expect(screen.queryByTestId("study-mean")).toBeNull();
    expect(screen.queryByTestId("shape-focus")).toBeNull();
    expect(document.body.textContent).not.toContain("本数は今回数えていません");
    expect(screen.queryByTestId("capillary-grade-chart")).toBeNull();
  });

  it("目盛りなし・あり・不鮮明を区別して中央の範囲だけを数える", () => {
    const width=800, height=450, data=new Uint8ClampedArray(width*height*4);
    const img={width,height,data};
    for(let i=0;i<data.length;i+=4) data.set([140,150,165,255],i);
    expect(readTips(img)).toEqual({kind:"unclear"});
    for(let x=100;x<=700;x+=100) for(let y=120;y<=300;y++) for(let dx=-7;dx<=7;dx++) {
      if(y>=127 || dx*dx+(y-127)**2<=49) data.set([125,70,130,255],(y*width+x+dx)*4);
    }
    expect(readTips(img)).toEqual({kind:"image",count:7});
    for(let x=217;x<=583;x++) for(const y of [50,51]) data.set([10,10,10,255],(y*width+x)*4);
    expect(readTips(img)).toMatchObject({kind:"scale",count:3});
  });
});

it("形だけの記録では読み取れた範囲と次の行動を案内し、病気の評価と混同させない",()=>{
  const patterns=["elongated","tortuous"];
  const visit=obs({patterns,densityPerMm:null,densityMeasurement:null,patternMatches:patterns.map(code=>({
    code,reason:"専門用語による説明",confidence:"high" as const,imageKey:"img-1",partial:false,totalFrames:3,hitFrames:1
  }))});
  const {rerender}=render(<ReportBody obs={visit}/>);
  const lead=screen.getByTestId("report-guide").textContent;
  expect(lead).toContain("長く見える血管と、ゆるやかに曲がった血管");
  const index=screen.getByTestId("pattern-numbers");
  expect(screen.getByTestId("visit-overview").contains(index)).toBe(true);
  expect(index.textContent).toContain("No.28 長く伸びた形");
  expect(index.textContent).toContain("No.15 ゆるやかな曲がり");
  expect(screen.getAllByTestId("pattern-evidence").map(el=>el.querySelector("figcaption")?.textContent)).toEqual([
    "28型の模式図 No.28","28型の模式図 No.15",
  ]);
  expect(lead).toContain("3枚のうち1枚");
  expect(lead).toContain("No.28は、毛細血管が縦に長く見える形です。");
  expect(lead).toContain("2型糖尿病の方では、血糖値が高めのグループで");
  expect(lead).toContain("血糖値が高めのグループ");
  expect(lead).toContain("毛細血管が長い傾向があります。");
  expect(lead).toContain("血糖の状態は血液検査で確かめます。");
  expect(lead).not.toMatch(/研究があります|仮集計|仮評価|画素|仮採点|暫定/);
  expect(lead).toContain("健診の血糖値やHbA1c");
  expect(screen.getByText(/２型糖尿病の方のうち、血糖が高めの方に長い傾向/)).toBeTruthy();
  expect(lead).toContain("健康な人にも");
  expect(lead).toContain("次にすること");
  expect(document.body.textContent).not.toMatch(/専門用語による説明|AIの確信度|追加の記録なし|レベル2/);
  expect(screen.queryByTestId("capillary-grade-chart")).toBeNull();
  rerender(<ReportBody obs={{...visit,referralGiven:true}}/>);
  expect(screen.getByRole("alert").textContent).toContain("医療機関");
  expect(screen.getByTestId("report-guide").textContent).not.toContain("健康な人にも");
  expect(screen.getByTestId("report-guide").textContent).not.toContain("血糖値が高めのグループ");
  rerender(<ReportBody obs={{...visit,patterns:["tortuous"]}}/>);
  expect(screen.getByTestId("report-guide").textContent).not.toContain("血糖");
});

it("数値がないとき、低評価や受診の理由を作らない。研究用の計測情報はスタッフだけに残す",()=>{
  const visit=obs({images:[],patterns:[],densityPerMm:null,densityFields:[],densityMeasurement:null});
  const {rerender}=render(<ReportBody obs={visit}/>);
  expect(screen.queryByTestId("six-results")).toBeNull();
  expect(screen.queryByTestId("measurement-levels")).toBeNull();
  expect(screen.getByTestId("report-guide").textContent).not.toMatch(/測定不能|評価でき|医師|未測定|0点|総合評価/);
  rerender(<ReportBody reviewed obs={{...visit,flowSpeedPxPerSec:60,flowSpeedMethod:"auto"}} trialMode/>);
  expect(screen.queryByText("今回は、形の記録がありません。")).toBeNull();
  expect(screen.queryByText("本数（1mmあたり）")).toBeNull();
  expect(screen.queryByText("血流速度（参考値）")).toBeNull();
  expect(screen.getByTestId("measurement-levels").closest(".no-print")).toBeTruthy();
  expect(screen.getAllByTestId("measurement-row")).toHaveLength(4);
  expect(screen.getByTestId("measurement-levels").textContent).not.toMatch(/測定不能|0 mm|0％/);
});

it("動画の速さと安定性は別々に扱い、未校正の単位やスタッフの手順を載せない",()=>{
  const visit=obs({flowCheck:{version:1,parts:[30,60,90],issue:"ok"},segmentsPx:[30,60,90],
    flowSpeedMethod:"auto",flowSpeedPxPerSec:60,flowSpeedMmPerSec:null,calibrationUmPerPx:null});
  const {rerender}=render(<ReportBody obs={visit} prev={prior(7)}/>);
  const row=(id:string)=>screen.getByTestId("six-results").querySelector('[data-item="'+id+'"]');
  expect(row("speed")).toBeNull();
  expect(row("stability")?.textContent).toContain("ばらつき 40.8％");
  expect(document.body.textContent).not.toMatch(/μm\/px|ピクセル|校正値|スタッフ用|未測定/);
  const measured={...visit,calibrationUmPerPx:2,flowSpeedMmPerSec:0.12};
  rerender(<ReportBody obs={measured}/>);
  expect(row("speed")?.textContent).toContain("0.12 mm/秒");
  expect(row("stability")).toBeTruthy();
  rerender(<ReportBody obs={{...measured,flowSpeedMethod:"manual",flowCheck:undefined}}/>);
  expect(row("stability")).toBeNull();
  expect(row("speed")).toBeTruthy();
  rerender(<ReportBody obs={{...measured,flowCheck:{version:1,parts:[60,null,60],issue:"motion"}}}/>);
  expect(row("stability")).toBeNull();
  expect(row("speed")).toBeTruthy();
  expect(screen.getByTestId("six-results").textContent).toContain("2区間の平均");
  expect(document.body.textContent).not.toContain("撮り直して");
  rerender(<ReportBody obs={{...measured,flowCheck:{version:1,parts:[null,null,60],issue:"motion"}}}/>);
  expect(row("stability")).toBeNull();
  expect(row("speed")).toBeNull();
});

it("速さだけで受診を勧めず、相談の必要がある所見は消さない",()=>{
  const speedOnly=obs({patterns:[],densityPerMm:null,densityMeasurement:null,
    flowSpeedMethod:"auto",flowSpeedPxPerSec:60,calibrationUmPerPx:2,flowSpeedMmPerSec:0.12});
  const {rerender}=render(<ReportBody obs={speedOnly}/>);
  expect(screen.getByTestId("report-guide").textContent).not.toMatch(/医師|受診/);
  expect(screen.getByTestId("report-guide").textContent).toContain("0.12");
  rerender(<ReportBody obs={{...speedOnly,flagGiant:true}}/>);
  expect(screen.getByRole("alert").textContent).toContain("医療機関");
});

it("新規のお渡しは録画も確認する。確定済みの過去の記録に動画を要求しない",()=>{
  const video={url:"blob:movie"} as NonNullable<ObservationRecord["video"]>;
  expect(missingItems(obs({status:"draft"}))).toContain("動画の計測結果");
  expect(missingItems(obs({status:"finalized"}))).toEqual([]);
  expect(missingItems(obs({video}))).toContain("血流の速さ");
  expect(missingItems(obs({video,flowSpeedMethod:"auto",flowSpeedMmPerSec:0.12,
    calibrationUmPerPx:2,flowCheck:{version:1,parts:[60,null,60],issue:"contrast"}}))).toEqual([]);
  expect(missingItems(obs({video,flowSpeedMethod:"auto",flowSpeedMmPerSec:0.12,
    calibrationUmPerPx:2,flowCheck:{version:1,parts:[60,null,null],issue:"contrast"}}))).toContain("血流の速さ");
});

it("動画の有無、目盛り、揺れでスタッフの案内を切り替える",()=>{
  const video={url:"blob:movie"} as NonNullable<ObservationRecord["video"]>;
  expect(staffSteps(obs()).join("")).toContain("録画");
  expect(staffSteps(obs({video})).join("")).toContain("2点");
  expect(staffSteps(obs({video,flowSpeedPxPerSec:20})).join("")).toContain("動画の目盛り");
  expect(staffSteps(obs({video,flowCheck:{version:1,parts:[null,30,null],issue:"motion"}})).join("")).toContain("指とカメラを固定");
});

it("6本はCになる理由、良い方向と、今後減る場合の意味を一緒に書く",()=>{
  const now=obs({densityPerMm:6,densityMeasurement:null});
  const {rerender}=render(<ReportBody obs={now}/>);
  const text=screen.getByTestId("report-guide").textContent;
  expect(screen.getByTestId("six-results").querySelector('[data-item="count"] .six-next')?.textContent).toContain("減り続けるとき");
  for(const t of ["1mmに6本","6〜6.9本がC","Bは7本","1本少なめ","本数が多いほど","血液が流れる毛細血管","酸素","同じ場所で6本前後","減り続けるとき"])
    expect(text).toContain(t);
  expect(text).not.toMatch(/行きと帰りを合わせて|酸素不足です|発症|前回の/);
  rerender(<ReportBody obs={obs({densityPerMm:null,densityMeasurement:null})} prev={now}/>);
  expect(screen.queryByTestId("density-outlook")).toBeNull();
});

it("本数の評価と説明は同じ境界と丸め方を使う",()=>{
  for(const [n,letter] of [[0,"F"],[3,"F"],[3.1,"E"],[4.9,"E"],[5,"D"],[5.96,"C"],[6.9,"C"],[7,"B"],[7.9,"B"],[8,"A"]] as const){
    expect(countReason(n)?.letter).toBe(letter);
    expect(countReason(n)?.reason).toContain("が"+letter);
    expect(sixItems(obs({densityPerMm:n})).find(row=>row.id==="count")?.result?.grade).toBe(letter);
  }
  expect(countReason(3)?.neighbor).toContain("3.1本");
  expect(countReason(8)?.neighbor).toContain("最も高い");
  for(const n of [null,undefined,-1,NaN,Infinity])expect(countReason(n)).toBeNull();
});

it("比較条件がそろった同一の人だけで維持・増加・減少を書き分け、受診案内を優先する",()=>{
  const now=linked(), before=obs({id:"o-1",observedAt:"2026-08-28T01:30:00.000Z"});
  expect(countOutlook(now,before)?.direction).toBe("same");
  expect(countOutlook(now,prior(4))?.direction).toBe("down");
  const more=linked({densityPerMm:4,densityMeasurement:{...measurement,count:4,densityPerMm:4,
    points:[...measurement.points,{x:0.6,y:0.32}]}});
  expect(countOutlook(more,before)?.direction).toBe("up");
  for(const previous of [null,{...before,patientId:"p-2"},{...before,observedAt:now.observedAt},{...before,roomTempC:null}]){
    expect(countOutlook(now,previous)?.direction).toBe("single");
    expect(countOutlook(now,previous)?.change).toBe("");
  }
  expect(countOutlook(obs(),prior(4))?.change).toBe("");
  expect(countOutlook({...now,flagLoss:true},before)?.outlook).toContain("医師");
});

it("6項目の意味を結果に添え、1本の折り返し幅と隣の先端までの間隔を別の図で示す",()=>{
  const record=obs({densityMeasurement:{...measurement,loopWidth:summarizeLoopWidths([30,40,50])},
    flowCheck:{version:1,parts:[30,60,90],issue:"ok"},flowSpeedMethod:"auto",
    flowSpeedPxPerSec:60,flowSpeedMmPerSec:0.12,calibrationUmPerPx:2});
  const {rerender}=render(<ObservationResults obs={record} prev={null}/>);
  const notes=()=>Array.from(screen.getByTestId("six-results").querySelectorAll(".six-note"),n=>n.textContent);
  for(const compact of [false,true]){
    rerender(<ObservationResults obs={record} prev={null} compact={compact}/>);
    const text=notes();
    expect(text).toHaveLength(6);
    ["本数が多いほど","ゆるやかに曲がって","Ｕ字","隣の血管","指先","順に速くなりました"].forEach((phrase,i)=>expect(text[i]).toContain(phrase));
    const next=Array.from(screen.getByTestId("six-results").querySelectorAll(".six-next"),n=>n.textContent);
    expect(new Set(next).size).toBe(6);
    expect(text[2]).toContain("内側の太さ");
    expect(screen.getByTestId("six-results").querySelector('[data-item="spacing"] dt')?.textContent).toBe("血管の分布バランス");
    const impacts=Array.from(screen.getByTestId("six-results").querySelectorAll(".six-impact"),n=>n.textContent);
    expect(new Set(impacts).size).toBe(6);
    for(const note of impacts)expect(note).toMatch(/^体との関係.+/);
    expect(text.join("")).not.toContain("わけではありません");
    expect(next[3]).toContain("本数");
    const why=Array.from(screen.getByTestId("six-results").querySelectorAll(".six-why"),n=>n.textContent);
    expect(new Set(why).size).toBe(6);
    for(const note of why)expect(note).toMatch(/^なぜ？.+/);
    for(const note of next)expect(note).toMatch(/^コメント.+/);
    expect(next.join("")).not.toMatch(/今日から|今週から/);
    // 受診の勧めは明確に残し、日常の工夫は選択肢として書く。
    expect(next.slice(1).join("")).not.toContain("ましょう");
    if(!compact)expect(next[0]).toContain("相談しましょう");
    expect(why[2]).toContain("行きと戻り");
    expect(why[4]).toContain("冷える");
    expect(next[4]).toContain("手袋");
    expect(next[5]).toContain("深呼吸");
    if(!compact){
      expect(text[2]).toContain("太さが同じでも");
      expect(text[2]).toContain("0.03 mm〜0.05 mm");
      expect(text[3]).toContain("酸素");
      expect(next[2]).toContain("血流の速さ");
      expect(text[4]).toContain("1秒間");
      expect(text[5]).toContain("心臓の拍動");
    }
    expect(text[2]).not.toMatch(/血圧|血糖|異常|血液量/);
    expect(screen.getByTestId("six-results").querySelectorAll(".six-examples")).toHaveLength(compact?0:2);
  }
  const spacingOnly=obs({patterns:[],densityMeasurement:measurement});
  rerender(<ObservationResults obs={spacingOnly} prev={null} explain/>);
  expect(notes().join("")).not.toMatch(/太さが同じ|心臓の拍動|ばらつき/);
  expect(screen.getByRole("img",{name:/血管の分布バランスの例/})).toBeTruthy();
  expect(screen.queryByRole("img",{name:/折り返しの幅の例/})).toBeNull();
  rerender(<ReportBody obs={spacingOnly}/>);
  expect(screen.getByTestId("field-geometry").textContent).not.toContain("平均外幅");
});

it("本数や形の背景から確認する行動を選ぶ。血圧・血糖を推定せず受診の案内を優先する",()=>{
  const record=obs({densityMeasurement:null,densityPerMm:6,patterns:["normal","elongated"]});
  const {rerender}=render(<ObservationResults obs={record} prev={null}/>);
  const row=(id:string)=>screen.getByTestId("six-results").querySelector('[data-item="'+id+'"] .six-note')?.textContent;
  for(const compact of [false,true]){
    rerender(<ObservationResults obs={record} prev={null} compact={compact}/>);
    expect(row("count")).toContain("ご家庭で測った血圧");
    expect(row("shape")).toContain("健診の血糖値");
    expect(row("shape")).toContain("No.28");
    expect(row("count")).not.toMatch(/血圧が高いです|前回|減りました/);
    if(!compact)expect(row("shape")).toContain("2型糖尿病の方では");
    rerender(<ObservationResults obs={{...record,densityPerMm:8,patterns:["crossing"]}} prev={null} compact={compact}/>);
    expect(row("count")).not.toContain("血圧");
    expect(row("shape")).toContain("奥と手前");
    expect(row("shape")).not.toContain("血糖");
    rerender(<ObservationResults obs={{...record,flagHemorrhage:true}} prev={null} compact={compact}/>);
    for(const id of ["count","shape"]){
      expect(row(id)).toContain("医師");
      expect(row(id)).not.toMatch(/血圧|血糖|安定です/);
    }
    rerender(<ObservationResults obs={{...record,densityPerMm:0,patterns:[]}} prev={null} compact={compact}/>);
    expect(row("count")).toContain("別の指");
    expect(row("count")).not.toMatch(/血圧|酸素|安定/);
    expect(row("shape")).toBeUndefined();
  }
});

it("動画の変化は実際の順序で説明し、同じ値や欠けた区間に速さの変化を作らない",()=>{
  const video=(parts:Array<number|null>)=>obs({densityPerMm:null,densityMeasurement:null,patterns:[],
    flowCheck:{version:1,parts:parts as [number|null,number|null,number|null],issue:"ok"},flowSpeedMethod:"auto",
    flowSpeedPxPerSec:60,flowSpeedMmPerSec:0.12,calibrationUmPerPx:2});
  const {rerender}=render(<ObservationResults obs={video([90,60,30])} prev={null}/>);
  const line=()=>document.querySelector('[data-item="stability"] .six-meaning')?.textContent;
  expect(line()).toContain("順に遅く");
  for(const [parts,expected] of [[[60,60,60],"ほぼ同じ"],[[70,40,70],"いったん遅く"],[[40,90,50],"中盤が一番速く"]] as const){
    rerender(<ObservationResults obs={video([...parts])} prev={null}/>);
    expect(line()).toContain(expected);
    if(expected==="ほぼ同じ")expect(screen.getByTestId("six-results").textContent).not.toContain("深呼吸");
  }
  rerender(<ObservationResults obs={video([60,null,60])} prev={null}/>);
  expect(line()).toBeUndefined();
});

it("6項目のどれが無くても総合点を出さず、実測のばらつき0％は記録する",()=>{
  const visit=obs({densityMeasurement:{...measurement,loopWidth:summarizeLoopWidths([30,40,50])},
    flowCheck:{version:1,parts:[60,60,60],issue:"ok"},flowSpeedMethod:"auto",
    flowSpeedPxPerSec:60,flowSpeedMmPerSec:0.12,calibrationUmPerPx:2});
  const rows=sixItems(visit);
  expect(rows.filter(r=>r.result)).toHaveLength(6);
  expect(rows[2].result?.value).toBe(40);
  expect(rows[3].result?.value).toBeGreaterThan(390);
  expect(rows[5].result?.value).toBe(0);
  expect(scoreSix(rows)).toBeNull();
  const rule:ScoringRule={version:"synthetic",points:id=>({count:8,shape:17,width:15,spacing:14,speed:14,stability:14})[id]};
  for(const row of rows)expect(scoreSix(rows.map(r=>r===row ? {...r,result:null} : r),rule)).toBeNull();
  expect(scoreSix(rows,{...rule,points:()=>Number.NaN})).toBeNull();
  expect(scoreSix(rows,{...rule,points:()=>21})).toBeNull();
  expect(scoreSix(rows,rule)).toMatchObject({total:82,grade:"B"});
  const {rerender}=render(<ObservationResults obs={visit} prev={null}/>);
  expect(screen.getByTestId("six-results").textContent).not.toContain("総合評価");
  expect(screen.getByTestId("six-results").textContent).toContain("ばらつき 0％");
  rerender(<ObservationResults obs={visit} prev={null} rule={rule}/>);
  expect(screen.getByTestId("six-results").textContent).toContain("82");
  rerender(<ObservationResults obs={{...visit,flowSpeedMmPerSec:null}} prev={null} rule={rule}/>);
  expect(screen.getByTestId("six-results").textContent).not.toContain("総合評価");
});

it("撮影時の切り出し倍率と画面の表示倍率を区別し、元に戻しても撮影記録を保つ",()=>{
  const frame={frameWidth:3200,frameHeight:1800,fraction:0.5,cameraZoom:null};
  const counted={...measurement,frame};
  expect(zoomLabel(counted)).toContain("約2.0倍");
  expect(zoomLabel({...counted,imageHeightPx:450,frame:{...frame,fraction:1}})).toContain("約2.0倍");
  expect(zoomLabel({...counted,frame:{...frame,fraction:1,cameraZoom:125}})).toBe("カメラ設定値 125");
  expect(zoomLabel(measurement)).toBe("");
  expect(zoomLabel({...counted,frame:{...frame,fraction:0}})).toBe("");
  render(<ReportBody obs={obs({densityMeasurement:counted})}/>);
  expect(document.body.textContent).toContain("撮影時のズーム 約2.0倍");
  fireEvent.click(screen.getByRole("button",{name:"写真を拡大して見る"}));
  fireEvent.click(screen.getByRole("button",{name:"比較画像を拡大"}));
  expect(screen.getByTestId("display-zoom").textContent).toContain("表示 1.5倍");
  fireEvent.click(screen.getByRole("button",{name:"元に戻す"}));
  expect(screen.queryByTestId("display-zoom")).toBeNull();
  expect(document.body.textContent).toContain("撮影時のズーム 約2.0倍");
});

it("レポートの発行元を所属に合わせ、不明な所属で社名を補わない",()=>{
  const {rerender}=render(<ReportBody obs={obs({issuer:{name:"表示テスト店",phone:"123"}})} />);
  expect(screen.getByTestId("report-issuer").textContent).toContain("表示テスト店");
  expect(document.getElementById("report-print")?.textContent).not.toContain("メディプロ医薬");
  rerender(<ReportBody obs={obs({issuer:null})} />);
  expect(screen.queryByTestId("report-issuer")).toBeNull();
});

describe("お渡し用の評価と28型の付録",()=>{
  it("巻末に14種類ずつ並べ、記録済みの型だけに印を付ける",()=>{
    render(<ReportBody obs={obs({patterns:["normal","tortuous"]})}/>);
    const sheets=screen.getAllByTestId("pattern-sheet");
    expect(sheets.map(s=>s.querySelectorAll(".rp-entry svg.rp-drawing").length)).toEqual([14,14]);
    for(const sheet of sheets){
      expect(sheet.textContent).toContain("参考資料　毛細血管の28型");
      expect(sheet.textContent).toContain("独自の分類");
      expect(sheet.textContent).not.toMatch(/メディプロ|MEDIPRO|Ｎ血流スコープ|薬機法|サプリメント/i);
      expect(sheet.querySelector(".digest-head svg, .digest-head img")).toBeNull();
      expect(sheet.querySelector(".rp-source")?.textContent).toContain("10.1186/s42358-018-0046-4");
    }
    for(const sheet of sheets){
      const legend=sheet.querySelector(".rp-legend");
      expect(legend?.querySelectorAll(".rp-key-icon svg")).toHaveLength(3);
      for(const label of ["医学的根拠","一般的見解","研究段階"])expect(legend?.textContent).toContain(label);
      for(const entry of sheet.querySelectorAll(".rp-entry")){
        const rows=Array.from(entry.querySelectorAll(".rp-point"));
        expect([2,3]).toContain(rows.length);
        const kinds=rows.map(row=>row.querySelector(".rp-key-icon")?.getAttribute("data-kind"));
        expect(new Set(kinds).size).toBe(rows.length);
        expect(entry.querySelectorAll(".rp-key-icon svg")).toHaveLength(rows.length);
        for(const row of rows){
          const link=row.querySelector("a");
          if(row.querySelector('[data-kind="research"]'))expect(link).not.toBeNull();
          if(link){
            expect(link.getAttribute("href")).toMatch(/^https:\/\//);
            expect(link.getAttribute("rel")).toContain("noreferrer");
          }
        }
      }
    }
    function content(code:string,kind:string){
      return document.querySelector('.rp-entry[data-code="'+code+'"] [data-kind="'+kind+'"]')?.parentElement?.textContent;
    }
    expect(content("giant","medical")).toContain("全身性強皮症");
    expect(content("inflammation","general")).toContain("痛み");
    expect(content("sugar_excess","research")).toContain("寝つき");
    expect(content("sugar_excess","research")).not.toContain("糖尿病");
    expect(content("renal_decline","medical")).toContain("血流");
    expect(content("renal_decline","research")).toContain("高血圧");
    expect(content("renal_decline","general")).toContain("家庭血圧");
    expect(content("vessel_hardening","research")).toContain("HbA1c");
    expect(content("elongated","research")).toContain("血糖値が高めの群");
    expect(content("dilated_loop","research")).toContain("喫煙");
    expect(content("deformity","research")).toContain("腹部肥満");
    expect(content("crossing","research")).toBeUndefined();
    expect(sheets[0].textContent).toContain("レイノー現象");
    expect(sheets[0].querySelector('[data-code="giant"]')?.textContent).toContain("全身性強皮症");
    expect(sheets[1].querySelector('[data-code="renal_decline"]')?.textContent).toContain("高血圧");
    const cells=sheets.flatMap(s=>Array.from(s.querySelectorAll(".rp-entry")));
    expect(new Set(cells.map(c=>c.getAttribute("data-code"))).size).toBe(28);
    expect(cells.filter(c=>c.querySelector("em")).map(c=>c.getAttribute("data-code"))).toEqual(["normal","tortuous"]);
    expect(screen.getByTestId("shape-focus").querySelectorAll(".rp-empty").length).toBe(0);
    expect(screen.getByTestId("reading-key").textContent).toContain("3本以下");
    expect(screen.getByTestId("study-mean").textContent).toContain("約3.7本/mm少ない");
    expect(screen.getByTestId("study-mean").textContent).toContain("4本");
  });
  it("相談と再確認を優先し、同じ区分は画像の確認割合で並べ、全種類を巻末に残す",()=>{
    const patterns=["hemorrhage","normal","crossing","tortuous","elongated"];
    render(<ReportBody obs={obs({patterns,patternMatches:patterns.map((code,i)=>({
      code,reason:"照合記録",confidence:"high" as const,imageKey:i===4?"missing":"img-1",
      partial:false,totalFrames:5,hitFrames:i+1
    }))})}/>);
    const list=screen.getByTestId("shape-focus");
    expect(Array.from(list.querySelectorAll("li b"),b=>b.textContent?.split("　")[0])).toEqual(["No.13","No.28","No.15"]);
    expect(list.textContent).not.toContain("5枚中5枚");
    expect(Array.from(screen.getByTestId("pattern-numbers").querySelectorAll("li b"),el=>el.textContent))
      .toEqual(["No.13","No.28","No.15","No.21","No.1"]);
    expect(screen.getByRole("alert").textContent).toContain("医療機関");
    expect(document.querySelectorAll(".rp-entry em").length).toBe(5);
  });
  it("照合枚数がないときは同じ区分内で番号順で、研究対象外の指には平均差を出さない",()=>{
    render(<ReportBody obs={obs({finger:"left_index",patterns:["hemorrhage","normal","elongated","vessel_hardening"],patternMatches:[]})}/>);
    const list=screen.getByTestId("shape-focus");
    expect(list.textContent).toContain("巻末の図と同じ番号順");
    expect(Array.from(document.querySelectorAll(".rp-unmatched .rp-pattern-caption b"),el=>el.textContent))
      .toEqual(["No.13","No.2","No.28","No.1"]);
    expect(Array.from(list.querySelectorAll("li b"),b=>b.textContent?.split("　")[0])).toEqual(["No.13","No.2","No.28"]);
    expect(screen.queryByTestId("study-mean")).toBeNull();
  });
  it("目盛りと本数がそろわないときは平均差を表示しない",()=>{
    render(<ReportBody obs={obs({patterns:[],densityFields:[]})}/>);
    expect(screen.queryByTestId("study-mean")).toBeNull();
    expect(screen.queryByTestId("shape-focus")).toBeNull();
    expect(document.querySelectorAll(".rp-entry em").length).toBe(0);
    expect(screen.queryByTestId("pattern-numbers")).toBeNull();
  });
});

import { threePageComparison } from "./ThreePageReport";
import { rangeFinding } from "./sixInterpretations";

describe("分布バランスは写真上の位置と間隔から説明する",()=>{
  const field=(xs:number[])=>({...measurement,count:xs.length,densityPerMm:xs.length,
    line:{start:{x:0,y:.5},end:{x:1,y:.5}},points:xs.map(x=>({x,y:.5}))});
  const before=obs({id:"o-1",observedAt:"2026-08-28T01:30:00.000Z",
    densityMeasurement:field([.1,.5,.9])});
  it("平均間隔が同じでも、最短と最長の差が変われば区別する",()=>{
    const now=linked({densityMeasurement:field([.1,.2,.9])});
    const row=threePageComparison(now,before).rows[3];
    expect(row.change).toBe("平均は同じ・範囲が変化");
    expect(row.result?.note).toContain("0.1 mm〜0.7 mm");
    expect(row.current).toEqual(row.previous);
    expect(threePageComparison({...now,fieldLinks:[]},before).rows[3].change).toContain("条件");
    const {container}=render(<SavedReport obs={now} prev={before}/>);
    expect(container.querySelector(".tp-before .tp-gap-range")?.textContent).toBe("0.1〜0.7 mm");
    expect(container.querySelector(".tp-change")?.textContent).toContain("平均間隔は同じ");
  });
  it("１か所だけの記録では偏りや比率を推定しない",()=>{
    const now=linked({densityMeasurement:field([.1,.4]),densityPerMm:2});
    const row=threePageComparison(now,before).rows[3];
    expect(row.change).toBe("分布の比較は２か所から");
    expect(row.current).toBe("間隔 0.3 mm");
    expect(rangeFinding("spacing",row.result!)).not.toMatch(/平均|倍|そろ|偏り/);
  });
  it("記録内の平均に対する倍率を示し、等間隔や不正な位置には倍率を出さない",()=>{
    const now=obs({densityMeasurement:field([.026,.331,.5,.604,.760,.887]),densityPerMm:6});
    const row=sixItems(now)[3].result!;
    expect(row.text).toBe("平均間隔 0.172 mm");
    expect(rangeFinding("spacing",row)).toContain("今回の平均の約1.8倍");
    expect(rangeFinding("spacing",sixItems(before)[3].result!)).not.toContain("倍");
    expect(sixItems(obs({densityMeasurement:field([.1,.1,.6])}))[3].result).toBeNull();
  });
});
describe("３ページ版の比較",()=>{
  const base={...measurement,loopWidth:summarizeLoopWidths([36,36,36])};
  const flow:Partial<ObservationRecord>={flowSpeedMethod:"auto",flowSpeedMmPerSec:.32,calibrationUmPerPx:2,
    flowCheck:{version:1,parts:[140,160,180],issue:"ok"}};
  const now=linked({...flow,densityMeasurement:base,patterns:["elongated","tortuous"]});
  const past=obs({...flow,id:"o-1",observedAt:"2026-08-28T01:30:00.000Z",densityMeasurement:base});
  it("過去の別人・同じ検査・未来の記録の写真や値を参照しない",()=>{
    for(const before of [null,now,{...past,patientId:"x"},{...past,observedAt:now.observedAt}]){
      const t=threePageComparison(now,before);
      expect(t.prev).toBeNull();
      expect(t.rows.every(r=>r.previous==null && r.change==null)).toBe(true);
    }
  });
  it("形は種類の数だけで判断せず、変化した番号を返す",()=>{
    const t=threePageComparison(now,past);
    expect(t.rows.length).toBe(6);
    expect(t.rows[1].change).toContain("今回のみ No.28");
    expect(t.rows[1].change).toContain("前回のみ No.1");
    for(const i of [0,2,4,5])expect(t.rows[i].change).toEqual("同じ値");
    expect(t.rows[3].change).toBe("平均と範囲は同じ");
  });
  it("幅の差をmmで表示し、撮影位置や条件、動画の確認が不足した差は出さない",()=>{
    const old=obs({...past,densityFields:[{imageKey:"img-1",status:"counted",measurement:{...base,loopWidth:summarizeLoopWidths([40,40,40])}}]});
    expect(threePageComparison(now,old).rows[2].change).toBe("0.004 mm狭い");
    for(const after of [{...now,fieldLinks:[]},{...now,restMinutes:null},{...now,finger:"left_index"}])
      expect(threePageComparison(after,past).rows.every(r=>r.change?.includes("条件"))).toBe(true);
    const video=threePageComparison({...now,flowCheck:{version:1,issue:"motion",parts:[null,null,null]}},past);
    expect(video.rows[4].result).toBeNull();
    expect(video.rows[5].result).toBeNull();
  });
});

it("初回の比較表では記録のない速さや安定性にゼロも前回差も入れない",()=>{
  const first=threePageComparison(obs({flowSpeedPxPerSec:null,flowSpeedMmPerSec:null,flowCheck:undefined}),null);
  expect(first.match).toBeNull();
  expect(first.rows.map(r=>r.id)).toEqual(["count","shape","width","spacing","speed","stability"]);
  expect(first.rows.slice(4).every(r=>r.change===null && !r.result && r.current==="―")).toBe(true);
});

describe("保存済みのレポートを開く",()=>{
  it.each(["draft","finalized"] as const)("保存時期に関係なく3ページを最初に見せる %s",status=>{
    const current=obs({status,issuer:{name:"テスト店舗"},patterns:["elongated"],summaryNote:"記録した所見"});
    const saved=JSON.stringify(current);
    const {container}=render(<SavedReport obs={current} prev={prior(4)} />);
    expect(container.querySelectorAll("#scope-reader .tp-sheet")).toHaveLength(3);
    expect(container.querySelectorAll(".tp-before tbody tr")).toHaveLength(6);
    expect(container.querySelector(".tp-pair")?.textContent).toContain("前回");
    expect(container.querySelector(".tp-top")?.textContent).toContain("No.28");
    expect(container.querySelector(".tp-top")?.textContent).toContain("テスト店舗");
    expect(container.querySelector("#report-print")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"全文を見る"}));
    expect(screen.getByText("記録した所見")).toBeTruthy();
    expect(container.querySelector("#scope-reader")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"3ページ版に戻る"}));
    expect(container.querySelectorAll(".tp-sheet")).toHaveLength(3);
    expect(JSON.stringify(current)).toBe(saved);
  });
  it("別人への切り替えで全文・古い画像・前回値を残さない。空欄は採点しない",()=>{
    const {container,rerender}=render(<SavedReport obs={obs()} prev={prior(4)} />);
    fireEvent.click(screen.getByRole("button",{name:"全文を見る"}));
    const first=obs({id:"old-one",patientId:"other",images:[],patterns:[],densityPerMm:null,densityMeasurement:null,status:"finalized"});
    rerender(<SavedReport obs={first} historyPending/>);
    expect(container.querySelector(".tp-before")?.textContent).toContain("確認しています");
    expect(container.querySelector(".tp-pair")).toBeNull();
    rerender(<SavedReport obs={first} prev={prior(4)} history={[{id:first.id,observedAt:first.observedAt,value:null}]}/>);
    expect(container.querySelectorAll(".tp-before tbody tr")).toHaveLength(6);
    expect(container.querySelector(".tp-before")?.textContent).toContain("次回の結果");
    expect(container.querySelector(".tp-before")?.textContent).not.toContain("前回の結果");
    expect(container.querySelector(".tp-top")?.textContent).not.toMatch(/12 点|1mmに|次回に確認/);
    expect(container.querySelector(".tp-pair img")).toBeNull();
  });
});

describe("６項目のレーダーチャート",()=>{
  function reviewed(extra:Partial<ObservationRecord>={}){
    const m:DensityMeasurement={...measurement,loopWidth:summarizeLoopWidths([35,40,45])!,
      tipReview:{version:1,marks:measurement.points.map((p,i)=>({...p,choice:i===0?"follow":"usual"}))}};
    return linked({densityMeasurement:m,flowSpeedMethod:"auto",flowSpeedMmPerSec:.3,
      calibrationUmPerPx:2,flowCheck:{version:1,issue:"ok",parts:[140,150,160]},...extra});
  }
  it("血管の種類や写った枚数に関係なく、スタッフが代表写真で確認した分だけを表示する",()=>{
    const record=reviewed();
    record.images.push({id:"copy",url:"blob:copy",isPrimary:false});
    record.densityFields.push({...record.densityFields[0]!,imageKey:"copy"});
    expect(primaryTips(record)?.text).toBe("3本中1本（約33％）");
    const {container}=render(<SavedReport obs={record}/>);
    expect(container.querySelectorAll('[data-series="current"] circle')).toHaveLength(6);
    expect(container.querySelectorAll('[data-series="current"] polygon')).toHaveLength(1);
    expect(screen.getByTestId("six-radar").textContent).toContain("代表写真の1番");
    fireEvent.click(screen.getByRole("button",{name:"全文を見る"}));
    expect(screen.getByTestId("six-radar").textContent).toContain("3本中1本（約33％）");
    expect(sixItems(record)[1].result?.grade).toBe("B");
  });
  it("旧記録・対象外・実際のゼロを区別。確認後に位置が変われば集計しない",()=>{
    const legacy=reviewed({densityMeasurement:{...measurement,loopWidth:summarizeLoopWidths([35,40,45])!}});
    const {container}=render(<SixRadar obs={legacy} prev={null}/>);
    expect(container.querySelector('[data-axis="1"]')).toBeNull();
    expect(container.querySelector('[data-series="current"] polygon')).toBeNull();
    const r=reviewed();
    const m=r.densityMeasurement!;
    const marks=m.tipReview!.marks;
    marks[0].choice="skip";
    expect(primaryTips(r)?.text).toBe("2本中0本（0％）");
    expect(radarData(r,null).now.points[1]?.value).toBe(0);
    marks.forEach(t=>t.choice="skip");
    expect(primaryTips(r)).toBeNull();
    marks[0].choice="follow";
    expect(normalizeMeasurement(m)?.tipReview?.marks).toEqual(marks);
    marks[0].x+=.1;
    expect(normalizeMeasurement(m)?.tipReview).toBeUndefined();
    expect(primaryTips(r)).toBeNull();
  });
  it("同じ人・同じ場所で撮影と動画の条件がそろったときだけ前回を重ねる",()=>{
    const a=reviewed({id:"o-1",observedAt:"2026-01-01T12:00:00Z",fieldLinks:[]});
    const b=reviewed();
    expect(radarData(b,a).prior?.tips?.total).toBe(3);
    for(const different of [{patientId:"other"},{finger:"left_little"},{roomTempC:19},
      {observedAt:b.observedAt},{flowSpeedMethod:"manual" as const},{restMinutes:null}]){
      expect(radarData(b,{...a,...different}).prior).toBeNull();
    }
    expect(radarData({...b,fieldLinks:[]},a).prior).toBeNull();
    expect(radarData({...b,flowSpeedMmPerSec:2.7},null).scales[4]).toBeGreaterThanOrEqual(2.7);
  });
});

describe("形を見比べるレポート",()=>{
  const withShapes=()=>obs({patterns:["normal","tortuous","elongated","tortuous"],
    patternFrames:[{id:"f1",number:2,url:"blob:second"}],
    patternMatches:["normal","tortuous","elongated"].map((code,i)=>({
      code,confidence:"high" as const,reason:"",partial:false,imageKey:i===2?"f1":"img-1",
      hitFrames:[5,3,1][i]!,totalFrames:i===2?3:5,location:{x:25,y:35}
    }))});
  it("撮影元と割合を形に結びつけ、同じ形を重複させず、総合コメントは判定対象を明示する",()=>{
    const record=withShapes();
    const {container}=render(<SavedReport obs={record}/>);
    const cards=Array.from(container.querySelectorAll(".sh-shape"));
    expect(cards.map(c=>c.getAttribute("data-shape"))).toEqual(["elongated","tortuous","normal"]);
    for(const [i,card] of cards.entries()){
      expect(card.querySelector("img")?.getAttribute("src")).toBe(i===0?"blob:second":"blob:one");
      expect(card.querySelector("svg")).toBeTruthy();
      expect(card.textContent).toContain(["3枚中1枚で確認（約33％）","5枚中3枚で確認（60％）","5枚中5枚で確認（100％）"][i]);
      expect(Array.from(card.querySelectorAll("dt"),e=>e.textContent)).toEqual(["なぜ？","体との関係","コメント"]);
      expect((card.querySelector(".sv-ring") as HTMLElement).style.left).toBe("25%");
    }
    expect(cards[0]?.textContent).toContain("動画の場面 2");
    expect(new Set(cards.map(c=>c.querySelector("dl")?.textContent)).size).toBe(3);
    expect(screen.getByTestId("shape-summary").textContent).toContain("No.28");
    expect(screen.getByTestId("shape-summary").textContent).toContain("2種類はよく見られる形");
    expect(container.querySelector('[data-item="shape"] dd')?.textContent).toBe("3種類C");
  });
  it("同じ写真に2種類あっても、優先順に並べた各形の印が入れ替わらない",()=>{
    const record=withShapes();
    record.patterns=["normal","tortuous"];
    record.patternMatches=record.patternMatches!.slice(0,2);
    record.patternMatches[0]!.location={x:35,y:45};
    record.patternMatches[1]!.location={x:62,y:50};
    const {container}=render(<SavedReport obs={record}/>);
    const coords=(selector:string)=>Array.from(container.querySelectorAll<HTMLElement>(selector),
      el=>[el.style.left,el.style.top]);
    const expected=[["62%","50%"],["35%","45%"]];
    expect(coords(".sh-shape .sv-ring")).toEqual(expected);
    expect(screen.getByTestId("shape-summary").textContent).toContain("今回の2種類");
    fireEvent.click(screen.getByRole("button",{name:"全文を見る"}));
    expect(coords('[data-testid="pattern-location"]')).toEqual(expected);
    expect(screen.getAllByTestId("pattern-evidence").map(el=>el.querySelector(".rp-pattern-caption b")?.textContent))
      .toEqual(["No.15","No.1"]);
  });
  it("4種類以上なら3種類に絞り、照合のない記録には別の写真や率を付けず、全文には全種類を残す",()=>{
    const record=withShapes();
    record.patterns.push("crossing","hemorrhage");
    record.patternMatches![2]!.imageKey="removed";
    const {container}=render(<SavedReport obs={record}/>);
    expect(container.querySelectorAll(".sh-shape")).toHaveLength(3);
    expect(container.querySelector(".sh-shape")?.getAttribute("data-shape")).toBe("hemorrhage");
    expect(container.querySelector(".sh-more")?.textContent).toContain("ほか2種類");
    expect(screen.getByTestId("shape-summary").textContent).toContain("医師");
    for(const code of ["hemorrhage","elongated"]){
      const card=container.querySelector('[data-shape="'+code+'"]')!;
      expect(card.querySelector("img")).toBeNull();
      expect(card.textContent).not.toContain("％");
      expect(card.querySelector("svg")).toBeTruthy();
    }
    fireEvent.click(screen.getByRole("button",{name:"全文を見る"}));
    expect(screen.getAllByTestId("shape-level")).toHaveLength(5);
    expect(container.querySelectorAll(".sh-reading")).toHaveLength(5);
    expect(screen.getByTestId("shape-summary").textContent).toContain("医師");
  });
  it("全28型に固有の説明を用意し、同じ区分では割合の順に並べる。単独の形に総合コメントを足さない",()=>{
    expect(Object.keys(shapeComments).sort()).toEqual(capillaryPatterns.map(p=>p.code).sort());
    for(const parts of Object.values(shapeComments)){
      expect(parts.every(s=>s.trim().length>0 && !s.includes("今日から"))).toBe(true);
    }
    const item=withShapes();
    item.patterns=["normal","crossing","tortuous"];
    item.patternMatches![2]!.code="crossing";
    expect(orderedShapes(item).map(s=>s.code)).toEqual(["tortuous","crossing","normal"]);
    render(<SavedReport obs={obs({patterns:["normal"]})}/>);
    expect(screen.queryByTestId("shape-summary")).toBeNull();
  });
});

describe("お渡し前の読み直し",()=>{
  it("６本の理由と次の行動を先に見せる。２項目を総合点にしない",()=>{
    const field=(count:number)=>({...measurement,count,densityPerMm:count,
      points:Array.from({length:count},(_,i)=>({x:.27+i*.085,y:.32}))});
    const before=obs({id:"o-1",observedAt:"2026-08-28T01:30:00.000Z",densityPerMm:5,densityMeasurement:field(5)});
    const after=linked({densityPerMm:6,densityMeasurement:field(6),patterns:["tortuous","elongated"]});
    const {container}=render(<SavedReport obs={after} prev={before}/>);
    const top=container.querySelector(".tp-top")!;
    expect(top.textContent).not.toMatch(/12 点|100点/);
    expect(top.textContent).toContain("6〜6.9本がC");
    expect(top.textContent).toContain("Bは7本");
    expect(top.querySelector(".tp-action b")?.textContent).toBe("コメント");
    expect(top.querySelector(".tp-action")?.textContent).toContain("ご家庭で血圧を測るとき");
    expect(container.querySelector(".tp-detail h1")?.textContent).toBe("結果の見方とコメント");
    expect(container.textContent).not.toContain("今日から");
    expect(top.querySelector(".tp-key")?.textContent).toContain("No.28");
    expect(container.querySelector(".tp-before .tp-change")?.textContent).toContain("長く伸びた形");
  });
  it("形だけなら番号と呼び名を伝え、写っていない位置に印を作らない",()=>{
    const {container}=render(<SavedReport obs={obs({densityPerMm:null,densityMeasurement:null,patterns:["elongated"]})}/>);
    const top=container.querySelector(".tp-top")!;
    expect(top.querySelectorAll(".tp-grade")).toHaveLength(1);
    expect(top.textContent).toContain("長く伸びた形");
    expect(top.textContent).toContain("健診の結果");
    expect(top.textContent).toContain("2型糖尿病の方では");
    expect(top.querySelector(".tp-grade")?.textContent).toContain("1種類（No.28）");
    expect(top.textContent).not.toMatch(/血圧|本数は|1mmに/);
    expect(top.querySelector(".sv-ring")).toBeNull();
  });
  it("判定がない場合は撮影記録。相談を要する場合にはそれを最優先する",()=>{
    const current=obs({patterns:[],densityPerMm:null,densityMeasurement:null});
    const {container,rerender}=render(<SavedReport obs={current}/>);
    const top=()=>container.querySelector(".tp-top")!;
    expect(top().textContent).toContain("撮影記録");
    expect(top().querySelector(".tp-grade")).toBeNull();
    rerender(<SavedReport obs={{...current,flagHemorrhage:true,referralGiven:true}}/>);
    expect(top().querySelector('[role="alert"]')?.textContent).toContain("医療機関");
    expect(top().querySelector(".tp-action")?.textContent).toContain("医師");
  });
  it("条件が違う写真では見かけの変化を本人の変化として説明しない",()=>{
    const {container}=render(<SavedReport obs={obs({finger:"right_ring",densityPerMm:6})} prev={prior(5)}/>);
    expect(container.querySelector(".tp-summary")?.textContent).not.toMatch(/前回より/);
    expect(container.querySelector(".tp-change")?.textContent).toContain("条件");
    expect(container.querySelector(".tp-before tbody")?.textContent).not.toMatch(/増加|減少/);
  });
});
