/**
 * 本物のAIで試すための、架空の入力（実在のお客様の記録は使わない）を作る。
 * 画面が Functions に送るのと同じ形（src/api.ts の draftReportText・draftSiteReport）にそろえる。
 * 動かし方：npx vite-node scripts/aitest/makeCases.ts  →  functions/scripts/aitest-cases.json
 */
import { writeFileSync } from "node:fs";
import { capillaryClinicalFlagLabels, capillaryPatternByCode } from "../../src/data/capillary-patterns";
import { FOLLOW_LEVEL_LABELS, shapeGuideByCode } from "../../src/reportGuide";
import { gradeScore, gradeText, scalpItems, skinItems, type ExamItem } from "../../src/examItems";
import { capillaryGradeLines } from "../../src/capillaryGrades";
import { SCALP_GRADE_BASIS, SKIN_GRADE_BASIS } from "../../src/gradeBasis";

function patternsOf(codes: string[]) {
  return codes.map((code) => {
    const p = capillaryPatternByCode[code]!;
    const g = shapeGuideByCode[code];
    return {
      code: p.code,
      name: p.name,
      feature: p.feature,
      why: "",
      symptoms: "",
      mibyo: "",
      ...(g
        ? { level: FOLLOW_LEVEL_LABELS[g.level], seen: g.seen, view: g.view, ...(g.known ? { known: g.known } : {}), tip: g.tip }
        : {}),
    };
  });
}

function gradesOf(items: ExamItem[], picked: Record<string, string>): string[] {
  return items.filter((item) => picked[item.id]).map((item) => `${item.label}＝${gradeText(item, picked[item.id]!)}`);
}

const capillary = [
  {
    id: "C1",
    title: "正常の形だけ・2回目",
    input: {
      fingerLabel: "左手・薬指",
      densityPerMm: 8.2,
      flowLabel: null,
      colorLabel: null,
      patterns: patternsOf(["normal"]),
      clinicalFlags: [],
      changeVsPrevLabel: "前回と同じ形（正常）",
      compareNotes: [],
    },
  },
  {
    id: "C2",
    title: "継続して観察の形が3つ・初回",
    input: {
      fingerLabel: "左手・薬指",
      densityPerMm: 6.4,
      flowLabel: null,
      colorLabel: null,
      patterns: patternsOf(["tortuous", "sugar_excess", "liver_decline"]),
      clinicalFlags: [],
      changeVsPrevLabel: null,
      compareNotes: [],
    },
  },
  {
    id: "C3",
    title: "受診をすすめる形（巨大毛細血管）・2回目・前回の画像と見比べあり",
    input: {
      fingerLabel: "左手・薬指",
      densityPerMm: 5.1,
      flowLabel: null,
      colorLabel: null,
      patterns: patternsOf(["giant", "tortuous"]),
      clinicalFlags: [capillaryClinicalFlagLabels.giant!],
      changeVsPrevLabel: "前回の形：蛇行／今回の形：巨大毛細血管、蛇行",
      compareNotes: ["前回は先端の幅がほぼそろっていましたが、今回は中央の1本の先端が、ほかより太く写っています。"],
    },
  },
];

const site = [
  {
    id: "S1",
    title: "肌・目立つ点あり・2回目",
    input: {
      target: "skin",
      hasPrevious: true,
      changes: ["Tゾーン 毛穴の目立ち：D（やや目立つ） → E（目立つ）"],
      compareNotes: [],
      sites: [
        {
          name: "Tゾーン",
          grades: gradesOf(skinItems, { texture: "c", pores: "e", redness: "b", dryness: "b" }),
          findings: ["画像の中央から右にかけて、丸く開いた毛穴が並んで見えます。", "毛穴の中に、白っぽい詰まりがいくつか見えます。"],
          tendency: "皮脂が多めで、毛穴が開きぎみの傾向",
        },
        {
          name: "Uゾーン",
          grades: gradesOf(skinItems, { texture: "d", pores: "b", redness: "c", dryness: "d" }),
          findings: ["左下に、細かい白い皮むけが帯のように見えます。", "皮溝が浅く、皮丘の形がそろっていない部分があります。"],
          tendency: "うるおいが少なめで、キメが乱れぎみの傾向",
        },
        {
          name: "鼻",
          grades: gradesOf(skinItems, { texture: "c", pores: "f", redness: "b", dryness: "a" }),
          findings: ["画像全体に、開いた毛穴が密に並んでいます。"],
          tendency: "皮脂が多めの傾向",
        },
      ],
    },
  },
  {
    id: "S2",
    title: "肌・目立つ点なし・初回",
    input: {
      target: "skin",
      hasPrevious: false,
      changes: [],
      compareNotes: [],
      sites: [
        { name: "Tゾーン", grades: gradesOf(skinItems, { texture: "b", pores: "c", redness: "a", dryness: "b" }), findings: ["細かい皮溝が網目状にそろって見えます。"], tendency: "キメが整っている傾向" },
        { name: "Uゾーン", grades: gradesOf(skinItems, { texture: "b", pores: "b", redness: "b", dryness: "c" }), findings: ["皮丘の形がそろっています。"], tendency: "落ち着いた状態" },
        { name: "鼻", grades: gradesOf(skinItems, { texture: "c", pores: "c", redness: "a", dryness: "a" }), findings: ["小さな毛穴が点状に見えます。"], tendency: "落ち着いた状態" },
      ],
    },
  },
  {
    id: "P1",
    title: "頭皮・毛の本数と赤みが目立つ・初回",
    input: {
      target: "scalp",
      hasPrevious: false,
      changes: [],
      compareNotes: [],
      sites: [
        {
          name: "生えぎわ",
          grades: gradesOf(scalpItems, { hair_count: "c", hair_width: "c", hair_variation: "c", scalp_color: "pale" }),
          findings: ["1つの毛穴から2本ずつ出ている毛が多く見えます。"],
          tendency: "落ち着いた状態",
        },
        {
          name: "頭頂部",
          grades: gradesOf(scalpItems, { hair_count: "e", hair_width: "d", hair_variation: "d", scalp_color: "red" }),
          findings: ["1つの毛穴から1本だけ出ている毛が多く、地肌の見える面積が広めです。", "画像の上半分の地肌に、うっすら赤みが見えます。"],
          tendency: "毛がまばらで、細い毛が混じる傾向",
        },
        {
          name: "後頭部",
          grades: gradesOf(scalpItems, { hair_count: "b", hair_width: "b", hair_variation: "b", scalp_color: "pale" }),
          findings: ["太さのそろった毛が、2〜3本ずつ出ています。"],
          tendency: "落ち着いた状態",
        },
      ],
    },
  },
];

// 画面（src/api.ts・src/SkinExam.tsx）と同じく、評価（A〜F）と区切り、評価の見方を足す。
const capCodes: Record<string, string[]> = { C1: ["normal"], C2: ["tortuous", "sugar_excess", "liver_decline"], C3: ["giant", "tortuous"] };
for (const c of capillary) {
  (c.input as Record<string, unknown>).grades = capillaryGradeLines(capCodes[c.id]!, c.input.clinicalFlags.length, c.input.densityPerMm);
}
for (const c of site) {
  const items = c.input.target === "skin" ? skinItems : scalpItems;
  const labels = c.input.sites.flatMap((x) => x.grades.map((g) => g.split("＝")[0]!));
  (c.input as Record<string, unknown>).basis = (c.input.target === "skin" ? SKIN_GRADE_BASIS : SCALP_GRADE_BASIS)
    .filter((b) => labels.includes(b.item) && items.some((item) => item.label === b.item && item.grades.some((g) => gradeScore(item, g.id) !== null)))
    .map((b) => `${b.item}：${b.text}`);
}

writeFileSync("functions/scripts/aitest-cases.json", JSON.stringify({ capillary, site }, null, 2) + "\n");
console.log("wrote functions/scripts/aitest-cases.json");
