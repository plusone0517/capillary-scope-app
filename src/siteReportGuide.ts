// 肌・頭皮モード（試作）のレポートの文面。
//
// 書き方は、血管のレポート（reportGuide.ts）と同じ線引き:
//   - 診断・病名・原因を言い切らない。お手入れのヒントは「こうすると良くなる」と書かない（効能の断定をしない）。
//   - 見たままの言葉で、落ち着いた文。まとめは流れる文章。
// お手入れのヒントは、米国皮膚科学会（AAD）の一般向けの案内で確かめた内容だけ（2026-11-29）:
//   - 乾燥：洗ったあと、すぐに保湿する。
//   - 毛穴：朝と夜、こすらずやさしく洗う。熱いお湯は使わない。
//   - 赤みの出やすい肌：やさしく洗う、毎日保湿する、紫外線を避ける。
//   - 頭皮：シャンプーは頭皮にやさしくなじませて洗う。髪や頭皮のことは皮膚科に相談できる。
// キメ・毛の本数・毛の太さには、確かめられたお手入れのヒントが無いので、ヒントを書かない
// （キメは、保湿と紫外線対策という一般のお手入れだけを書く）。
// **文面は医師の確認がまだ済んでいない。** 文面を変えたら版を上げる。

import { NOT_EVALUABLE, gradeText, type ExamItem, type SiteGrades } from "./examItems";
import type { GuideSite } from "./skinSites";

export const SITE_REPORT_GUIDE_VERSION = "site-guide-2026-11-29b";

export type SiteExamKind = "skin" | "scalp";

export const SITE_REPORT_TITLE: Record<SiteExamKind, string> = {
  skin: "肌の観察レポート",
  scalp: "頭皮の観察レポート",
};

/** レポートの最初に置く、短い説明。 */
export const SITE_REPORT_INTRO: Record<SiteExamKind, { heading: string; text: string }> = {
  skin: {
    heading: "肌について",
    text: "肌の表面には、細かい溝と、溝に囲まれた小さなふくらみが並んでいます。この模様がキメです。スコープでは、キメ、毛穴、赤みなど、肌の表面の様子を拡大して見ます。額と鼻（Tゾーン）と、ほおからあご（Uゾーン）では様子が違うことが多いので、場所ごとに見ています。",
  },
  scalp: {
    heading: "頭皮について",
    text: "頭皮は、髪が生えている皮膚です。スコープでは、毛穴から出ている毛の本数と太さ、頭皮の色を拡大して見ます。生えぎわ、頭頂部、後頭部では様子が違うことがあるので、場所ごとに見ています。",
  },
};

type Notable = {
  /** まとめの文で使う言い方（「〜が見られました」に続く名詞の形）。 */
  phrase: string;
  /** お手入れのヒント（同じ文は1回だけ出す）。 */
  hints: string[];
};

const HINT = {
  moisturize: "洗顔のあとは、早めに保湿しましょう。",
  gentleWash: "朝と夜、こすらずにやさしく洗いましょう。熱いお湯は避けます。",
  sun: "日中は、紫外線対策をしましょう。",
  rednessConsult: "赤みが続くときは、皮膚科で相談できます。",
  scalpWash: "シャンプーは、指の腹で頭皮にやさしくなじませて洗いましょう。",
  scalpConsult: "頭皮の赤みやかゆみが続くときは、皮膚科で相談できます。",
  hairConsult: "毛の変化が気になるときは、皮膚科で相談できます。",
} as const;

/** まとめに書く段階（項目 → 段階 → 言い方とヒント）。ここに無い段階は、まとめに書かない。 */
// A〜F の項目は、D・E・F をまとめに書く（A・B・C は書かない）。
const NOTABLE: Record<string, Record<string, Notable>> = {
  texture: {
    d: { phrase: "やや粗いキメ", hints: [HINT.moisturize, HINT.sun] },
    e: { phrase: "粗いキメ", hints: [HINT.moisturize, HINT.sun] },
    f: { phrase: "とても粗いキメ", hints: [HINT.moisturize, HINT.sun] },
  },
  pores: {
    d: { phrase: "やや目立つ毛穴", hints: [HINT.gentleWash] },
    e: { phrase: "目立つ毛穴", hints: [HINT.gentleWash] },
    f: { phrase: "全体に開いた毛穴", hints: [HINT.gentleWash] },
  },
  redness: {
    d: { phrase: "少しの赤み", hints: [HINT.gentleWash, HINT.sun] },
    e: { phrase: "赤み", hints: [HINT.gentleWash, HINT.sun, HINT.rednessConsult] },
    f: { phrase: "広い赤み", hints: [HINT.gentleWash, HINT.sun, HINT.rednessConsult] },
  },
  dryness: {
    d: { phrase: "少しの乾燥のサイン", hints: [HINT.moisturize] },
    e: { phrase: "乾燥のサイン", hints: [HINT.moisturize] },
    f: { phrase: "広い乾燥のサイン", hints: [HINT.moisturize] },
  },
  hair_count: {
    d: { phrase: "やや少なめの毛の本数", hints: [] },
    e: { phrase: "少なめの毛の本数", hints: [HINT.hairConsult] },
    f: { phrase: "とても少ない毛の本数", hints: [HINT.hairConsult] },
  },
  hair_width: {
    d: { phrase: "やや細めの毛", hints: [] },
    e: { phrase: "細めの毛", hints: [HINT.hairConsult] },
    f: { phrase: "とても細い毛", hints: [HINT.hairConsult] },
  },
  hair_variation: {
    d: { phrase: "毛の太さのばらつき", hints: [] },
    e: { phrase: "毛の太さのばらつき", hints: [HINT.hairConsult] },
    f: { phrase: "大きめの毛の太さのばらつき", hints: [HINT.hairConsult] },
  },
  scalp_color: {
    yellow: { phrase: "黄みのある頭皮", hints: [HINT.scalpWash] },
    red: { phrase: "赤みのある頭皮", hints: [HINT.scalpWash, HINT.scalpConsult] },
  },
};

/** その段階の、画面・表での言い方。 */
export function gradeLabel(item: ExamItem, gradeId: string | undefined): string {
  if (!gradeId) return "―";
  if (gradeId === NOT_EVALUABLE) return "評価できない";
  return item.grades.some((g) => g.id === gradeId) ? gradeText(item, gradeId) : "―";
}

export type SiteReportGuide = {
  level: "keep" | "watch";
  headline: string;
  /** まとめの文（流れる文章）。 */
  text: string;
  /** お手入れのヒント（重なりを除いて、3つまで。皮膚科への相談の案内は、その後ろに足す）。 */
  hints: string[];
  next: string;
};

/**
 * レポートの「今回の目安」を組み立てる。
 * sites は画像のある場所だけを渡す。grades は 場所 → 項目 → 段階。
 */
export function buildSiteReportGuide(args: {
  kind: SiteExamKind;
  sites: GuideSite[];
  items: ExamItem[];
  grades: Record<string, SiteGrades>;
}): SiteReportGuide {
  const { kind, sites, items, grades } = args;
  const sentences: string[] = [];
  const hints: string[] = [];
  let evaluated = 0;
  // 全部の場所の全部の項目を評価したか（「評価できない」・選んでいない項目が1つも無いか）。
  let complete = true;
  for (const site of sites) {
    const phrases: string[] = [];
    for (const item of items) {
      const grade = grades[site.id]?.[item.id];
      if (!grade || grade === NOT_EVALUABLE) {
        complete = false;
        continue;
      }
      evaluated++;
      const notable = NOTABLE[item.id]?.[grade];
      if (!notable) continue;
      phrases.push(notable.phrase);
      for (const hint of notable.hints) if (!hints.includes(hint)) hints.push(hint);
    }
    if (phrases.length > 0) sentences.push(`${site.name}では、${phrases.join("と、")}が見られました。`);
  }
  const next = "次回も同じ場所を撮って、今回と比べます。";
  const count = `${sites.length}か所`;
  if (evaluated === 0) {
    return {
      level: "watch",
      headline: "継続して観察しましょう",
      text: `今回は、${count}の画像を記録しました。`,
      hints: [],
      next,
    };
  }
  if (sentences.length === 0) {
    return {
      level: "keep",
      headline: "今の状態を保ちましょう",
      // 評価していない項目があるときは、「どれも」と言わない。
      text: !complete
        ? `今回見た${count}で評価した項目は、落ち着いた様子でした。`
        : kind === "skin"
          ? `今回見た${count}では、キメ、毛穴、赤み、乾燥のサインのどれも、落ち着いた様子でした。`
          : `今回見た${count}では、毛の本数、毛の太さ、頭皮の色のどれも、落ち着いた様子でした。`,
      hints: [],
      next,
    };
  }
  return {
    level: "watch",
    headline: "継続して観察しましょう",
    text: sentences.join(""),
    // 相談の案内は、数を絞っても落とさない（最後に置く）。
    hints: pickHints(hints),
    next,
  };
}

function pickHints(all: string[]): string[] {
  const consult = all.filter((h) => h.includes("相談"));
  const care = all.filter((h) => !h.includes("相談"));
  return [...care.slice(0, 3), ...consult.slice(0, 2)];
}

/** テスト用：文面に使っている言い方とヒントの全部。 */
export function allGuideTexts(): string[] {
  const out: string[] = [...Object.values(HINT)];
  for (const byGrade of Object.values(NOTABLE)) for (const n of Object.values(byGrade)) out.push(n.phrase);
  for (const intro of Object.values(SITE_REPORT_INTRO)) out.push(intro.heading, intro.text);
  return out;
}
