// レポートの見本（架空のお客様）。本番には含まれない。
// 使い方: npx vite build --config vite.sample.config.ts → dist-sample/sample-report.html
// 文章（所見のまとめ・アドバイス・コメント）は、2026-12-12 に本物のAI（高機能）が書いたものをそのまま入れてある。
import React from "react";
import ReactDOM from "react-dom/client";
import "../styles.css";
import "../theme.css";
import { ReportBody } from "../ReportView";
import { SiteExamReport } from "../SiteExamHistory";
import type { ObservationRecord, SiteExamRecord } from "../api";
import { CONSENT_FORM_VERSION, normalizeConsent } from "../consent";

const svg = (body: string, w = 800, h = 450) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${body}</svg>`)}`;

/** 毛細血管の絵：うねるループと、広がったループが混ざる。 */
function capillaryImage(): string {
  let paths = "";
  const loops = 11;
  for (let i = 0; i < loops; i++) {
    const x = 50 + (i * 690) / loops + ((i * 37) % 17);
    const h = 150 + ((i * 53) % 90);
    const w = i % 4 === 1 ? 34 : 16 + ((i * 7) % 8);
    const top = 330 - h;
    const bend = i % 3 === 0 ? 16 : 0;
    paths += `<path d="M${x} 380 C ${x + bend} ${top + h * 0.6}, ${x - bend} ${top + h * 0.3}, ${x} ${top + 12} Q ${x + w / 2} ${top - 8} ${x + w} ${top + 12} C ${x + w + bend} ${top + h * 0.3}, ${x + w - bend} ${top + h * 0.6}, ${x + w} 380" fill="none" stroke="#a83a52" stroke-width="6" stroke-linecap="round" opacity="0.82"/>`;
  }
  return svg(
    `<defs><radialGradient id="g" cx="0.5" cy="0.4" r="0.8"><stop offset="0" stop-color="#ead2d6"/><stop offset="1" stop-color="#c9aebf"/></radialGradient></defs><rect width="800" height="450" fill="url(#g)"/>${paths}<rect x="560" y="415" width="183" height="5" fill="#111"/>`,
  );
}

/** 肌の絵：地の色・毛穴の大きさと数・皮むけで場所の違いを出す。 */
function skinImage(base: string, pore: number, count: number, flakes: boolean, seed: number): string {
  let dots = "";
  for (let i = 0; i < count; i++) {
    const x = (i * 97 + seed * 31) % 380 + 10;
    const y = (i * 61 + seed * 17) % 280 + 10;
    const r = pore * (0.7 + ((i * 13) % 7) / 10);
    dots += `<circle cx="${x}" cy="${y}" r="${r}" fill="#7d4c55" opacity="0.55"/>`;
    if (pore > 5 && i % 5 === 0) dots += `<circle cx="${x}" cy="${y}" r="${r * 0.45}" fill="#f4ece2" opacity="0.8"/>`;
  }
  let lines = "";
  for (let i = 0; i < 14; i++) lines += `<path d="M0 ${i * 22} L400 ${i * 22 + 40}" stroke="#a88078" stroke-width="0.8" opacity="0.25"/>`;
  const flake = flakes
    ? Array.from({ length: 18 }, (_, i) => `<ellipse cx="${30 + (i % 6) * 22}" cy="${210 + Math.floor(i / 6) * 24}" rx="7" ry="3" fill="#fbf7f1" opacity="0.85"/>`).join("")
    : "";
  return svg(`<rect width="400" height="300" fill="${base}"/>${lines}${dots}${flake}`, 400, 300);
}

/** 頭皮の絵：毛穴ごとの本数・太さ・地肌の色。 */
function scalpImage(skin: string, perPore: number, width: number, spacing: number, redTop: boolean): string {
  let hairs = "";
  let n = 0;
  for (let y = 25; y < 300; y += spacing) {
    for (let x = 20; x < 400; x += spacing) {
      const k = (n++ * 7) % 5;
      const many = perPore + (k === 0 ? 1 : 0);
      for (let j = 0; j < many; j++) {
        const w = width * (k === 3 ? 0.55 : 1);
        hairs += `<path d="M${x} ${y} q ${12 + j * 6} -18 ${30 + j * 8} -40" stroke="#2b211d" stroke-width="${w}" fill="none" stroke-linecap="round"/>`;
      }
      hairs += `<circle cx="${x}" cy="${y}" r="3" fill="#8f6f66" opacity="0.6"/>`;
    }
  }
  const red = redTop ? `<rect width="400" height="150" fill="#d88a86" opacity="0.28"/>` : "";
  return svg(`<rect width="400" height="300" fill="${skin}"/>${red}${hairs}`, 400, 300);
}

const consent = normalizeConsent({
  aiAnalysis: "granted",
  method: "screen",
  caseUse: "granted",
  caseScope: "internal",
  futureResearch: "granted",
});

// ---- 血管（初回） ----
const capillary: ObservationRecord = {
  id: "sample-cap",
  patientId: "sample",
  reportId: "sample-rep",
  receiveToken: null,
  subjectName: "見本 花子",
  subjectId: null,
  aiCompare: null,
  observedAt: "2026-12-12T01:30:00.000Z",
  finger: "left_ring",
  roomTempC: 23,
  restMinutes: 15,
  restrictionsOk: true,
  densityPerMm: 6.4,
  flow: "good",
  color: "bright_red",
  flagGiant: false,
  flagHemorrhage: false,
  flagLoss: false,
  flagRamified: false,
  patterns: ["tortuous", "sugar_excess", "liver_decline"],
  changeVsPrev: null,
  adviceMemo:
    "うねりと広がりの両方が見られたので、今日から甘い飲み物と間食の回数を、減らしやすいほうから見直しましょう。食事では、野菜から食べ始めてみましょう。血圧にも目を向け、味つけの塩分を控えめにし、今週は歩く時間を少し増やしてみましょう。お酒を飲む方は量を控えて飲まない日をつくり、夕食はできる日から少し早めにとりましょう。お手元の健診結果で、血圧と血糖値に加え、肝機能の数値も確かめておきましょう。次回のご来店時に、変化を一緒に確かめましょう。",
  referralGiven: false,
  summary: "今回の観察では、左手・薬指の毛細血管を確認しました。",
  summaryNote:
    "今回は、左手の薬指に見られた毛細血管の形を継続して観察しましょう。本数は1mmあたり6.4本で、6〜6.9本の範囲に入るため、評価はCです。健康な方にも多い蛇行とは別に、継続して見たい形が2種類あり、形の整いはDです。「蛇行」はゆるやかにうねるループで、血圧による血管への負担の傾向として見る形です。「糖分の摂り過ぎ」は広がったループが多く、糖分をとり過ぎている傾向として見る形です。「肝臓機能の低下」は短く低い弧を描くループで、肝臓への負担の傾向として見る形です。蛇行と広がったループがともに見られたので、健診の血糖の数値もあわせて見ておきたいところです。研究では、健康な方でも、うねる形は4割ほど、太めのループは3割ほどに見られると報告されています。研究では、ループの長さには個人差があることも報告されています。次回は同じ左手の薬指で、本数とそれぞれの形の見え方を比べます。",
  nextNote: "次回は3か月後を目安に、同じ指・同じ条件で観察し、変化を比べます。",
  status: "finalized",
  finalizedAt: "2026-12-12T01:45:00.000Z",
  images: [{ id: "sample-cap/img-1", url: capillaryImage(), isPrimary: true }],
  video: null,
  calibrationUmPerPx: null,
  flowSpeedPxPerSec: null,
  flowSpeedMmPerSec: null,
  flowSpeedMethod: null,
  trialName: null,
  trialGroup: null,
  interventions: [],
  consent,
  consentRecord: { formVersion: CONSENT_FORM_VERSION, recordedAt: "2026-12-12T01:20:00.000Z" },
  densityMeasurement: null,
  densityFields: [],
  customer: null,
} as ObservationRecord;

// ---- 肌（2回目） ----
const tImg = skinImage("#e2bfb4", 6.5, 34, false, 1);
const uImg = skinImage("#ead0c6", 3, 14, true, 2);
const nImg = skinImage("#ddb4a8", 8, 46, false, 3);
const ai = (findings: { text: string; x: number; y: number }[], tendency: string) => ({
  configured: true,
  items: [],
  findings: findings.map((f) => ({ text: f.text, location: { x: f.x, y: f.y } })),
  tendency,
});
const skinPrev: SiteExamRecord = {
  id: "sample-skin-1",
  customerId: "sample",
  target: "skin",
  observedAt: "2026-09-12T02:00:00.000Z",
  guideVersion: null,
  sites: [
    { siteId: "t_zone", imageUrl: skinImage("#e2c2b8", 5.5, 30, false, 4), storagePath: "", grades: { texture: "c", pores: "d", redness: "b", dryness: "b" }, ai: null, compare: null },
    { siteId: "u_zone", imageUrl: skinImage("#ebd2c8", 3, 14, true, 5), storagePath: "", grades: { texture: "d", pores: "b", redness: "c", dryness: "d" }, ai: null, compare: null },
    { siteId: "nose", imageUrl: skinImage("#ddb6aa", 8, 44, false, 6), storagePath: "", grades: { texture: "c", pores: "f", redness: "b", dryness: "a" }, ai: null, compare: null },
  ],
  comment: null,
};
const skin: SiteExamRecord = {
  id: "sample-skin-2",
  customerId: "sample",
  target: "skin",
  observedAt: "2026-12-12T02:10:00.000Z",
  guideVersion: null,
  sites: [
    {
      siteId: "t_zone",
      imageUrl: tImg,
      storagePath: "",
      grades: { texture: "c", pores: "e", redness: "b", dryness: "b" },
      ai: ai(
        [
          { text: "画像の中央から右にかけて、丸く開いた毛穴が並んで見えます。", x: 62, y: 45 },
          { text: "毛穴の中に、白っぽい詰まりがいくつか見えます。", x: 30, y: 30 },
        ],
        "皮脂が多めで、毛穴が開きぎみの傾向",
      ),
      compare: null,
    },
    {
      siteId: "u_zone",
      imageUrl: uImg,
      storagePath: "",
      grades: { texture: "d", pores: "b", redness: "c", dryness: "d" },
      ai: ai(
        [
          { text: "左下に、細かい白い皮むけが帯のように見えます。", x: 22, y: 78 },
          { text: "皮溝が浅く、皮丘の形がそろっていない部分があります。", x: 65, y: 35 },
        ],
        "うるおいが少なめで、キメが乱れぎみの傾向",
      ),
      compare: null,
    },
    {
      siteId: "nose",
      imageUrl: nImg,
      storagePath: "",
      grades: { texture: "c", pores: "f", redness: "b", dryness: "a" },
      ai: ai([{ text: "画像全体に、開いた毛穴が密に並んでいます。", x: 50, y: 50 }], "皮脂が多めの傾向"),
      compare: null,
    },
  ],
  comment: {
    summary:
      "今回は、Tゾーンと鼻の毛穴、Uゾーンの細かな皮むけに注目して、続けて見ていきましょう。Tゾーンは中央から右に丸く開いた毛穴が並び、白っぽい詰まりもいくつか見られ、毛穴の目立ちはEです。Uゾーンは左下に細かな白い皮むけが帯状に見えて乾燥のサインはD、浅い溝と不ぞろいな肌の高まりが見られ、キメもDです。鼻は全体に開いた毛穴が密に並び、毛穴の目立ちはFです。キメはTゾーンと鼻がC、赤みはTゾーンと鼻がB、UゾーンがCで、乾燥のサインはTゾーンがB、鼻がA、Uゾーンの毛穴はBです。Tゾーンと鼻は皮脂が多めの傾向で、毛穴が目立ちにくいUゾーンではうるおいが少なめの傾向です。前回と比べ、Tゾーンの毛穴の目立ちはDからEに変わりました。次回はTゾーンと鼻で毛穴の開き方を、Uゾーンで左下の皮むけの広がりとキメのそろい方を比べます。",
    advice: [
      "毛穴が目立つTゾーンと鼻は、朝と夜の洗顔で熱いお湯を避け、こすらずやさしく洗いましょう。",
      "細かな皮むけが見られたUゾーンは、朝も夜も洗顔後、早めに保湿しましょう。",
      "キメがやや粗く見えたUゾーンは、朝のお手入れから紫外線対策を取り入れ、日中も続けましょう。",
    ],
  },
};

// ---- 頭皮（初回） ----
const scalp: SiteExamRecord = {
  id: "sample-scalp",
  customerId: "sample",
  target: "scalp",
  observedAt: "2026-12-12T02:30:00.000Z",
  guideVersion: null,
  sites: [
    {
      siteId: "front",
      imageUrl: scalpImage("#eadbd0", 2, 2.6, 48, false),
      storagePath: "",
      grades: { hair_count: "c", hair_width: "c", hair_variation: "c", scalp_color: "pale" },
      ai: ai([{ text: "1つの毛穴から2本ずつ出ている毛が多く見えます。", x: 40, y: 45 }], "落ち着いた状態"),
      compare: null,
    },
    {
      siteId: "top",
      imageUrl: scalpImage("#ecd6cc", 1, 1.8, 62, true),
      storagePath: "",
      grades: { hair_count: "e", hair_width: "d", hair_variation: "d", scalp_color: "red" },
      ai: ai(
        [
          { text: "1つの毛穴から1本だけ出ている毛が多く、地肌の見える面積が広めです。", x: 55, y: 70 },
          { text: "画像の上半分の地肌に、うっすら赤みが見えます。", x: 35, y: 22 },
        ],
        "毛がまばらで、細い毛が混じる傾向",
      ),
      compare: null,
    },
    {
      siteId: "back",
      imageUrl: scalpImage("#e8d9ce", 2.6, 3.2, 44, false),
      storagePath: "",
      grades: { hair_count: "b", hair_width: "b", hair_variation: "b", scalp_color: "pale" },
      ai: ai([{ text: "太さのそろった毛が、2〜3本ずつ出ています。", x: 50, y: 50 }], "落ち着いた状態"),
      compare: null,
    },
  ],
  comment: {
    summary:
      "頭頂部は生えぎわや後頭部より地肌が広く見え、うっすら赤みもあるため、続けて見ていきましょう。生えぎわは、１つの毛穴から２本ずつ出ているところが多く、本数はCです。頭頂部は、１つの毛穴から１本だけ出ているところが多く、本数はEです。頭頂部は毛がやや細く、細い毛の混ざり方にもややばらつきがあり、太さと太さのばらつきはともにDです。後頭部は太さのそろった太めの毛が２〜３本ずつ出ており、本数・太さ・太さのばらつきはいずれもBです。生えぎわの太さと太さのばらつきは、ともにCです。地肌は生えぎわと後頭部で白っぽく、頭頂部のうっすらした赤みとは違いが見られます。次回は、頭頂部の毛穴ごとの本数、細い毛の混ざり方、地肌の赤みを今回の状態と比べます。",
    advice: [
      "夜のシャンプーでは、うっすら赤みが見えた頭頂部に、指の腹でシャンプーをやさしくなじませて洗いましょう。",
      "頭頂部の赤みやかゆみが続くときや、地肌が広く見える部分の毛の変化が気になるときは、皮膚科で相談できます。",
    ],
  },
};

const TABS = [
  { id: "cap", label: "血管" },
  { id: "skin", label: "肌" },
  { id: "scalp", label: "頭皮" },
] as const;

function SamplePage() {
  const [tab, setTab] = React.useState<(typeof TABS)[number]["id"]>("cap");
  return (
    <div className="mx-auto flex min-h-dvh max-w-[900px] flex-col gap-3 px-3 py-3">
      <header className="no-print flex flex-col gap-2 border-b border-[var(--border)] pb-3">
        <p className="text-lg font-bold text-[var(--heading)]">レポートの見本</p>
        <p className="text-sm text-[var(--dim)]">
          架空のお客様で作った見本です。画像は絵で、文章は本物のAI（高機能）が書いたものです。
        </p>
        <div role="tablist" className="grid grid-cols-3 gap-2">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => {
                setTab(t.id);
                window.scrollTo(0, 0);
              }}
              className={`min-h-11 rounded-[var(--radius)] border text-base font-bold ${
                tab === t.id
                  ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--heading)]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>
      <div className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)]">
        {tab === "cap" && <ReportBody obs={capillary} qrDataUrl={null} />}
        {tab === "skin" && (
          <div className="p-3">
            <SiteExamReport exam={skin} previous={skinPrev} subjectName="見本 花子" />
          </div>
        )}
        {tab === "scalp" && (
          <div className="p-3">
            <SiteExamReport exam={scalp} previous={null} subjectName="見本 花子" />
          </div>
        )}
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <SamplePage />
  </React.StrictMode>,
);
