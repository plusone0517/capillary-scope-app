// 肌・頭皮モード（試作）の2つめ「解析」の画面。
//
// 場所ごとに、項目（肌：キメ・毛穴の目立ち・赤み・乾燥のサイン／頭皮：毛の本数・太さ・ばらつき・頭皮の色）の
// 段階を選ぶ。自動の読み取りは「候補」を点線で示すだけで、選ぶのは人（血管のモードと同じ考え方：
// 自動で選んだ状態にはしない）。「候補をそのまま使う」を押すと、まだ選んでいない項目に候補が入る。
// 候補の出どころは2つ:
//   - 「AI解析をする」… 画像を外部のAIへ送り、全部の項目の候補と理由をもらう（同意があるときだけ）。
//   - この端末の中での読み取り … 肌の「毛穴の目立ち」「赤み」だけ（skinMeasure.ts。しきい値は暫定）。
// 両方あるときは、AIの候補を使う。

import { useEffect, useRef, useState } from "react";
import { api, describeFirebaseError, type AnalyzeSiteImageResult, type StoredAiCompare } from "./api";
import { AiTierSelector, aiButtonLabel, type AiExam } from "./ProMode";
import { MarkedImage } from "./MarkedImage";
import { AiCompareNotes } from "./AiCompare";
import type { CapturedImage } from "./camera";
import {
  NOT_EVALUABLE,
  aiGradesOf,
  applyCandidates,
  gradeSource,
  gradedCount,
  siteComplete,
  type ExamItem,
  type SiteGrades,
} from "./examItems";
import { measureSkinImage, skinCandidates, type SkinMeasures } from "./skinMeasure";
import type { GuideSite } from "./skinSites";

/** 読み取りに使う画像の横幅（skinMeasure.ts の点の大きさは、この幅で決めてある）。 */
const MEASURE_WIDTH = 480;

async function measureCaptured(img: CapturedImage): Promise<SkinMeasures | null> {
  try {
    const el = new Image();
    el.src = `data:${img.mimeType};base64,${img.dataBase64}`;
    await el.decode();
    const scale = MEASURE_WIDTH / el.naturalWidth;
    const w = MEASURE_WIDTH;
    const h = Math.max(1, Math.round(el.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(el, 0, 0, w, h);
    return measureSkinImage(ctx.getImageData(0, 0, w, h));
  } catch {
    return null;
  }
}

const UNUSABLE_TEXT: Record<NonNullable<SkinMeasures["reason"]>, string> = {
  glare: "この画像は反射が多いため、自動の候補を出せません。",
  blur: "この画像はピントが合っていないため、自動の候補を出せません。",
  dark: "この画像は暗いため、自動の候補を出せません。",
};

const pill = (on: boolean, extra?: React.CSSProperties): React.CSSProperties => ({
  minHeight: 48,
  padding: "0 14px",
  borderRadius: "var(--radius)",
  border: `2px solid ${on ? "var(--accent)" : "var(--border)"}`,
  background: on ? "var(--accent)" : "var(--surface)",
  color: on ? "#ffffff" : "var(--text)",
  fontSize: 16,
  fontWeight: on ? 700 : 400,
  ...extra,
});

export function AnalysisStep({
  kind,
  sites,
  shots,
  items,
  grades,
  onGrades,
  research,
  onBack,
  onNext,
  onMeasured,
  aiAllowed,
  aiBlockedText,
  ai,
  onAi,
  exam,
  autoRun,
  onAutoRunDone,
  previous,
  compares,
  onCompare,
}: {
  /** 前回の記録（高機能のとき、場所ごとに前回の画像と見比べる）。場所 → 保存先のパス。 */
  previous?: { id: string; observedAt: string; paths: Partial<Record<string, string>> } | null;
  /** 見比べの結果（画像の previewUrl ごと）。 */
  compares?: Record<string, StoredAiCompare>;
  onCompare?: (previewUrl: string, result: StoredAiCompare) => void;
  /** 開いたらすぐAI解析を始める（「画像」の画面で「AI解析をする」を押して来たとき）。 */
  autoRun?: boolean;
  onAutoRunDone?: () => void;
  /** AIの支払い（親が持つ。解析とレポートのコメントで別々に引く）。 */
  exam: AiExam;
  /** AIによる解析への同意があるか（無いときは、画像を外へ送らない）。 */
  aiAllowed: boolean;
  /** AIを使えないときに出す案内。 */
  aiBlockedText: string;
  /** AIの結果（画像の previewUrl ごと）。レポートと保存でも使うので、親が持つ。 */
  ai: Record<string, AnalyzeSiteImageResult>;
  onAi: (previewUrl: string, result: AnalyzeSiteImageResult) => void;
  /** 読み取りの値が出たとき（保存するときに、記録に添えるため）。鍵は画像の previewUrl。 */
  onMeasured?: (previewUrl: string, measures: SkinMeasures | null) => void;
  kind: "skin" | "scalp";
  /** 画像のある場所だけでなく、全部の場所（画像の無い場所は選べない）。 */
  sites: GuideSite[];
  shots: Partial<Record<string, CapturedImage>>;
  items: ExamItem[];
  grades: Record<string, SiteGrades>;
  /** 選んだ段階を書き換える（前の値から作る形で渡す。続けて押しても、前の選択を落とさないため）。 */
  onGrades: (update: (prev: Record<string, SiteGrades>) => Record<string, SiteGrades>) => void;
  research: boolean;
  onBack: () => void;
  /** レポートへ進む。 */
  onNext: () => void;
}) {
  const withImage = sites.filter((s) => shots[s.id]).map((s) => s.id);
  const [active, setActive] = useState<string>(
    () => withImage.find((id) => !siteComplete(items, grades[id])) ?? withImage[0] ?? sites[0]!.id,
  );
  // 読み取りの結果（画像ごと）。null＝読み取れなかった、undefined＝まだ。
  const [measures, setMeasures] = useState<Record<string, SkinMeasures | null>>({});

  useEffect(() => {
    if (kind !== "skin") return;
    let cancelled = false;
    for (const id of withImage) {
      const img = shots[id]!;
      if (measures[img.previewUrl] !== undefined) continue;
      void measureCaptured(img).then((m) => {
        if (cancelled) return;
        setMeasures((prev) => ({ ...prev, [img.previewUrl]: m }));
        onMeasured?.(img.previewUrl, m);
      });
    }
    return () => {
      cancelled = true;
    };
    // measures は中で足すだけなので、画像が変わったときだけ動かす。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, shots]);

  const [aiState, setAiState] = useState<{ running: boolean; note: string | null; error: string | null }>({
    running: false,
    note: null,
    error: null,
  });
  // 標準で解析したあとに高精度を選んだら、解析し直せる。
  const canUpgrade = exam.effectiveTier === "pro" && exam.analyzedTier !== "pro";
  const runAi = async () => {
    if (!aiAllowed || aiState.running) return;
    setAiState({ running: true, note: null, error: null });
    // 高精度（クレジットを使う）のときは、先に解析の分を引く。足りなければここで止める。
    let proExamId: string | null = null;
    try {
      proExamId = await exam.ensure("analysis");
    } catch (e) {
      setAiState({ running: false, note: null, error: describeFirebaseError(e) });
      return;
    }
    let succeeded = 0;
    const upgrading = canUpgrade;
    try {
      for (const id of withImage) {
        const img = shots[id]!;
        // 高精度に切り替えたときは、標準で解析済みの場所も、上位のAIで解析し直す。
        if (ai[img.previewUrl] && !upgrading) continue;
        const res = await api.analyzeSiteImage({
          image: { dataBase64: img.dataBase64, mimeType: img.mimeType },
          target: kind,
          siteName: sites.find((s) => s.id === id)?.name ?? "",
          proExamId,
        });
        if (!res.configured) {
          await exam.release(proExamId, succeeded > 0);
          setAiState({ running: false, note: "AI解析はまだ設定されていません。", error: null });
          return;
        }
        succeeded += 1;
        // 高機能：前回の同じ場所の画像と見比べる（前回の画像があるときだけ）。
        const prevPath = previous?.paths[id];
        if (exam.effectiveTier === "pro" && previous && prevPath && onCompare) {
          try {
            const before = await api.fetchStoredImageInput(prevPath);
            if (before.dataBase64) {
              const cmp = await api.compareImages({
                target: kind,
                siteName: sites.find((s) => s.id === id)?.name ?? "",
                previous: before,
                current: { dataBase64: img.dataBase64, mimeType: img.mimeType },
                proExamId,
              });
              if (cmp.configured) {
                const { configured: _c, ...rest } = cmp;
                void _c;
                onCompare(img.previewUrl, { ...rest, previousId: previous.id, previousObservedAt: previous.observedAt });
              }
            }
          } catch {
            // 見比べられなくても、解析の結果はそのまま使う。
          }
        }
        // 前にふつうのAIで入れた段階のうち、スタッフが直していないものは、上位のAIの判定に入れ替える。
        const before = aiGradesOf(items, ai[img.previewUrl]?.items);
        onAi(img.previewUrl, res);
        // AIの判定を、初めの評価として入れる（まだ選んでいない項目だけ。スタッフが選んだものは変えない）。
        const fromAi = aiGradesOf(items, res.items);
        onGrades((prev) => {
          const kept = { ...(prev[id] ?? {}) };
          for (const [item, g] of Object.entries(before)) if (kept[item] === g) delete kept[item];
          return { ...prev, [id]: applyCandidates(kept, fromAi) };
        });
      }
      await exam.release(proExamId, succeeded > 0);
      if (succeeded > 0) exam.setAnalyzedTier(exam.effectiveTier);
      setAiState({ running: false, note: null, error: null });
    } catch (e) {
      // 1か所も解析できなかった高精度の回は、クレジットを戻す。
      await exam.release(proExamId, succeeded > 0);
      // 本番にAI解析の部品（Functions の analyzeSiteImage）がまだ入っていないとき。
      const code = (e as { code?: string } | null)?.code ?? "";
      if (code.includes("not-found") || code.includes("unimplemented")) {
        setAiState({ running: false, note: null, error: "AI解析の準備がまだ済んでいません。" });
        return;
      }
      setAiState({ running: false, note: null, error: describeFirebaseError(e) });
    }
  };

  const site = sites.find((s) => s.id === active)!;
  const image = shots[active];
  const measure = image ? measures[image.previewUrl] : undefined;
  const aiResult = image ? ai[image.previewUrl] : undefined;
  const aiItems = aiResult?.items;
  const aiByItem = Object.fromEntries((aiItems ?? []).map((x) => [x.item, x]));
  const aiGrades = aiGradesOf(items, aiItems);
  const correctedCount = items.filter((i) => gradeSource(i.id, grades[active], aiGrades) === "corrected").length;
  // AIの候補があれば、それを使う（「判断できない」は候補にしない）。無ければ、この端末の中での読み取り。
  const candidates: Record<string, string> = aiItems
    ? Object.fromEntries(aiItems.filter((x) => x.grade !== NOT_EVALUABLE).map((x) => [x.item, x.grade]))
    : kind === "skin" && measure
      ? skinCandidates(measure)
      : {};
  const aiDoneAll = withImage.length > 0 && withImage.every((id) => ai[shots[id]!.previewUrl]);
  // 「画像」の画面の「AI解析をする」から来たときは、1回だけ、すぐ解析を始める。
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoRun || autoStarted.current) return;
    autoStarted.current = true;
    onAutoRunDone?.();
    if (aiAllowed && exam.available && !aiDoneAll) void runAi();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRun]);
  const siteGrades = grades[active] ?? {};
  const openCandidates = Object.keys(candidates).filter((item) => !siteGrades[item]);
  const total = withImage.length * items.length;
  const chosen = gradedCount(items, withImage, grades);

  const choose = (itemId: string, gradeId: string) => {
    onGrades((prev) => {
      const next = { ...(prev[active] ?? {}) };
      // もう一度押すと、選ぶ前に戻る。
      if (next[itemId] === gradeId) delete next[itemId];
      else next[itemId] = gradeId;
      return { ...prev, [active]: next };
    });
  };

  return (
    <div className="flex flex-col gap-8 lg:grid lg:h-[calc(100dvh-16.44rem)] lg:min-h-[400px] lg:grid-cols-[minmax(400px,470px)_minmax(0,1fr)] lg:gap-6">
      <div className="contents lg:order-1 lg:flex lg:min-h-0 lg:flex-col lg:gap-5 lg:overflow-y-auto lg:pr-1">
        <section aria-label="場所" className="order-1 flex flex-col gap-3">
          <h2 className="text-xl font-bold text-[var(--text)]">2. 解析</h2>
          <div className="flex flex-wrap gap-2" role="group" aria-label="場所">
            {sites.map((s) => {
              const has = Boolean(shots[s.id]);
              const complete = has && siteComplete(items, grades[s.id]);
              return (
                <button
                  key={s.id}
                  type="button"
                  data-testid="analysis-site"
                  data-site={s.id}
                  data-complete={complete ? "yes" : "no"}
                  aria-pressed={active === s.id}
                  disabled={!has}
                  onClick={() => setActive(s.id)}
                  style={pill(active === s.id, has ? undefined : { opacity: 0.4 })}
                >
                  {complete ? "✓ " : ""}
                  {s.number}　{s.name}
                  {has ? "" : "（画像なし）"}
                </button>
              );
            })}
          </div>
        </section>

        <section aria-label="項目" className="order-3 flex flex-col gap-4">
          <div
            data-testid="analysis-candidates"
            className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--paper)] px-4 py-3 text-base leading-relaxed text-[var(--text)]"
          >
            <div className="flex flex-col gap-2">
              <AiTierSelector exam={exam} disabled={aiState.running} />
              <button
                type="button"
                data-testid="ai-run"
                disabled={!aiAllowed || !exam.available || aiState.running || (aiDoneAll && !canUpgrade)}
                onClick={() => void runAi()}
                style={{ minHeight: 72 }}
                className="rounded-[var(--radius)] bg-[var(--accent)] px-5 text-2xl font-bold text-white disabled:opacity-40"
              >
                {aiState.running
                  ? "AIが解析しています…"
                  : aiDoneAll && !canUpgrade
                    ? "AI解析が済みました"
                    : aiButtonLabel(exam, canUpgrade ? "AIで解析し直す" : "AI解析をする", "analysis")}
              </button>
              {!aiAllowed && <p data-testid="ai-blocked">{aiBlockedText}</p>}
              {aiState.note && <p>{aiState.note}</p>}
              {aiState.error && (
                <p role="alert" className="text-lg font-medium text-[var(--alert)]">
                  {aiState.error}
                </p>
              )}
              {aiResult ? (
                <div data-testid="ai-findings" className="flex flex-col gap-1">
                  {aiResult.tendency && (
                    <p className="text-lg font-bold text-[var(--heading)]">{aiResult.tendency}</p>
                  )}
                  {aiResult.findings.length > 0 && (
                    <ol className="flex flex-col gap-1">
                      {aiResult.findings.map((f, i) => (
                        <li key={i} className="flex gap-2">
                          <span className="font-bold text-[var(--accent-strong)]">{i + 1}</span>
                          <span>{f.text}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                  <p className="text-[var(--dim)]">
                    AIの判定です。違うところだけ直してください。
                  </p>
                  {correctedCount > 0 && (
                    <p data-testid="corrected-count" className="font-bold text-[var(--heading)]">
                      この場所でスタッフが直した項目：{correctedCount}
                    </p>
                  )}
                </div>
              ) : Object.keys(candidates).length > 0 ? (
                <p>点線は、この端末が読み取った候補です。</p>
              ) : kind === "skin" && measure && !measure.usable ? (
                <p>{UNUSABLE_TEXT[measure.reason ?? "glare"]}</p>
              ) : null}
              {openCandidates.length > 0 && (
                <button
                  type="button"
                  onClick={() => onGrades((prev) => ({ ...prev, [active]: applyCandidates(prev[active], candidates) }))}
                  style={pill(false, { alignSelf: "flex-start", borderColor: "var(--accent)", fontWeight: 700 })}
                >
                  候補をそのまま使う
                </button>
              )}
            </div>
            {research && measure && (
              <p data-testid="analysis-measures" className="mt-2 text-sm text-[var(--dim)]">
                読み取りの値：毛穴らしい点 {measure.porePct.toFixed(1)}%／まわりより赤い部分{" "}
                {measure.redPatchPct.toFixed(1)}%／反射 {measure.glarePct.toFixed(0)}%／ピント{" "}
                {measure.sharpness.toFixed(0)}（{measure.version}）
              </p>
            )}
          </div>

          {items.map((item) => {
            const value = siteGrades[item.id];
            const source = gradeSource(item.id, siteGrades, aiGrades);
            // AIが読んだのに判定できなかった項目（na・答えなし）は、選ぶまで赤い文字で知らせる（ユーザーの指示）。
            const aiMissed =
              aiItems !== undefined && aiItems !== null && !value && !item.grades.some((g) => g.id === aiByItem[item.id]?.grade);
            return (
              <div key={item.id} data-testid="analysis-item" data-item={item.id} data-ai-missed={aiMissed ? "yes" : undefined} className="flex flex-col gap-2">
                <p className="text-lg font-bold" style={{ color: aiMissed ? "#C1272D" : "var(--heading)" }}>
                  {item.label}
                  {aiMissed && <span style={{ marginLeft: 8, fontSize: 14 }}>AIは判定できませんでした</span>}
                  {source === "corrected" && (
                    <span data-testid="corrected-mark" style={{ marginLeft: 8, fontSize: 14, color: "var(--accent)" }}>
                      スタッフが修正（AIは{item.grades.find((g) => g.id === aiGrades[item.id])?.letter ?? ""}）
                    </span>
                  )}
                </p>
                <div className="flex flex-wrap gap-2" role="group" aria-label={item.label}>
                  {item.grades.map((g) => {
                    const on = value === g.id;
                    // AIの判定が入っている項目では、AIの段階に「AI」の印を付ける（選んでいれば塗り、直したあとは点線）。
                    // AIが無いときは、この端末の読み取りの候補を点線で出す（これは選んだ状態にしない）。
                    const isAi = aiGrades[item.id] === g.id;
                    const isCandidate = isAi || (!aiItems && candidates[item.id] === g.id);
                    return (
                      <button
                        key={g.id}
                        type="button"
                        aria-pressed={on}
                        data-candidate={isCandidate ? "yes" : undefined}
                        onClick={() => choose(item.id, g.id)}
                        style={pill(
                          on,
                          isCandidate && !on ? { border: "2px dashed var(--accent)", fontWeight: 700 } : undefined,
                        )}
                      >
                        {g.letter && (
                          <span style={{ fontSize: 20, fontWeight: 700, marginRight: 6 }}>{g.letter}</span>
                        )}
                        {g.label}
                        {isCandidate && (
                          <span style={{ marginLeft: 6, fontSize: 13, fontWeight: 700, opacity: 0.85 }}>{isAi ? "AI" : "候補"}</span>
                        )}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    aria-pressed={value === NOT_EVALUABLE}
                    onClick={() => choose(item.id, NOT_EVALUABLE)}
                    style={pill(value === NOT_EVALUABLE, {
                      fontSize: 15,
                      ...(value === NOT_EVALUABLE
                        ? { background: "var(--heading)", borderColor: "var(--heading)" }
                        : { color: "var(--dim)" }),
                    })}
                  >
                    評価できない
                  </button>
                </div>
                {aiByItem[item.id] && (
                  <p
                    data-testid="ai-reason"
                    className="text-base leading-relaxed"
                    style={{ color: aiMissed ? "#C1272D" : "var(--dim)" }}
                  >
                    AI：{aiByItem[item.id]!.grade === NOT_EVALUABLE ? "画像から判断できません。" : ""}
                    {aiByItem[item.id]!.reason}
                  </p>
                )}
              </div>
            );
          })}
        </section>

        <section aria-label="進み具合" className="order-4 flex flex-col gap-3">
          <p data-testid="analysis-progress" className="text-lg text-[var(--text)]">
            選んだ項目　{chosen}／{total}
          </p>
          <button
            type="button"
            disabled={chosen === 0}
            onClick={onNext}
            className="min-h-16 rounded-[var(--radius)] bg-[var(--accent)] px-5 text-xl font-bold text-white disabled:opacity-40"
          >
            次へ：レポート
          </button>
          <button
            type="button"
            onClick={onBack}
            className="min-h-14 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-5 text-lg text-[var(--text)]"
          >
            画像に戻る
          </button>
        </section>
      </div>

      <div className="contents lg:order-2 lg:block lg:min-h-0">
        <figure
          className="order-2 flex flex-col overflow-hidden rounded-[var(--radius)] border border-[var(--border)] lg:h-full"
          style={{ background: "var(--video-bg, #0f1b2d)" }}
        >
          {image ? (
            <FittedImage>
              {(maxHeight) => (
                <MarkedImage src={image.previewUrl} alt={`${site.name}の画像`} findings={aiResult?.findings ?? []} maxHeight={maxHeight} />
              )}
            </FittedImage>
          ) : (
            <p className="flex flex-1 items-center justify-center p-8 text-base text-white/75">画像がありません</p>
          )}
          <figcaption className="px-4 py-2 text-base font-bold text-white">
            {site.number}　{site.name}
          </figcaption>
        </figure>
        {image && compares?.[image.previewUrl] && (
          <section aria-label="前回の画像と見比べて" data-testid="analysis-compare" className="order-3 mt-3 flex flex-col gap-1">
            <h3 className="text-lg font-bold text-[var(--text)]">前回の画像と見比べて</h3>
            {compares[image.previewUrl]!.comparable && compares[image.previewUrl]!.changes.length > 0 ? (
              <AiCompareNotes compare={compares[image.previewUrl]!} numbered={false} />
            ) : (
              <p className="text-base text-[var(--dim)]">
                {compares[image.previewUrl]!.comparable
                  ? compares[image.previewUrl]!.same || compares[image.previewUrl]!.summary
                  : compares[image.previewUrl]!.summary}
              </p>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

/**
 * 右の画像の枠。パソコン・iPad の横長の画面（1024px以上）では、枠の高さが決まっているので、
 * その高さを測って画像の最大の高さにする（画像が下の場所の名前の帯にかぶらないように）。
 * それより狭い画面では、画面の高さの7割まで。
 */
function FittedImage({ children }: { children: (maxHeight: string) => React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [maxHeight, setMaxHeight] = useState("70dvh");
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const wide = window.matchMedia("(min-width: 1024px)");
    const update = () => setMaxHeight(wide.matches && el.clientHeight > 0 ? `${el.clientHeight}px` : "70dvh");
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    wide.addEventListener("change", update);
    return () => {
      observer.disconnect();
      wide.removeEventListener("change", update);
    };
  }, []);
  return (
    <div ref={ref} className="flex min-h-0 flex-1 items-center justify-center overflow-hidden">
      {children(maxHeight)}
    </div>
  );
}
