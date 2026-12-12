/**
 * レポートの文章の下書き（血管・肌・頭皮 × 推奨・高機能）を、本物のAIで試す台本。
 * 本番の Functions と同じ指示（lib/drafts.js・lib/superPrompts.js）と、同じ書き直しの手順を使う。
 * 入力は架空のもの（scripts/aitest-cases.json）だけ。キーは環境変数 OPENAI_API_KEY から読み、どこにも出さない。
 * 動かし方：npm run build && OPENAI_API_KEY=... node scripts/aiTest.mjs
 * GitHub Actions では .github/workflows/ai-test.yml が動かす（deploy/aitest.txt を変えて main に push）。
 */
import { readFileSync, writeFileSync } from "node:fs";
import { callAi } from "../lib/aiProviders.js";
import {
  buildDraftPrompt,
  buildSiteDraftPrompt,
  CAPILLARY_DRAFT_SYSTEM,
  DRAFT_PROMPT_VERSION,
  draftWithRules,
  MAX_DRAFT_LENGTH,
  MAX_SUPER_DRAFT_LENGTH,
  parseCapDraft,
  parseSiteDraft,
  SITE_DRAFT_SYSTEM,
  siteDraftLines,
} from "../lib/drafts.js";
import { findBannedPhrases, DRAFT_RULES_VERSION } from "../lib/draftRules.js";
import { SITE_DRAFT_PROMPT_VERSION } from "../lib/siteCare.js";
import { buildSuperCapillaryPrompt, buildSuperSitePrompt, SUPER_CAPILLARY_SYSTEM, SUPER_SITE_SYSTEM } from "../lib/superPrompts.js";

const apiKey = process.env.OPENAI_API_KEY;
if (!apiKey || apiKey === "none") {
  console.error("OPENAI_API_KEY がありません。");
  process.exit(1);
}
const tiers = {
  standard: { provider: "openai", apiKey, model: process.env.OPENAI_TEXT_MODEL || "gpt-6-luna", effort: "low" },
  pro: {
    provider: "openai",
    apiKey,
    model: process.env.OPENAI_PRO_MODEL || "gpt-6.2-sol",
    effort: process.env.OPENAI_PRO_TEXT_EFFORT || "medium",
  },
};
const only = (process.env.AITEST_ONLY || "").split(",").filter(Boolean);
const cases = JSON.parse(readFileSync(new URL("./aitest-cases.json", import.meta.url), "utf8"));

const sentences = (t) => t.split(/(?<=。)/).map((s) => s.trim()).filter(Boolean);
/** 肌・頭皮で書いてはいけないお手入れ（siteCare.ts の「書かない」）。 */
const OFF_CARE = /乾かし|ドライヤー|ブラッシング|ブラシ|マッサージ|食事|睡眠|運動|化粧品|美容液|サプリ/;

function checksCap(c, v) {
  const all = `${v.summary}\n${v.advice}`;
  const first = sentences(v.summary)[0] ?? "";
  const out = [];
  const flagged = c.input.clinicalFlags.length > 0;
  const watch = c.input.patterns.some((p) => p.level !== "今の状態を保つ");
  if (flagged) {
    out.push(["結論の1文に受診のすすめ", /医療機関|受診/.test(first)]);
    out.push(["アドバイスの最初に相談のすすめ", /医療機関|受診|相談/.test(sentences(v.advice)[0] ?? "")]);
  } else if (watch) out.push(["結論の1文が継続して観察", /観察|見ていき/.test(first)]);
  else out.push(["結論の1文が今の状態を保つ", /保/.test(first)]);
  if (!c.input.changeVsPrevLabel) out.push(["初回で前回にふれない", !/前回/.test(all)]);
  if (c.input.densityPerMm != null) out.push(["本数を書いている", all.includes(String(c.input.densityPerMm))]);
  if (c.input.patterns.some((p) => /肝臓|腎|心臓/.test(p.name))) out.push(["健診の数値で確かめる1文", /健康診断|健診/.test(all)]);
  for (const p of c.input.patterns) out.push([`形の正式名称「${p.name}」`, all.includes(p.name)]);
  for (const g of c.input.grades ?? []) {
    const [item, letter] = g.split(/[ （]/);
    out.push([`評価の文字「${item} ${letter}」`, new RegExp(`${letter}(です|でした|評価|に当た|と|（|、|。)|評価[はが]?「?${letter}`).test(v.summary)]);
  }
  out.push(["箇条書きの記号なし", !/^[・\-●■]/m.test(all)]);
  return out;
}

function checksSite(c, v) {
  const all = `${v.summary}\n${v.advice.join("\n")}`;
  const first = sentences(v.summary)[0] ?? "";
  const notable = c.input.sites.some((s) => s.grades.some((g) => /＝[DEF]（|黄み|赤みがある/.test(g)));
  const out = [];
  out.push([notable ? "結論の1文が続けて見ていく" : "結論の1文が今の状態を保つ", notable ? /見ていき|観察|続けて|様子/.test(first) : /保/.test(first)]);
  if (!c.input.hasPrevious) out.push(["初回で前回にふれない", !/前回/.test(all)]);
  out.push(["書かないお手入れ（乾かし方・ブラッシング・食事など）が無い", !OFF_CARE.test(v.advice.join("\n"))]);
  out.push(["評価の文字（A〜F）を使っている", /[A-F]（|[A-F]評価|評価[はが]?[A-F]|「?[A-F]」?/.test(v.summary)]);
  out.push(["お手入れの提案が2件以上", v.advice.length >= 2]);
  return out;
}

async function runOne(kind, c, tierName) {
  const route = tiers[tierName];
  const high = tierName === "pro";
  let call, parse, texts, ruleKind;
  if (kind === "capillary") {
    const max = high ? MAX_SUPER_DRAFT_LENGTH : MAX_DRAFT_LENGTH;
    call = high
      ? { system: SUPER_CAPILLARY_SYSTEM, text: buildSuperCapillaryPrompt(c.input), maxTokens: 6000 }
      : { system: CAPILLARY_DRAFT_SYSTEM, text: buildDraftPrompt(c.input), maxTokens: 4000 };
    parse = (content) => parseCapDraft(content, max);
    texts = (v) => [v.summary, v.advice];
    ruleKind = "capillary";
  } else {
    const { target, changes, compareNotes, hasPrevious, basis } = c.input;
    const what = target === "skin" ? "肌" : "頭皮";
    const lines = siteDraftLines(c.input.sites);
    call = {
      ...(high
        ? { system: SUPER_SITE_SYSTEM, text: buildSuperSitePrompt({ what, target, lines, changes, compareNotes, hasPrevious, basis }) }
        : { system: SITE_DRAFT_SYSTEM, text: buildSiteDraftPrompt({ target, lines, changes, hasPrevious, basis }) }),
      maxTokens: 6000,
    };
    parse = (content) => parseSiteDraft(content, high);
    texts = (v) => [v.summary, ...v.advice];
    ruleKind = "site";
  }
  const started = Date.now();
  const ai = await callAi(route, call);
  if (!ai.ok) return { id: c.id, tier: tierName, model: route.model, error: `AIの呼び出しに失敗（${ai.status}）` };
  const first = parse(ai.content);
  if (!first) return { id: c.id, tier: tierName, model: route.model, error: "応答を読めなかった" };
  const firstHits = findBannedPhrases(texts(first), ruleKind);
  const { value, flagged } = await draftWithRules(route, call, first, parse, texts, ruleKind);
  const checks = (kind === "capillary" ? checksCap : checksSite)(c, value).map(([name, ok]) => ({ name, ok }));
  return {
    id: c.id,
    title: c.title,
    tier: tierName,
    model: route.model,
    effort: route.effort,
    seconds: Math.round((Date.now() - started) / 100) / 10,
    rewritten: firstHits.length > 0,
    firstHits,
    flagged,
    checks,
    output: value,
    ...(firstHits.length > 0 ? { firstOutput: first } : {}),
  };
}

const jobs = [];
for (const [kind, list] of [["capillary", cases.capillary], ["site", cases.site]]) {
  for (const c of list) {
    if (only.length > 0 && !only.includes(c.id)) continue;
    for (const tierName of ["standard", "pro"]) jobs.push(runOne(kind, c, tierName));
  }
}
const results = await Promise.all(jobs);
const report = {
  at: new Date().toISOString(),
  versions: { draft: DRAFT_PROMPT_VERSION, site: SITE_DRAFT_PROMPT_VERSION, rules: DRAFT_RULES_VERSION },
  results,
};
writeFileSync("aitest-results.json", JSON.stringify(report, null, 2));
console.log("===AITEST-RESULTS-BEGIN===");
console.log(JSON.stringify(report));
console.log("===AITEST-RESULTS-END===");
for (const r of results) {
  const bad = r.error ? r.error : r.checks.filter((x) => !x.ok).map((x) => x.name).join(" / ") || "すべて通過";
  console.log(`${r.id} ${r.tier} ${r.model} ${r.seconds ?? "-"}秒 書き直し:${r.rewritten ? "あり" : "なし"} 残り:${(r.flagged ?? []).join("、") || "なし"} 点検:${bad}`);
}
if (results.some((r) => r.error)) process.exitCode = 1;
