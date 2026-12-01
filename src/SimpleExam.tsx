// 一般検査モードの「新しい観察」画面。
//
// 一般検査は、入力を対象者の名前だけに絞り、撮影 → AI解析 → 28種の結果 →
// レポートを最小の操作で進めるための画面。室温・安静時間などの撮影条件、
// 流れ／色の印象、臨床フラグの手入力、まとめ欄といった細かい入力は
// 研究用モード（従来のフォーム）でのみ扱う。
//
// AI解析は主役として大きく置く：動画があれば等間隔に最大4フレームを
// 切り出し、静止画も加えて（合計最大5枚）1枚ずつ解析し、結果を集約する
// （src/aiAnalysis.ts）。集約結果は所見のパターン選択の下書きとして入り、
// スタッフは外す／足すことができるが、基本はAIの結果で進む。

import { PatternReviewNote, PatternSourceMark } from "./PatternReviewNote";
import { patternReviewOf } from "./patternReview";
import { useEffect, useRef, useState } from "react";
import { ConsentFields } from "./ConsentFields";
import { DensityFieldsPanel } from "./DensityFieldsPanel";
import {
  representativeMeasurement,
  summarizeFields,
  type FieldCounts,
} from "./densityFields";
import { useVideoStill, VideoStillNote } from "./VideoStill";
import { CustomerPicker, usePreselectedCustomer } from "./CustomerPicker";
import type { CustomerRecord } from "./customer";
import {
  AI_CONSENT_NEEDED,
  canUseAi,
  UNCONFIRMED_CONSENT,
  type ConsentState,
} from "./consent";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, describeFirebaseError, type AiPatternCandidate } from "./api";
import { AiTierSelector, aiButtonLabel, useAiExam } from "./ProMode";
import {
  CaptureControls,
  CaptureIntro,
  CaptureMediaDisplay,
  useCapturePanel,
} from "./CapturePanel";
import { AnnotatedImage, type AnnotationItem } from "./AnnotatedImage";
import { PatternDiagram } from "./PatternDiagram";
import {
  captureFramesFromVideoUrl,
  captureSharpestFramesFromVideoUrl,
  type CapturedImage,
  type CapturedVideo,
} from "./camera";
import {
  aggregateCandidates,
  MAX_DRAFT_PATTERNS,
  type AggregatedCandidate,
  type AnalyzedImageInput,
} from "./aiAnalysis";
import { capillaryPatternByCode, capillaryPatterns, patternNumberByCode } from "./patterns";

/** この画面から遷移できる行き先だけに絞った遷移関数。 */
export type SimpleGo = (
  v: { kind: "list" } | { kind: "report"; id: string },
) => void;

const confidenceLabels: Record<AiPatternCandidate["confidence"], string> = {
  high: "高",
  medium: "中",
  low: "低",
};

/** AI解析で対象にする画像の総数の上限（動画フレーム最大4＋静止画）。 */
const MAX_ANALYZE_IMAGES = 5;
/** 動画から切り出すフレーム数の上限。 */
const MAX_VIDEO_FRAMES = 4;

/**
 * 選択されたパターンから臨床フラグを立てる対応表。
 * 一般検査では臨床フラグの手入力欄を出さないため、AI（またはスタッフ）が
 * 選んだ形に対応するフラグを保存時に自動で立てる。
 * tissue_proliferation は臨床フラグ「分枝」に対応する形として定義されている。
 */
function flagsFromPatterns(patterns: string[]) {
  return {
    flagGiant: patterns.includes("giant"),
    flagHemorrhage: patterns.includes("hemorrhage"),
    flagLoss: patterns.includes("capillary_loss"),
    flagRamified:
      patterns.includes("branching_neo") ||
      patterns.includes("tissue_proliferation"),
  };
}

export function SimpleNewScreen({
  go,
  customerId,
}: {
  go: SimpleGo;
  /** 顧客の画面から来たときの顧客ID（最初から選んだ状態にする）。 */
  customerId?: string;
}) {
  const queryClient = useQueryClient();
  const [customer, setCustomer] = useState<CustomerRecord | null>(null);
  usePreselectedCustomer(customerId, setCustomer);
  const [consent, setConsent] = useState<ConsentState>(UNCONFIRMED_CONSENT);
  // 画像（視野）ごとの、本数を数えた記録・評価できないとした記録（鍵は画像のプレビューURL）。
  const [fieldCounts, setFieldCounts] = useState<FieldCounts>({});
  const [images, setImages] = useState<CapturedImage[]>([]);
  const [primaryIndex, setPrimaryIndex] = useState(0);
  const [video, setVideo] = useState<CapturedVideo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cap = useCapturePanel({
    images,
    primaryIndex,
    onChange: (next, nextPrimary) => {
      setImages(next);
      setPrimaryIndex(nextPrimary);
    },
    video,
    onVideoChange: setVideo,
  });

  // 動画から、いちばん鮮明な場面を切り出して代表画像にする（VideoStill.tsx）。
  const still = useVideoStill({
    video,
    images,
    setImages,
    setPrimaryIndex,
    failureHint: "静止画も撮影すると、レポートに画像が残ります。",
  });

  /* ================= AI解析 ================= */

  const aiExam = useAiExam("capillary");
  // レポートの文章（AIの下書きを、スタッフが直せる）。保存すると「所見のまとめ」「アドバイス」に載る。
  const [summaryText, setSummaryText] = useState("");
  const [adviceText, setAdviceText] = useState("");
  const [aiPhase, setAiPhase] = useState<
    "idle" | "working" | "done" | "not-configured" | "error"
  >("idle");
  const [aiProgress, setAiProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [aggregated, setAggregated] = useState<AggregatedCandidate[]>([]);
  const [selectedPatterns, setSelectedPatterns] = useState<string[]>([]);
  // AIが初めに選んだ形（スタッフがどこを直したかを比べ、保存のときに残す）。
  const [aiPatterns, setAiPatterns] = useState<string[] | null>(null);
  const [gridOpen, setGridOpen] = useState(false);

  const togglePattern = (code: string) => {
    setSelectedPatterns((current) =>
      current.includes(code)
        ? current.filter((c) => c !== code)
        : [...current, code],
    );
  };

  const handleAnalyze = async () => {
    // 同意の記録が無いときは、画像を外へ送らない（ボタンも押せないが、ここでも止める）。
    if (!canUseAi(consent)) return;
    if (aiPhase === "working") return;
    setError(null);
    setAiNote(null);

    // 解析対象の組み立て：動画フレーム（最大4枚）を先に、静止画を続けて、
    // 合計最大5枚まで。
    const targets: AnalyzedImageInput[] = [];
    if (video) {
      try {
        // 動画の中で鮮明な場面を選んで解析する（選べないときは等間隔に切り出す）。
        const frames = await captureSharpestFramesFromVideoUrl(
          video.previewUrl,
          MAX_VIDEO_FRAMES,
        )
          .then((r) => r.frames.map((f) => f.image))
          .catch(() => captureFramesFromVideoUrl(video.previewUrl, MAX_VIDEO_FRAMES));
        targets.push(...frames);
      } catch {
        // フレーム切り出しに失敗したら、静止画だけで続ける。
      }
    }
    for (const img of images) {
      if (targets.length >= MAX_ANALYZE_IMAGES) break;
      targets.push({
        previewUrl: img.previewUrl,
        dataBase64: img.dataBase64,
        mimeType: img.mimeType,
      });
    }
    if (targets.length === 0) {
      setAiPhase("error");
      setAiNote(
        "画像も動画もありません。撮影するか、ファイルから取り込んでから解析してください。",
      );
      return;
    }

    // 高精度（クレジットを使う）のときは、先に解析の分を引いて引換券をもらう。足りなければここで止める。
    let proExamId: string | null = null;
    try {
      proExamId = await aiExam.ensure("analysis");
    } catch (e) {
      setAiPhase("error");
      setAiNote(describeFirebaseError(e));
      return;
    }

    setAiPhase("working");
    setAiProgress({ done: 0, total: targets.length });
    const perImage: { previewUrl: string; candidates: AiPatternCandidate[] }[] =
      [];
    let failures = 0;
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      try {
        const res = await api.analyzeImagePatterns({
          image: { dataBase64: target.dataBase64, mimeType: target.mimeType },
          proExamId,
        });
        if (!res.configured) {
          await aiExam.release(proExamId, false);
          setAiPhase("not-configured");
          setAiProgress(null);
          return;
        }
        perImage.push({
          previewUrl: target.previewUrl,
          // サーバー側で正規コードへの照合は済んでいるが、表示側でも守る。
          candidates: res.candidates.filter((c) => capillaryPatternByCode[c.code]),
        });
      } catch {
        failures += 1;
      }
      setAiProgress({ done: i + 1, total: targets.length });
    }
    setAiProgress(null);
    // 1枚も解析できなかった高精度の回は、クレジットを戻す。
    await aiExam.release(proExamId, perImage.length > 0);
    if (perImage.length > 0) aiExam.setAnalyzedTier(aiExam.effectiveTier);

    if (perImage.length === 0) {
      setAiPhase("error");
      setAiNote(
        proExamId
          ? "AI解析ができませんでした。高精度の分のクレジットは戻しました。通信状態を確認して、もう一度お試しください。"
          : "AI解析ができませんでした。通信状態を確認して、もう一度お試しください。",
      );
      return;
    }

    const result = aggregateCandidates(perImage);
    setAggregated(result);
    // 集約結果の上位を、AIの判定として初めの選択に入れる。スタッフは違うところだけ直す。
    const aiCodes = result.slice(0, MAX_DRAFT_PATTERNS).map((c) => c.code);
    setSelectedPatterns(aiCodes);
    setAiPatterns(aiCodes);
    if (failures > 0) {
      setAiNote(
        `${targets.length}枚のうち${failures}枚は解析できませんでした。残りの${perImage.length}枚の結果で集約しています。`,
      );
    }
    setAiPhase("done");
  };

  /* ================= レポートの文章（AIの下書き） ================= */

  const [writing, setWriting] = useState(false);
  const [writeError, setWriteError] = useState<string | null>(null);
  const writeReport = async () => {
    if (writing || !canUseAi(consent)) return;
    setWriting(true);
    setWriteError(null);
    let proExamId: string | null = null;
    try {
      proExamId = await aiExam.ensure("report");
    } catch (e) {
      setWriteError(describeFirebaseError(e));
      setWriting(false);
      return;
    }
    try {
      const flags = flagsFromPatterns(selectedPatterns);
      const res = await api.draftReportText({
        finger: "left_ring",
        densityPerMm:
          summarizeFields(
            images.map((img) => img.previewUrl),
            fieldCounts,
          ).meanDensity ?? null,
        flow: null,
        color: null,
        patterns: selectedPatterns,
        flagGiant: flags.flagGiant,
        flagHemorrhage: flags.flagHemorrhage,
        flagLoss: flags.flagLoss,
        flagRamified: flags.flagRamified,
        changeVsPrev: null,
        proExamId,
      });
      await aiExam.release(proExamId, res.configured);
      if (!res.configured) {
        setWriteError("AIはまだ設定されていません。");
      } else {
        setSummaryText(res.summary);
        setAdviceText(res.advice);
      }
    } catch (e) {
      await aiExam.release(proExamId, false);
      setWriteError(describeFirebaseError(e));
    } finally {
      setWriting(false);
    }
  };

  /* ================= 保存 ================= */

  const create = useMutation({
    mutationFn: async () => {
      return api.createObservation({
        customerId: customer?.id,
        subjectName: customer?.displayName ?? "",
        subjectId: customer?.localCode ?? undefined,
        observedAt: new Date().toISOString(),
        // 一般検査では標準の指（左手・薬指）で記録する。
        finger: "left_ring",
        restrictionsOk: false,
        consent,
        // 数えた視野の平均を、今回の本数にする。
        densityPerMm:
          summarizeFields(
            images.map((img) => img.previewUrl),
            fieldCounts,
          ).meanDensity ?? undefined,
        densityMeasurement:
          representativeMeasurement(
            images.map((img) => img.previewUrl),
            images[primaryIndex]?.previewUrl ?? null,
            fieldCounts,
          ) ?? undefined,
        imageCounts: images.map((img) => fieldCounts[img.previewUrl] ?? null),
        ...flagsFromPatterns(selectedPatterns),
        patterns: selectedPatterns,
        patternReview: aiPatterns ? patternReviewOf(aiPatterns, selectedPatterns) : undefined,
        summaryNote: summaryText.trim() || undefined,
        adviceMemo: adviceText.trim() || undefined,
        referralGiven: false,
        images: images.map((img) => ({
          dataBase64: img.dataBase64,
          mimeType: img.mimeType,
        })),
        primaryIndex: images.length > 0 ? primaryIndex : undefined,
        video: video
          ? {
              blob: video.blob,
              mimeType: video.mimeType,
              durationSec: video.durationSec ?? undefined,
            }
          : undefined,
      });
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["observations"] });
      go({ kind: "report", id: res.id });
    },
    onError: (e) => {
      setError(`保存できませんでした：${describeFirebaseError(e)}`);
    },
  });

  const handleSave = () => {
    if (!customer) {
      setError("顧客を選んでください。");
      return;
    }
    setError(null);
    create.mutate();
  };

  /* ================= AI結果の表示用データ ================= */

  // 注釈表示の対象画像：場所（location）つき候補を最も多く含む画像を代表にする。
  const locatedCountByUrl = new Map<string, number>();
  for (const c of aggregated) {
    if (c.location) {
      locatedCountByUrl.set(
        c.sourcePreviewUrl,
        (locatedCountByUrl.get(c.sourcePreviewUrl) ?? 0) + 1,
      );
    }
  }
  let representativeUrl: string | null = null;
  let representativeCount = 0;
  for (const c of aggregated) {
    const n = locatedCountByUrl.get(c.sourcePreviewUrl) ?? 0;
    if (n > representativeCount) {
      representativeCount = n;
      representativeUrl = c.sourcePreviewUrl;
    }
  }
  const onRepresentative = aggregated.filter(
    (c) => c.sourcePreviewUrl === representativeUrl,
  );
  const onOtherImages = aggregated.filter(
    (c) => c.sourcePreviewUrl !== representativeUrl,
  );

  const annotationItems: AnnotationItem[] = onRepresentative.flatMap((c) => {
    const p = capillaryPatternByCode[c.code];
    if (!p) return [];
    const selected = selectedPatterns.includes(c.code);
    return [
      {
        id: `simple-ai-${c.code}`,
        x: c.location?.x ?? null,
        y: c.location?.y ?? null,
        clinical: p.clinical,
        shortLabel: p.name,
        heading: `No.${patternNumberByCode[c.code] ?? "―"} ${p.name}（${c.hitFrames}/${c.totalFrames}枚で検出・確からしさ：${confidenceLabels[c.bestConfidence]}）`,
        comment: c.reason || undefined,
        statusLabel: selected ? "選択中" : undefined,
        hint: "押すと選択／解除できます。",
        selected,
        onPress: () => togglePattern(c.code),
      },
    ];
  });

  const hasClinicalSelected = selectedPatterns.some(
    (code) => capillaryPatternByCode[code]?.clinical,
  );

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-wide text-[var(--heading)]">
          新しい観察（一般検査）
        </h1>
        <button
          type="button"
          onClick={() => go({ kind: "list" })}
          className="min-h-14 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-5 text-lg text-[var(--text)]"
        >
          一覧に戻る
        </button>
      </div>

      {/* lg以上：左＝操作系（カラム内スクロール）、右＝画像画面（全面）。
          lg未満：ラッパーを display:contents にして縦積み
          （名前→説明→メディア（上部sticky）→操作→AI→保存）に戻す。
          高さの差し引きは研究用の新しい観察（21.75rem）から、一般検査には
          ないステップ表示とその分の gap を引いたもの。 */}
      <div className="flex flex-col gap-8 lg:grid lg:h-[calc(100dvh-16.44rem)] lg:min-h-[400px] lg:grid-cols-[minmax(400px,470px)_minmax(0,1fr)] lg:gap-6">
        <div className="contents lg:order-1 lg:flex lg:min-h-0 lg:flex-col lg:gap-8 lg:overflow-y-auto lg:pr-1">
          <section aria-label="対象者" className="order-1 flex flex-col gap-2">
            <CustomerPicker value={customer} onChange={setCustomer} />
            <p className="text-base text-[var(--dim)]">
              日時は自動で記録されます。撮影する指は標準（左手・薬指）として記録します。
            </p>
            <ConsentFields
              value={consent}
              onChange={setConsent}
              idPrefix="simple-consent"
              className="mt-2"
              compact
              customerName={customer?.displayName ?? null}
            />
          </section>
          <CaptureIntro support={cap.support} className="order-2" />
          <CaptureControls cap={cap} className="order-4" />
          <section aria-label="AI解析" className="order-5 flex flex-col gap-4">
            <h2 className="text-xl font-bold text-[var(--text)]">2. AI解析</h2>
            <p className="text-base leading-relaxed text-[var(--dim)]">
              動画と画像から28種の形を判定し、選択に入れます。画像と見比べて、違うところだけ直してください。
            </p>
            <AiTierSelector exam={aiExam} disabled={aiPhase === "working"} />
            <button
              type="button"
              disabled={
                aiPhase === "working" || (images.length === 0 && !video) || !canUseAi(consent) || !aiExam.available
              }
              onClick={() => void handleAnalyze()}
              className="min-h-20 w-full rounded-[var(--radius)] bg-[var(--accent)] px-6 text-2xl font-bold text-white shadow-[var(--shadow-card)] disabled:opacity-40"
            >
              {aiPhase === "working"
                ? aiProgress
                  ? `AIが解析しています…（${aiProgress.done}/${aiProgress.total}枚）`
                  : "AIが解析しています…"
                : aiButtonLabel(aiExam, "AI解析をする", "analysis")}
            </button>
            {!canUseAi(consent) && (
              <p role="status" className="text-base text-[var(--text)]">
                {AI_CONSENT_NEEDED}
              </p>
            )}
            {images.length === 0 && !video && (
              <p className="text-base text-[var(--dim)]">
                画像も動画もまだないため使えません。撮影するか、ファイルから取り込んでください。
              </p>
            )}
            {aiPhase === "not-configured" && (
              <p className="text-base text-[var(--text)]">
                AI解析はまだ設定されていません。
              </p>
            )}
            {aiPhase === "error" && aiNote && (
              <p role="alert" className="text-base font-medium text-[var(--alert)]">
                {aiNote}
              </p>
            )}
            {aiPhase === "done" && aiNote && (
              <p className="text-base text-[var(--dim)]">{aiNote}</p>
            )}
            {aiPhase === "done" && aggregated.length === 0 && (
              <p className="text-lg text-[var(--text)]">
                AIから候補は提示されませんでした。下の「28種から選び直す」から手で選ぶか、研究用モードで詳しく記録してください。
              </p>
            )}

            {aiPhase === "done" && aggregated.length > 0 && (
              <div className="flex flex-col gap-4">
                <p className="text-base leading-relaxed text-[var(--text)]">
                  AIの所見です（{aggregated[0]?.totalFrames ?? 0}
                  枚の画像から集約）。上位{MAX_DRAFT_PATTERNS}
                  件を、AIの判定として選んだ状態にしています。画像と見比べて、違うところだけ外したり足したりしてください。
                </p>
                {representativeUrl && (
                  <AnnotatedImage
                    imageUrl={representativeUrl}
                    imageAlt="AI解析の代表画像（番号マーカーつき）"
                    items={annotationItems}
                    listLabel="AIの所見（番号つき）"
                  />
                )}
                {onOtherImages.length > 0 && (
                  <ul className="flex flex-col gap-2" aria-label="AIの所見（別の画像で検出）">
                    {onOtherImages.map((c) => {
                      const p = capillaryPatternByCode[c.code];
                      if (!p) return null;
                      const selected = selectedPatterns.includes(c.code);
                      return (
                        <li key={c.code}>
                          <button
                            type="button"
                            aria-pressed={selected}
                            onClick={() => togglePattern(c.code)}
                            className={`flex min-h-14 w-full flex-col gap-1 rounded-[var(--radius)] border-2 p-3 text-left ${
                              selected
                                ? "border-[var(--accent)] bg-[var(--accent-bg)]"
                                : "border-[var(--border-strong)] bg-[var(--surface)]"
                            }`}
                          >
                            <span className="flex flex-wrap items-center gap-2 text-lg font-bold text-[var(--text)]">
                              No.{patternNumberByCode[c.code] ?? "―"} {p.name}
                              <span className="rounded-full border border-[var(--border-strong)] px-2 py-0.5 text-sm font-bold text-[var(--accent-strong)]">
                                {c.hitFrames}/{c.totalFrames}枚で検出・確からしさ：
                                {confidenceLabels[c.bestConfidence]}
                              </span>
                              {selected && (
                                <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-sm font-bold text-white">
                                  選択中
                                </span>
                              )}
                            </span>
                            {c.reason && (
                              <span className="text-base leading-relaxed text-[var(--dim)]">
                                {c.reason}
                              </span>
                            )}
                            <span className="text-sm text-[var(--dim)]">
                              押すと選択／解除できます。
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {/* 選択中のパターンと、手で直すための入口 */}
            <div className="flex flex-col gap-3">
              <p className="text-lg font-bold text-[var(--text)]">
                選択中の形：{selectedPatterns.length}件
              </p>
              <PatternReviewNote aiCodes={aiPatterns} patterns={selectedPatterns} />
              {selectedPatterns.length > 0 && (
                <div className="flex flex-wrap gap-2" aria-label="選択中のパターン">
                  {selectedPatterns.map((code) => {
                    const p = capillaryPatternByCode[code];
                    if (!p) return null;
                    return (
                      <span
                        key={code}
                        className="flex items-center gap-1 rounded-full border border-[var(--accent)] bg-[var(--accent-bg)] py-0.5 pl-3 pr-0.5"
                      >
                        <span className="text-base font-bold text-[var(--accent-strong)]">
                          No.{patternNumberByCode[code] ?? "―"} {p.name}
                        </span>
                        <PatternSourceMark code={code} aiCodes={aiPatterns} />
                        <button
                          type="button"
                          aria-label={`${p.name}の選択を外す`}
                          onClick={() => togglePattern(code)}
                          className="flex h-11 w-11 items-center justify-center rounded-full text-xl leading-none text-[var(--accent-strong)]"
                        >
                          ×
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}
              {hasClinicalSelected && (
                <p className="rounded-[var(--radius)] bg-[var(--alert-bg)] p-3 text-base leading-relaxed text-[var(--text)]">
                  臨床フラグに当たる形が含まれています。レポートでは受診案内の対象として扱われます。
                  {selectedPatterns.some((code) => aiPatterns?.includes(code) && capillaryPatternByCode[code]?.clinical) &&
                    "AIが選んだ形です。受診をすすめる内容になるので、画像でよく確かめてください。"}
                </p>
              )}
              <button
                type="button"
                aria-expanded={gridOpen}
                onClick={() => setGridOpen((v) => !v)}
                className="min-h-14 self-start rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] px-5 text-lg font-bold text-[var(--accent-strong)]"
              >
                {gridOpen ? "28種の一覧を閉じる" : "28種から選び直す"}
              </button>
              {gridOpen && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {capillaryPatterns.map((pattern) => {
                    const selected = selectedPatterns.includes(pattern.code);
                    return (
                      <button
                        key={pattern.code}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => togglePattern(pattern.code)}
                        className={`relative flex min-h-14 flex-col gap-2 rounded-[var(--radius)] border-2 p-3 text-left ${
                          selected
                            ? "border-[var(--accent)] bg-[var(--accent-bg)]"
                            : "border-[var(--border)] bg-[var(--surface)]"
                        }`}
                      >
                        {pattern.clinical && (
                          <span
                            aria-hidden
                            title="臨床フラグ対応"
                            className="absolute right-2 top-2 z-10 h-3.5 w-3.5 rounded-full border-2 border-white bg-[var(--alert)] shadow"
                          />
                        )}
                        {selected && (
                          <span
                            aria-hidden
                            className="absolute left-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-[var(--accent)] text-base font-bold text-white shadow"
                          >
                            ✓
                          </span>
                        )}
                        <PatternDiagram
                          code={pattern.code}
                          title={`${pattern.name}の模式図`}
                          className={`h-24 w-full rounded border ${
                            selected ? "border-[var(--accent)]" : "border-[var(--border)]"
                          }`}
                        />
                        <span className="text-base font-bold leading-snug text-[var(--text)] sm:text-lg">
                          No.{patternNumberByCode[pattern.code] ?? "―"} {pattern.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
          <section aria-label="本数" className="order-5 flex flex-col gap-3">
            <h2 className="text-xl font-bold text-[var(--text)]">3. 本数を数える</h2>
            <DensityFieldsPanel
              images={images.map((img, i) => ({
                key: img.previewUrl,
                url: img.previewUrl,
                frame: img.frame ?? null,
                isPrimary: i === primaryIndex,
              }))}
              value={fieldCounts}
              onChange={setFieldCounts}
            />
          </section>
          <section aria-label="レポートの文章" data-testid="report-text" className="order-5 flex flex-col gap-3">
            <h2 className="text-xl font-bold text-[var(--text)]">4. レポートの文章（任意）</h2>
            <p className="text-base text-[var(--dim)]">
              選んだ形と本数から、AIが「所見のまとめ」と「アドバイス」の下書きを書きます。直してから保存してください。書かなくても、レポートには「今回の目安」が出ます。
            </p>
            {aiExam.live && (
              <p className="text-base text-[var(--text)]" data-testid="report-text-tier">
                料金の段：<strong>{aiExam.tier === "pro" ? "高精度" : "標準"}</strong>（上の「2. AI解析」で選べます）
                {aiExam.effectiveTier === "pro" && "。上位のAIが、この方の結果をくわしく読み解いて書きます。"}
              </p>
            )}
            <button
              type="button"
              data-testid="draft-run"
              disabled={!canUseAi(consent) || !aiExam.available || writing || selectedPatterns.length === 0}
              onClick={() => void writeReport()}
              className="min-h-14 self-start rounded-[var(--radius)] bg-[var(--accent)] px-5 text-lg font-bold text-white disabled:opacity-40"
            >
              {writing
                ? "AIが書いています…"
                : aiButtonLabel(aiExam, summaryText ? "AIで書き直す" : "AIでレポートの文章を書く", "report")}
            </button>
            {selectedPatterns.length === 0 && (
              <p className="text-base text-[var(--dim)]">先に形を選ぶと、書けるようになります。</p>
            )}
            {writeError && (
              <p role="alert" className="text-lg font-medium text-[var(--alert)]">
                {writeError}
              </p>
            )}
            <label className="flex flex-col gap-1 text-base font-medium text-[var(--text)]">
              所見のまとめ（直せます）
              <textarea
                aria-label="所見のまとめ"
                value={summaryText}
                onChange={(e) => setSummaryText(e.target.value)}
                rows={6}
                className="w-full rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] p-3 text-lg text-[var(--text)]"
              />
            </label>
            <label className="flex flex-col gap-1 text-base font-medium text-[var(--text)]">
              アドバイス（直せます）
              <textarea
                aria-label="アドバイス"
                value={adviceText}
                onChange={(e) => setAdviceText(e.target.value)}
                rows={5}
                className="w-full rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] p-3 text-lg text-[var(--text)]"
              />
            </label>
          </section>
          {error && (
            <p role="alert" className="order-6 text-lg font-medium text-[var(--alert)]">
              {error}
            </p>
          )}
          <div className="sticky bottom-0 z-20 order-7 -mx-4 border-t border-[var(--border)] bg-[var(--bg)]/95 px-4 py-3 shadow-[0_-8px_16px_-12px_rgba(11,37,69,0.35)] backdrop-blur max-lg:shrink-0 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 lg:pb-1">
            <button
              type="button"
              disabled={create.isPending}
              onClick={handleSave}
              className="min-h-16 w-full rounded-[var(--radius)] bg-[var(--accent)] px-6 text-xl font-bold text-white disabled:opacity-40"
            >
              {create.isPending ? "保存しています…" : "保存してレポートを作成"}
            </button>
          </div>
        </div>
        <div className="contents lg:order-2 lg:block lg:min-h-0">
          <CaptureMediaDisplay
            cap={cap}
            className="order-3 lg:h-full"
            afterImages={<VideoStillNote still={still} className="lg:shrink-0" />}
          />
        </div>
      </div>
    </div>
  );
}
