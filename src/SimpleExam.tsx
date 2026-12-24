import { MeasurementGuide } from "./MeasurementGuide";
import { AdvicePicker } from "./MatchedAdvice";
// 一般検査モードの「新しい観察」画面。
//
// 一般検査は、入力を対象者の名前だけに絞り、撮影 → AI解析 → 28種の結果 →
// レポートを最小の操作で進めるための画面。室温・安静時間などの撮影条件、
// 流れ／色の印象、臨床フラグの手入力、まとめ欄といった細かい入力は
// 研究用モード（従来のフォーム）でのみ扱う。
//
// 選んだ代表画像を先頭に、静止画と動画の異なる画像を最大5枚解析する。

import type { TipReading } from "./tipReading";
import { matchedFrames, selectedMatches } from "./reportMatches";
import { WordingCheck } from "./WordingCheck";
import { PatternReviewNote, PatternSourceMark } from "./PatternReviewNote";
import { patternReviewOf, type AiAnalysisMeta } from "./patternReview";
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
import { useConditions, useFieldGuide } from "./FieldGuide";
import { measurements } from "./fieldReview";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, describeFirebaseError, type AiPatternCandidate, type StoredAiCompare } from "./api";
import { AiCompareNotes } from "./AiCompare";
import { FittedImage, MarkedImage } from "./MarkedImage";
import { AiTierSelector, aiButtonLabel, useAiExam } from "./ProMode";
import {
  CaptureControls,
  CaptureToolbar,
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
  analysisTargets,
  selectDraftCodes,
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

/** 前回の形と今回の形の関係を、文章の下書きに渡す言葉にする（前回が無ければ null＝初回）。 */
function changeNoteOf(prevPatterns: string[] | null, now: string[]): string | null {
  if (!prevPatterns) return null;
  const names = (codes: string[]) => codes.map((c) => capillaryPatternByCode[c]?.name ?? c).join("、") || "記録なし";
  const same = prevPatterns.length === now.length && prevPatterns.every((c) => now.includes(c));
  return same ? `前回と同じ形（${names(now)}）` : `前回の形：${names(prevPatterns)}／今回の形：${names(now)}`;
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
  const [tipReadings, setTipReadings] = useState<Record<string, TipReading>>({});
  const [fieldCounts, setFieldCounts] = useState<FieldCounts>({});
  const [images, setImages] = useState<CapturedImage[]>([]);
  const [primaryIndex, setPrimaryIndex] = useState(0);
  const [video, setVideo] = useState<CapturedVideo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cap = useCapturePanel({
    capillaryGuide: true,
    defaultAutoPhotos: true,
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
  // まとめだけをAIの下書きにする。生活のヒントは今回の記録と本人の確認に基づく。
  const [summaryText, setSummaryText] = useState("");
  const [adviceText, setAdviceText] = useState("");
  const [aiPhase, setAiPhase] = useState<
    "idle" | "working" | "done" | "not-configured" | "error"
  >("idle");
  const [aiProgress, setAiProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [imageNotes, setImageNotes] = useState<{text: string; warning: boolean}[]>([]);
  const [analyzedSource, setAnalyzedSource] = useState<string | null>(null);
  const conditions = useConditions();
  const source = JSON.stringify([conditions.fields.finger, primaryIndex, images.map(img => img.previewUrl), video?.previewUrl]);
  const [analyzedCustomer, setAnalyzedCustomer] = useState<string | null>(null);
  const changedSinceAnalysis = analyzedSource !== null && (analyzedSource !== source ||
    (analyzedCustomer !== null && analyzedCustomer !== customer?.id));
  const currentInput = useRef({ source, customerId: customer?.id, consent });
  currentInput.current = { source, customerId: customer?.id, consent };
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [poorImages, setPoorImages] = useState<Set<string>>(new Set());
  const [sourceFrames, setSourceFrames] = useState<AnalyzedImageInput[]>([]);
  useEffect(() => () => {
    for (const frame of sourceFrames) URL.revokeObjectURL(frame.previewUrl);
  }, [sourceFrames]);
  const [partialImages, setPartialImages] = useState<Set<string>>(new Set());
  const [aggregated, setAggregated] = useState<AggregatedCandidate[]>([]);
  const [selectedPatterns, setSelectedPatterns] = useState<string[]>([]);
  // AIが初めに選んだ形（スタッフがどこを直したかを比べ、保存のときに残す）。
  const [aiPatterns, setAiPatterns] = useState<string[] | null>(null);
  const [aiMeta, setAiMeta] = useState<AiAnalysisMeta | null>(null);
  const [gridOpen, setGridOpen] = useState(false);
  // 高機能：前回の画像と見比べた結果と、見比べた今回の画像（代表画像が変わったら、保存しない）。
  const [aiCompare, setAiCompare] = useState<StoredAiCompare | null>(null);
  const [compareUrl, setCompareUrl] = useState<string | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);
  const alignment = useFieldGuide(customer?.id, conditions.fields.finger, images.map(i=>i.previewUrl), cap.cameraOn);
  const prev = alignment.prev;
  const draftContext = JSON.stringify([source, customer?.id, conditions.fields, prev?.id,
    alignment.links, fieldCounts, selectedPatterns, consent]);
  const latestContext = useRef(draftContext);
  latestContext.current = draftContext;

  const readingFor = (key: string): TipReading | undefined =>
    poorImages.has(key) ? { kind: "unclear" } : tipReadings[key];

  const [manual, setManual] = useState(false);
  const [writing, setWriting] = useState(false);
  const busy = aiPhase === "working" || writing;
  const togglePattern = (code: string) => {
    if (busy) return;
    if (!manual) setManual(true);
    setSelectedPatterns((current) =>
      current.includes(code)
        ? current.filter((c) => c !== code)
        : [...current, code],
    );
  };

  const [writeError, setWriteError] = useState<string | null>(null);
  const pendingDraft = useRef<{ codes: string[]; tier: string } | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; pendingDraft.current = null; };
  }, []);

  const handleAnalyze = async () => {
    // 同意の記録が無いときは、画像を外へ送らない（ボタンも押せないが、ここでも止める）。
    if (manual || !customer || !canUseAi(consent) || !aiExam.available || busy) return;
    if ((selectedPatterns.length || summaryText.trim()) &&
        !window.confirm("形と所見のまとめを作り直しますか？ 解析に成功すると、今の選択と文章を置き換えます。")) return;
    setWriteError(null);

    const stillCurrent = () => mounted.current && currentInput.current.source === source &&
      currentInput.current.customerId === customer?.id && canUseAi(currentInput.current.consent);
    const cancelChanged = () => {
      setAiProgress(null);
      setAiPhase("error");
      setImageNotes([]);
      setAiCompare(null);
      setAiNote("画像・お客様・同意のいずれかが変わりました。内容を確認して再解析してください。");
    };
    setError(null);
    setAiPhase("working");
    setImageNotes([]);
    setAiProgress(null);
    setAiNote(null);
    setAiCompare(null);
    setCompareUrl(null);
    setCompareError(null);

    const frames: AnalyzedImageInput[] = [];
    if (video) {
      try {
        // 動画の中で鮮明な場面を選んで解析する（選べないときは等間隔に切り出す）。
        const extracted = await captureSharpestFramesFromVideoUrl(
          video.previewUrl,
          MAX_VIDEO_FRAMES,
        )
          .then((r) => r.frames.map((f) => f.image))
          .catch(() => captureFramesFromVideoUrl(video.previewUrl, MAX_VIDEO_FRAMES));
        frames.push(...extracted);
      } catch {
        // フレーム切り出しに失敗したら、静止画だけで続ける。
      }
    }
    if (!stillCurrent()) {
      for (const frame of frames) URL.revokeObjectURL(frame.previewUrl);
      return cancelChanged();
    }
    setSourceFrames(frames);
    const targets = analysisTargets(images, primaryIndex, frames);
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

    const readings: typeof imageNotes = [];
    const partial = new Set<string>();
    const poor = new Set<string>();
    setAiProgress({ done: 0, total: targets.length });
    const perImage: { previewUrl: string; candidates: AiPatternCandidate[] }[] =
      [];
    let failures = 0;
    // 写りが悪いとAIが判断した画像（形を選ばない。集約の枚数にも入れない）。
    let unclear = 0;
    let meta: AiAnalysisMeta | null = null;
    for (let i = 0; i < targets.length; i++) {
      if (!stillCurrent()) break;
      const target = targets[i];
      const photoIndex = images.findIndex(img => img.previewUrl === target.previewUrl);
      const label = photoIndex < 0 ? "動画の場面 " + (frames.indexOf(target) + 1)
        : (photoIndex === primaryIndex ? "代表写真 " : "写真 ") + (photoIndex + 1);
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
        if (!meta && (res.promptVersion || res.model)) meta = { promptVersion: res.promptVersion, model: res.model };
        const qualityLabel = res.quality === "poor" ? "不鮮明のため除外"
          : res.quality === "partial" ? "一部のみ読み取り" : "解析済み";
        readings.push({
          text: [label + "（" + qualityLabel + "）", res.qualityNote, ...(res.quality === "poor" ? [] : res.observations ?? [])].filter(Boolean).join(" "),
          warning: res.quality === "poor" || res.quality === "partial",
        });
        if (res.quality === "poor") {
          poor.add(target.previewUrl);
          unclear += 1;
          continue;
        }
        if (res.quality === "partial") partial.add(target.previewUrl);
        perImage.push({
          previewUrl: target.previewUrl,
          // サーバー側で正規コードへの照合は済んでいるが、表示側でも守る。
          candidates: res.candidates.filter((c) => capillaryPatternByCode[c.code]),
        });
      } catch {
        failures += 1;
        readings.push({text: label + "（解析に失敗）", warning: true});
      } finally {
        setAiProgress({ done: i + 1, total: targets.length });
      }
    }
    if (!stillCurrent()) {
      await aiExam.release(proExamId, perImage.length > 0);
      return cancelChanged();
    }
    setImageNotes(readings);
    setPoorImages(poor);
    setAiProgress(null);
    // 高機能：前回の代表画像と、今回の代表画像を見比べる（前回の記録があるときだけ）。
    const current = images[primaryIndex];
    if (stillCurrent() && perImage.length > 0 && aiExam.effectiveTier === "pro" && prev?.imagePath && current &&
        !poor.has(current.previewUrl) && prev.consent?.aiAnalysis === "granted") {
      try {
        const before = await api.fetchStoredImageInput(prev.imagePath);
        if (stillCurrent() && before.dataBase64) {
          const cmp = await api.compareImages({
            target: "capillary",
            previous: before,
            current: { dataBase64: current.dataBase64, mimeType: current.mimeType },
            proExamId,
          });
          if (cmp.configured) {
            const { configured: _c, ...rest } = cmp;
            void _c;
            setAiCompare({ ...rest, previousId: prev.id, previousObservedAt: prev.observedAt });
            setCompareUrl(current.previewUrl);
          }
        }
      } catch (e) {
        setCompareError(`前回の画像と見比べられませんでした：${describeFirebaseError(e)}`);
      }
    }
    // 1枚も解析できなかった高精度の回は、クレジットを戻す。
    await aiExam.release(proExamId, perImage.length > 0);
    if (!stillCurrent()) return cancelChanged();
    if (perImage.length > 0) aiExam.setAnalyzedTier(aiExam.effectiveTier);

    if (perImage.length === 0 && unclear > 0) {
      setAiPhase("error");
      setAiNote("写りが不鮮明で、AIは形を選びませんでした。ピントを合わせて撮り直してください。");
      return;
    }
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
    const aiCodes = selectDraftCodes(result);
    if (!aiCodes.length) {
      setAiPhase("error");
      setAiNote("形を特定できませんでした。撮り直すか、手動モードで記録してください。");
      return;
    }
    setAnalyzedSource(source);
    setAnalyzedCustomer(customer?.id ?? null);
    setAggregated(result);
    setPartialImages(partial);
    // 集約結果の上位を、AIの判定として初めの選択に入れる。スタッフは違うところだけ直す。
    setSelectedPatterns(aiCodes);
    setSummaryText("");
    pendingDraft.current = { codes: aiCodes, tier: aiExam.effectiveTier };
    setAiPatterns(aiCodes);
    setAiMeta(meta);
    const notes: string[] = [];
    if (failures > 0) notes.push(`${failures}枚は解析できませんでした。`);
    if (unclear > 0) notes.push(`${unclear}枚は写りが不鮮明なため使っていません。`);
    if (notes.length > 0) {
      setAiNote(`${targets.length}枚のうち、${notes.join("")}残りの${perImage.length}枚の結果で集約しています。`);
    }
    setAiPhase("done");
  };

  /* ================= レポートの文章（AIの下書き） ================= */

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
      if (!mounted.current || draftContext !== latestContext.current) {
        await aiExam.release(proExamId, false);
        setWriteError("撮影内容が変わりました。確認してから文章を作成してください。");
        return;
      }
      const flags = flagsFromPatterns(selectedPatterns);
      const past = prev ? measurements(prev) : null;
      const matchedPrimary = alignment.links.some(p => p.before === prev?.imagePath && p.after === images[primaryIndex]?.previewUrl);
      const evidence = alignment.links.flatMap(pair => {
        const a = past?.get(pair.before);
        const b = fieldCounts[pair.after];
        if (!a || b?.status !== "counted" || a.lengthMm.toFixed(2) !== b.measurement.lengthMm.toFixed(2) ||
          !a.calibrationSource || !b.measurement.calibrationSource || a.calibrationSource === "saved" ||
          b.measurement.calibrationSource === "saved" || !prev ||
          conditions.fields.roomTempC !== prev.roomTempC || conditions.fields.restMinutes !== prev.restMinutes ||
          !conditions.fields.restrictionsOk || !prev.restrictionsOk ||
          a.frame?.cameraZoom !== b.measurement.frame?.cameraZoom || a.frame?.fraction !== b.measurement.frame?.fraction) return [];
        return ["位置確認済みの今回の画像" + (1+images.findIndex(i=>i.previewUrl === pair.after)) +
          "で見えた本数は前回" + a.densityPerMm + "本/mm、今回" + b.measurement.densityPerMm + "本/mm"];
      });
      if (!evidence.length) evidence.push("同じ場所・条件での本数比較は未確認。増減は述べず今回の観察だけを記載");
      const res = await api.draftReportText({
        finger: conditions.fields.finger,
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
        changeNote: prev ? [
          changeNoteOf(prev.patterns, selectedPatterns),
          ...evidence,
        ].filter(Boolean).join("。") : null,
        compareNotes: prev && matchedPrimary && !changedSinceAnalysis && aiCompare?.comparable &&
          aiCompare.previousId === prev.id && compareUrl === images[primaryIndex]?.previewUrl
          ? [...aiCompare.changes.map(c=>c.text), aiCompare.same].filter(Boolean) : [],
        proExamId,
      });
      await aiExam.release(proExamId, res.configured);
      if (!mounted.current || draftContext !== latestContext.current) {
        setWriteError("撮影内容が変わったため、文章を反映しませんでした。");
      } else if (!res.configured) {
        setWriteError("AIはまだ設定されていません。");
      } else {
        setSummaryText(res.summary);
        // AIの自由記載のアドバイスをお渡し用の提案には転記しない。
      }
    } catch (e) {
      await aiExam.release(proExamId, false);
      setWriteError(describeFirebaseError(e));
    } finally {
      setWriting(false);
    }
  };

  // 最新の形・前回比較が反映された後に、同じ検査について一度だけ続行する。
  useEffect(() => {
    const job = pendingDraft.current;
    if (!job || aiPhase !== "done") return;
    pendingDraft.current = null;
    if (manual || !customer || changedSinceAnalysis || !canUseAi(consent) ||
        !aiExam.available || aiExam.effectiveTier !== job.tier ||
        selectedPatterns !== job.codes || summaryText) {
      setWriteError("内容が変わったため文章の作成を止めました。記録を確認してください。");
      return;
    }
    void writeReport();
  }, [aiPhase, selectedPatterns]);

  /* ================= 保存 ================= */

  const create = useMutation({
    mutationFn: async () => {
      const matches = aiPhase === "done" && !changedSinceAnalysis && canUseAi(consent)
        ? selectedMatches(aggregated, selectedPatterns, partialImages) : [];
      const frameImages = video ? matchedFrames(sourceFrames, matches) : [];
      return api.createObservation({
        patternMatches: matches,
        customerId: customer?.id,
        subjectName: customer?.displayName ?? "",
        subjectId: customer?.localCode ?? undefined,
        observedAt: new Date().toISOString(),
        ...conditions.fields,
        fieldLinks: alignment.links,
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
        patternReview: aiPatterns && !changedSinceAnalysis ? patternReviewOf(aiPatterns, selectedPatterns, aiMeta) : undefined,
        aiCompare: !changedSinceAnalysis && aiCompare && compareUrl === images[primaryIndex]?.previewUrl ? aiCompare : undefined,
        summaryNote: summaryText.trim() || undefined,
        adviceMemo: adviceText.trim() || undefined,
        referralGiven: false,
        images: [
          ...images.map(img => ({
            tipReading: readingFor(img.previewUrl),
            frame: img.frame,
            sourceKey: img.previewUrl, dataBase64: img.dataBase64, mimeType: img.mimeType,
          })),
          ...frameImages.map(img => ({
            sourceKey: img.previewUrl, dataBase64: img.dataBase64, mimeType: img.mimeType,
            patternFrame: img.patternFrame,
          })),
        ],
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
      void queryClient.invalidateQueries({ queryKey: ["previous-capillary"] });
      go({ kind: "report", id: res.id });
    },
    onError: (e) => {
      setError(`保存できませんでした：${describeFirebaseError(e)}`);
    },
  });

  const handleSave = () => {
    if (cap.recording || cap.busy || create.isPending || create.isSuccess) return;
    if (changedSinceAnalysis && !manual) {
      setError("前の解析結果が残っています。再解析するか、手動モードで内容を確認してください。");
      return;
    }
    if (!customer) {
      setError("お客様を選んでください。");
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
        selected,
        onPress: () => togglePattern(c.code),
      },
    ];
  });

  const mediaReady = images.length > 0 || !!video;
  const locked = busy || create.isPending || create.isSuccess || cap.guide.running || cap.recording || cap.busy;
  const price = (["analysis", "report"] as const).reduce((total, step) =>
    total + (aiExam.paidFor(step) ? 0 : aiExam.priceOf(step)), 0);
  const missingCount=summarizeFields(images.map(i=>i.previewUrl),fieldCounts).meanDensity==null;
  const hasClinicalSelected = selectedPatterns.some(
    (code) => capillaryPatternByCode[code]?.clinical,
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold tracking-wide text-[var(--heading)]">
          検査をはじめる
        </h1>
        <CaptureToolbar cap={cap} />
        <MeasurementGuide/>
        <button
          type="button"
          onClick={() => go({ kind: "list" })}
          className="min-h-11 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 text-base text-[var(--text)]"
        >
          検査履歴に戻る
        </button>
      </div>

      {/* lg以上：左＝操作系（カラム内スクロール）、右＝画像画面（全面）。
          lg未満：ラッパーを display:contents にして縦積み
          （名前→説明→メディア（上部sticky）→操作→AI→保存）に戻す。
          高さの差し引きは研究用の新しい観察（21.75rem）から、一般検査には
          ないステップ表示とその分の gap を引いたもの。 */}
      <div className="flex flex-col gap-5 lg:grid lg:h-[calc(100dvh-9.25rem)] lg:min-h-[400px] lg:grid-cols-[352px_minmax(0,1fr)] lg:gap-4">
        <div className="contents lg:order-1 lg:flex lg:min-h-0 lg:flex-col lg:gap-4 lg:overflow-y-auto lg:pr-1">
          <section aria-label="対象者" className="order-1 flex flex-col gap-2">
            <CustomerPicker value={customer} onChange={c=>{if(c?.id!==customer?.id)setAdviceText("");setCustomer(c);}} />
            <ConsentFields
              value={consent}
              onChange={setConsent}
              idPrefix="simple-consent"
              className="mt-0"
              compact
              customer={customer}
            />
          </section>
          <CaptureIntro support={cap.support} className="order-2" />
          <div className="order-4 grid gap-2">
            {conditions.panel}
            {alignment.panel}
          </div>
          <CaptureControls cap={cap} className="order-4" />
          <section id="exam-shapes" aria-label="記録方法" className="order-5 flex flex-col gap-3">
            <h2 className="text-xl font-bold text-[var(--text)]">2. 記録方法</h2>
            <div role="group" aria-label="記録モード" className="grid grid-cols-2 gap-2">
              {[false, true].map(value => (
                <button key={String(value)} type="button" aria-pressed={manual === value}
                  disabled={locked} onClick={() => setManual(value)}
                  className={`min-h-14 rounded-[var(--radius)] border text-lg font-bold disabled:opacity-60 ${manual === value
                    ? "border-[var(--heading)] bg-[var(--heading)] text-white"
                    : "border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)]"}`}>
                  {value ? "手動モード" : "全自動モード"}
                </button>
              ))}
            </div>
            {manual ? <p>形を選び、写真に印を付けて本数を記録します。所見も入力できます。</p> : <>
              <p>写真から本数の候補を表示します。AIで形の判定と所見の下書きをまとめて作成します。</p>
              {mediaReady && <>
                <AiTierSelector exam={aiExam} disabled={locked} />
                {!customer ? <p>お客様を選んでください。</p> :
                  !canUseAi(consent) ? <p role="status">{AI_CONSENT_NEEDED} 手動でも記録できます。</p> :
                  !aiExam.available ? <p>AIを利用できないときは手動モードで記録できます。</p> : <>
                    {aiExam.live && !aiExam.ownAi && <p>今回の追加料金は最大{price.toLocaleString("ja-JP")}円です（解析と文章作成の合計）。</p>}
                    <button type="button" disabled={locked} onClick={() => void handleAnalyze()}
                      className="min-h-14 w-full rounded-[var(--radius)] bg-[var(--accent)] px-5 text-lg font-bold text-white disabled:opacity-50">
                      {writing ? "所見を作成中…" : aiPhase === "working"
                        ? aiProgress ? `解析中…（${aiProgress.done}／${aiProgress.total}枚）` : "解析を準備中…"
                        : aiPhase === "done" ? "全自動で作り直す" : "全自動で下書きを作る"}
                    </button>
                  </>}
              </>}
            </>}
            {manual && changedSinceAnalysis && <p role="alert">画像またはお客様が変わりました。形と所見が今回の記録に合っているか確認してください。</p>}
            {!manual && <>
            {aiPhase === "not-configured" && (
              <p className="text-base text-[var(--text)]">
                AI解析はまだ設定されていません。手動モードで記録できます。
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
            {changedSinceAnalysis && aiPhase !== "working" && (
              <p role="alert" className="text-base font-bold text-[var(--alert)]">
                画像またはお客様が変わりました。前の画像の所見が残っているので、再解析するか選択内容を確認してください。
              </p>
            )}
            {imageNotes.length > 0 && (
              <details className="text-base text-[var(--text)]" open={imageNotes.some(line => line.warning)}>
                <summary className="cursor-pointer font-bold">画像ごとの読み取り結果（{imageNotes.length}枚）</summary>
                <ul className="mt-2 space-y-2">
                  {imageNotes.map((line, i) => <li key={i}>{line.text}</li>)}
                </ul>
              </details>
            )}
            {aiPhase === "done" && aggregated.length > 0 && (
              <div className="flex flex-col gap-4">
                <p className="text-base text-[var(--text)]">
                  画像と形を確認してください。修正は手動モードでできます。
                </p>
                {representativeUrl && (
                  <AnnotatedImage
                    imageUrl={representativeUrl}
                    imageAlt="AI解析の代表画像（番号マーカーつき）"
                    items={annotationItems}
                    listLabel="AIの所見（番号つき）"
                    hideImageOnWide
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
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {aiPhase === "done" && !changedSinceAnalysis && aiCompare && compareUrl === images[primaryIndex]?.previewUrl && (
              <section aria-label="前回の画像と見比べて" data-testid="exam-compare" className="flex flex-col gap-2">
                <h3 className="text-lg font-bold text-[var(--text)]">前回の画像と見比べて</h3>
                {aiCompare.comparable && aiCompare.changes.length > 0 ? (
                  <>
                    <MarkedImage src={compareUrl} alt="今回の画像（前回との違いの場所）" findings={aiCompare.changes} maxHeight="260px" />
                    <AiCompareNotes compare={aiCompare} />
                  </>
                ) : (
                  <p className="text-base text-[var(--dim)]">{aiCompare.comparable ? aiCompare.same || aiCompare.summary : aiCompare.summary}</p>
                )}
              </section>
            )}
            {compareError && <p className="text-base text-[var(--alert)]">{compareError}</p>}

            </>}
            {/* 選択中のパターンと、手で直すための入口 */}
            <div className="flex flex-col gap-3">
              {selectedPatterns.length > 0 && (
                <p className="text-lg font-bold text-[var(--text)]">
                  選択中の形：{selectedPatterns.length}件
                </p>
              )}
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
                          disabled={busy}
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
                  受診をすすめる形が入っています。レポートが受診の案内になるので、画像でよく確かめてください。
                </p>
              )}
              {manual && <button
                type="button"
                aria-expanded={gridOpen}
                onClick={() => setGridOpen((v) => !v)}
                className="min-h-14 self-start rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] px-5 text-lg font-bold text-[var(--accent-strong)]"
              >
                {gridOpen ? "一覧を閉じる" : "28種から選ぶ"}
              </button>}
              {manual && gridOpen && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-2">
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
          {(manual || images.length > 0) && <section id="exam-counts" aria-label="本数" className="order-5 flex flex-col gap-3">
            <h2 className="text-xl font-bold text-[var(--text)]">3. {manual ? "本数を記録する" : "本数の候補を確認"}</h2>
            <p className="text-base">「数える」で先端の印を確認し、必要に応じて追加・削除します。確認した本数だけを評価に使います。</p>
            <DensityFieldsPanel
              images={images.map((img, i) => ({
                key: img.previewUrl,
                url: img.previewUrl,
                frame: img.frame ?? null,
                isPrimary: i === primaryIndex,
                tipReading: readingFor(img.previewUrl),
              }))}
              value={fieldCounts}
              onChange={setFieldCounts}
              onRead={(key, result) => setTipReadings(old => ({ ...old, [key]: result }))}
            />
            <p className="text-base">{video
              ? "録画済みです。保存後に「血流速度を測る」で血管に沿って2点を選びます。"
              : "写真の次は動画です。指を固定し、1倍で10秒間録画してください。"}</p>
          </section>}
          {(manual || summaryText || writeError || writing || aiPhase === "done") &&
          <section aria-label="レポートの文章" data-testid="report-text" className="order-5 flex flex-col gap-3">
            <h2 className="text-xl font-bold text-[var(--text)]">所見と生活のヒント</h2>
            {summaryText && !manual && <p>下書きの内容をご確認ください。手動モードで修正できます。</p>}
            {!manual && writeError && selectedPatterns.length > 0 && canUseAi(consent) && aiExam.available && !changedSinceAnalysis &&
              <button type="button" disabled={locked} onClick={() => void writeReport()}
                className="min-h-14 rounded-[var(--radius)] bg-[var(--accent)] px-5 text-lg font-bold text-white">
                {aiButtonLabel(aiExam, "文章作成を再試行", "report")}
              </button>}
            {writeError && (
              <p role="alert" className="text-lg font-medium text-[var(--alert)]">
                {writeError}
              </p>
            )}
            {(summaryText || manual) && (
              <>
            <label className="flex flex-col gap-1 text-base font-medium text-[var(--text)]">
              所見のまとめ
              <textarea
                readOnly={!manual}
                aria-label="所見のまとめ"
                value={summaryText}
                onChange={(e) => setSummaryText(e.target.value)}
                rows={6}
                className="w-full rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] p-3 text-lg text-[var(--text)]"
              />
            </label>
            <WordingCheck texts={[summaryText]} kind="capillary" />
              </>
            )}
            <AdvicePicker evidence={{
              keys:images.map(i=>i.previewUrl),counts:fieldCounts,
              density:summarizeFields(images.map(i=>i.previewUrl),fieldCounts).meanDensity,
              patterns:selectedPatterns,flagged:hasClinicalSelected
            }} value={adviceText} onChange={setAdviceText}/>
          </section>}
          {error && (
            <p role="alert" className="order-6 text-lg font-medium text-[var(--alert)]">
              {error}
            </p>
          )}
          <div className="sticky bottom-0 z-20 order-7 -mx-4 border-t border-[var(--border)] bg-[var(--bg)]/95 px-4 py-3 shadow-[0_-8px_16px_-12px_rgba(11,37,69,0.35)] backdrop-blur max-lg:shrink-0 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 lg:pb-1">
          {images.length>0 && !video && !cap.guide.running && !cap.recording && !cap.busy &&
            <p role="status" className="mb-1 text-base font-bold">次は1倍で10秒間、指を固定して録画してください。</p>}
          {!busy && images.length>0 && (missingCount || !selectedPatterns.length) && <div className="mb-2 flex flex-wrap items-baseline gap-x-3 text-base">
            <strong>写真の確認</strong>
            {!selectedPatterns.length && <button type="button" className="min-h-10 text-[var(--accent)] underline" onClick={()=>document.getElementById("exam-shapes")?.scrollIntoView({block:"start"})}>{manual ? "形を選ぶ" : "記録方法を開く"}</button>}
            {missingCount && <button type="button" className="min-h-10 text-[var(--accent)] underline" onClick={()=>document.getElementById("exam-counts")?.scrollIntoView({block:"start"})}>本数を確認する</button>}
          </div>}
            <button
              type="button"
              disabled={cap.guide.running || cap.recording || cap.busy || create.isPending || create.isSuccess || aiPhase === "working" || writing}
              onClick={handleSave}
              className="min-h-14 w-full rounded-[var(--radius)] bg-[var(--accent)] px-6 text-xl font-bold text-white disabled:opacity-40"
            >
              {busy ? (writing ? "所見を作成中…" : "形を解析中…") : cap.recording ? "録画中です…" : create.isPending ? "下書きを保存しています…" : "下書き保存して確認する"}
            </button>
          </div>
        </div>
        <div className="contents lg:order-2 lg:block lg:min-h-0">
          <CaptureMediaDisplay
            alignment={alignment.overlay}
            cap={cap}
            className="order-3 lg:h-full"
            afterImages={!cap.guide.running && <VideoStillNote still={still} className="lg:shrink-0" />}
            stageNode={
              aiPhase === "done" && !changedSinceAnalysis && representativeUrl && annotationItems.length > 0 ? (
                <FittedImage>
                  {(maxHeight) => (
                    <MarkedImage
                      src={representativeUrl}
                      alt="AI解析の代表画像（番号つき）"
                      maxHeight={maxHeight}
                      findings={annotationItems.map((a) => ({
                        text: a.heading,
                        location: a.x != null && a.y != null ? { x: a.x, y: a.y } : null,
                      }))}
                    />
                  )}
                </FittedImage>
              ) : undefined
            }
          />
        </div>
      </div>
    </div>
  );
}
