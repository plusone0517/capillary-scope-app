import { AdvicePicker } from "./MatchedAdvice";
// 所見入力フォーム（撮影の型どおりの項目）。
// 新規作成と編集で共用する。値の保持は親コンポーネント側。

import type { TipReading } from "./tipReading";
import type { PatternMatch } from "./reportMatches";
import { WordingCheck } from "./WordingCheck";
import type { AiStep } from "./credit";
import { PatternReviewNote, PatternSourceMark } from "./PatternReviewNote";
import type { AiAnalysisMeta } from "./patternReview";
import { useEffect, useRef, useState } from "react";
import { DensityFieldsPanel, type FieldImage } from "./DensityFieldsPanel";
import { summarizeFields, type FieldCounts } from "./densityFields";
import { CustomerPicker } from "./CustomerPicker";
import type { CustomerRecord } from "./customer";
import { ConsentFields } from "./ConsentFields";
import {
  AI_CONSENT_NEEDED,
  canUseAi,
  UNCONFIRMED_CONSENT,
  type ConsentState,
} from "./consent";
import {
capillaryChangeOptions,
capillaryClinicalFlagLabels,
capillaryColorImpressions,
capillaryFingers,
capillaryFlowImpressions,
capillaryPatternByCode,
capillaryPatterns,
type ClinicalFlagKey,
} from "./patterns";
import { PatternDiagram } from "./PatternDiagram";
import { AutoMeasurePanel } from "./AutoMeasurePanel";
import { AnnotatedImage, type AnnotationItem } from "./AnnotatedImage";
import {
  gasTypes,
  interventionCategories,
  interventionTimings,
} from "./trial";
import {
  describeFirebaseError,
  type AiPatternCandidate,
  type AnalyzeImagePatternsResult,
  type DraftReportTextResult,
} from "./api";

export type InterventionDraft = {
  category: string;
  gasType: string;
  detail: string;
  timing: string;
};

export function emptyIntervention(): InterventionDraft {
  return { category: "gas", gasType: "hydrogen", detail: "", timing: "between_visits" };
}

export type FindingsState = {
  /** AIが初めに選んだ形（このフォームで「AIに判定させる」を使ったときだけ。保存はしない、比べるためのもの）。 */
  aiPatterns?: string[] | null;
  patternMatches?: PatternMatch[];
  /** そのときのAIの解析の版とモデル（patternReview に一緒に残す）。 */
  aiMeta?: AiAnalysisMeta | null;
  /** 選んだ顧客。保存時はこの顧客のIDで記録する（氏名での突き合わせはしない）。 */
  customer: CustomerRecord | null;
  subjectName: string;
  subjectId: string;
  observedAtLocal: string;
  finger: string;
  roomTempC: string;
  restMinutes: string;
  restrictionsOk: boolean;
  consent: ConsentState;
  densityPerMm: string;
  /** 密度を画像の上で数えた記録。手入力で密度を書き換えたら null にする。 */
  /**
   * 画像（視野）ごとの、本数を数えた記録・評価できないとした記録。
   * 鍵は画像の鍵（新規作成ではプレビューURL、編集では保存先のパス）。
   */
  densityFields: FieldCounts;
  flow: string;
  color: string;
  flags: Record<ClinicalFlagKey, boolean>;
  patterns: string[];
  changeVsPrev: string;
  summary: string;
  adviceMemo: string;
  nextNote: string;
  referralGiven: boolean;
  // 研究用（試験）情報用（研究用モードのときだけ入力欄が出る）
  trialName: string;
  trialGroup: string;
  interventions: InterventionDraft[];
};

export function emptyFindings(observedAtLocal: string): FindingsState {
  return {
    customer: null,
    subjectName: "",
    subjectId: "",
    observedAtLocal,
    finger: "left_ring",
    roomTempC: "",
    restMinutes: "",
    restrictionsOk: false,
    consent: { ...UNCONFIRMED_CONSENT },
    densityPerMm: "",
    densityFields: {},
    flow: "",
    color: "",
    flags: { giant: false, hemorrhage: false, loss: false, ramified: false },
    patterns: [],
    changeVsPrev: "",
    summary: "",
    adviceMemo: "",
    nextNote: "",
    referralGiven: false,
    trialName: "",
    trialGroup: "",
    interventions: [],
  };
}

// パターン選択グリッドの現在の列数。
// グリッドのクラス（grid-cols-2 / sm:grid-cols-3 / lg:grid-cols-2）と
// 同じブレークポイントで判定し、説明パネルを差し込む行末を求めるために使う。
function usePatternGridColumns(): number {
  const read = (): number => {
    if (typeof window === "undefined") return 2;
    if (window.matchMedia("(min-width: 1024px)").matches) return 2;
    if (window.matchMedia("(min-width: 640px)").matches) return 3;
    return 2;
  };
  const [columns, setColumns] = useState<number>(read);
  useEffect(() => {
    const update = () => setColumns(read());
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return columns;
}

const inputClass =
  "min-h-14 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 text-lg text-[var(--text)]";
const labelClass = "flex flex-col gap-1 text-base font-medium text-[var(--text)]";

function ChipGroup<T extends string>({
  legend,
  options,
  value,
  onSelect,
}: {
  legend: string;
  options: readonly { code: T; label: string }[];
  value: string;
  onSelect: (code: string) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-base font-medium text-[var(--text)]">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((opt) => {
          const selected = value === opt.code;
          return (
            <button
              key={opt.code}
              type="button"
              aria-pressed={selected}
              onClick={() => onSelect(selected ? "" : opt.code)}
              className={`min-h-14 rounded-full px-5 text-lg font-medium ${
                selected
                  ? "bg-[var(--accent)] font-bold text-white"
                  : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** AI候補の確からしさの表示名。 */
const aiConfidenceLabels: Record<AiPatternCandidate["confidence"], string> = {
  high: "高",
  medium: "中",
  low: "低",
};

/** パターンの番号（定義順の 1〜28）。注釈一覧の「No.」表示に使う。 */
const patternNumberByCode: Record<string, number> = Object.fromEntries(
  capillaryPatterns.map((p, i) => [p.code, i + 1]),
);

export function FindingsForm({
  value,
  onChange,
  trialMode = false,
  aiImageAvailable = false,
  onAskAi,
  aiImageUrl = null,
  measureImageUrl = null,
  measureImages = [],
  onRead,
  onAnalyzing,
  calibrationUmPerPx = null,
  onDraftReport,
  aiTierSlot,
  aiLabel,
}: {
  value: FindingsState;
  onChange: (next: FindingsState) => void;
  /** 研究用モードのときだけ、試験情報（試験名・群・実施内容）の入力欄を出す。 */
  trialMode?: boolean;
  /**
   * AI候補提示（試作）の対象画像（この観察の主たる静止画1枚）があるか。
   * 新規作成では編集中のドラフト画像、編集では保存済みの主画像を指す。
   */
  aiImageAvailable?: boolean;
  /**
   * AIに候補を聞く処理（親側で対象画像を用意して Functions を呼ぶ）。
   * AI は候補を提示するだけで、選択状態はここでは変えない。
   */
  onAskAi?: () => Promise<AnalyzeImagePatternsResult>;
  /**
   * AI解析の対象にした主画像そのものの表示用URL。候補が返ったときに、
   * 元画像へ番号マーカーを重ねた注釈表示を出すために使う。
   * 新規作成ではドラフト主画像のプレビュー、編集では保存済み主画像のURL。
   */
  aiImageUrl?: string | null;
  /** 自動計測（試作）の対象になる代表画像のURL。画像が無い場合は null。 */
  measureImageUrl?: string | null;
  /** 本数を数える対象の画像（この観察の画像すべて、並び順）。 */
  measureImages?: FieldImage[];
  onRead?: (key: string, reading: TipReading) => void;
  onAnalyzing?: (busy: boolean) => void;
  /** 保存済みの較正値（μm/px）。自動計測パネルの初期値にする。 */
  calibrationUmPerPx?: number | null;
  /**
   * AIによるレポート文の下書き（試作）。現在の所見から「所見のまとめ」と
   * 「アドバイス」の下書きを作る（親側で Functions を呼ぶ）。
   * AI は下書きを作るだけで、内容の確定と保存はスタッフが行う。
   */
  onDraftReport?: () => Promise<DraftReportTextResult>;
  /** AIの料金の段（標準・高精度）の選択。AIのボタンの上に出す。 */
  aiTierSlot?: React.ReactNode;
  /** AIのボタンに出す言い方（料金つき）。 */
  aiLabel?: (base: string, step: AiStep) => string;
}) {
  const set = (patch: Partial<FindingsState>) => onChange({ ...value, ...patch });

  const togglePattern = (code: string) => {
    const has = value.patterns.includes(code);
    set({
      patterns: has
        ? value.patterns.filter((c) => c !== code)
        : [...value.patterns, code],
    });
  };

  // 説明パネルを開いているパターン。タイルやチップを押すと、そのタイルの
  // 行のすぐ下にパネルが開く。×で閉じても選択状態は変えない。
  const [openCode, setOpenCode] = useState<string | null>(null);
  const openPattern = openCode ? capillaryPatternByCode[openCode] : undefined;
  const columns = usePatternGridColumns();
  const openIndex = openPattern
    ? capillaryPatterns.findIndex((p) => p.code === openPattern.code)
    : -1;
  // パネルを差し込む位置＝開いたタイルが属する行の末尾のタイルの直後。
  const panelAfterIndex =
    openIndex >= 0
      ? Math.min(
          Math.floor(openIndex / columns) * columns + columns - 1,
          capillaryPatterns.length - 1,
        )
      : -1;

  const handleTile = (code: string) => {
    setOpenCode(code);
    togglePattern(code);
  };

  // チップを押したときは、そのタイルの位置までスクロールしてから説明を開く。
  const openFromChip = (code: string) => {
    setOpenCode(code);
    requestAnimationFrame(() => {
      document
        .getElementById(`pattern-tile-${code}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  };

  // AI解析の状態。AIの判定は初めの選択として入る（2026-11-29、ユーザーの指示）。
  // スタッフは、タイル／候補リストの操作で違うところだけ直す。
  const [aiStatus, setAiStatus] = useState<
    "idle" | "loading" | "done" | "not-configured" | "error"
  >("idle");
  const source = measureImages.find(img => img.isPrimary) ?? measureImages[0];
  const current = useRef({ value, source });
  current.current = { value, source };
  const [candidateKey, setCandidateKey] = useState<string>();
  const [foundCandidates, setAiCandidates] = useState<AiPatternCandidate[]>([]);
  const aiCandidates = candidateKey === source?.key ? foundCandidates : [];
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiQuality, setAiQuality] = useState<{ level: "partial" | "poor"; note: string } | null>(null);
  const aiCandidateCodes = new Set(aiCandidates.map((c) => c.code));

  const handleAskAi = async () => {
    if (!onAskAi || aiStatus === "loading") return;
    // 同意の記録が無いときは、画像を外へ送らない。
    if (!canUseAi(value.consent)) {
      setAiStatus("error");
      setAiError(AI_CONSENT_NEEDED);
      return;
    }
    onAnalyzing?.(true);
    setAiStatus("loading");
    setAiError(null);
    try {
      const res = await onAskAi();
      const latest = current.current.value;
      if (source?.key !== current.current.source?.key || latest.customer?.id !== value.customer?.id ||
          !canUseAi(latest.consent)) {
        setAiStatus("error");
        setAiError("画像・お客様・同意のいずれかが変わりました。内容を確認して再解析してください。");
        return;
      }
      if (!res.configured) {
        setAiCandidates([]);
        setAiStatus("not-configured");
        return;
      }
      // サーバー側で正規コードへの照合は済んでいるが、表示側でも守る。
      setCandidateKey(source?.key);
      if (source && res.quality === "poor") onRead?.(source.key, { kind: "unclear" });
      const found = res.quality === "poor" ? [] : res.candidates.filter((c) => capillaryPatternByCode[c.code]);
      setAiCandidates(found);
      setAiQuality(res.quality === "poor" || res.quality === "partial" ? { level: res.quality, note: res.qualityNote ?? "" } : null);
      // AIの判定を初めの選択として入れる（スタッフが先に選んだ形は残す）。スタッフは違うところだけ直す。
      // low の候補は一覧に出すだけで、初めの選択には入れない（2026-12-12、aiAnalysis.ts の selectDraftCodes と同じ考え）。
      const codes = found.filter((c) => c.confidence !== "low").map((c) => c.code);
      onChange({
        ...latest,
        patterns: [...latest.patterns, ...codes.filter((c) => !latest.patterns.includes(c))],
        aiPatterns: codes,
        patternMatches: source ? found.map(c => ({
          ...c, imageKey: source.key, hitFrames: 1, totalFrames: 1, partial: res.quality === "partial",
        })) : [],
        aiMeta: res.promptVersion || res.model ? { promptVersion: res.promptVersion, model: res.model } : null,
      });
      setAiStatus("done");
    } catch (e) {
      setAiStatus("error");
      setAiError(`候補を取得できませんでした：${describeFirebaseError(e)}`);
    } finally {
      onAnalyzing?.(false);
    }
  };

  // 候補リストの項目を押すと、通常のパターン選択と同じ選択/解除が働く。
  // あわせて説明パネルも開く（タイルを押したときと同じ見え方にする）。
  const handleCandidate = (code: string) => {
    togglePattern(code);
    setOpenCode(code);
  };

  // AIによるレポート文の下書き（試作）の状態。下書きは「所見のまとめ」欄と
  // 「アドバイスメモ」欄に入れるだけで、保存は通常の保存操作で行う
  // （AIが自動で確定することはしない）。
  const [draftStatus, setDraftStatus] = useState<
    "idle" | "loading" | "done" | "not-configured" | "error"
  >("idle");
  const [draftError, setDraftError] = useState<string | null>(null);

  const handleDraftReport = async () => {
    if (!onDraftReport || draftStatus === "loading") return;
    // 同意の記録が無いときは、所見を外へ送らない。
    if (!canUseAi(value.consent)) {
      setDraftStatus("error");
      setDraftError(AI_CONSENT_NEEDED);
      return;
    }
    setDraftStatus("loading");
    setDraftError(null);
    try {
      const res = await onDraftReport();
      if (!res.configured) {
        setDraftStatus("not-configured");
        return;
      }
      set({
        summary: res.summary || value.summary,
      });
      setDraftStatus("done");
    } catch (e) {
      setDraftStatus("error");
      setDraftError(`下書きを作れませんでした：${describeFirebaseError(e)}`);
    }
  };

  // AI候補の注釈表示用データ。対象画像があるときは、元画像に番号マーカーを
  // 重ね、「番号 → パターンの番号・名前＋理由」の一覧で出す。
  // location が null の候補はマーカーなしで一覧にだけ出す。
  const aiAnnotations: AnnotationItem[] = aiCandidates.flatMap((candidate) => {
    const p = capillaryPatternByCode[candidate.code];
    if (!p) return [];
    const selected = value.patterns.includes(candidate.code);
    return [
      {
        id: `ai-${candidate.code}`,
        x: candidate.location?.x ?? null,
        y: candidate.location?.y ?? null,
        clinical: p.clinical,
        shortLabel: p.name,
        heading: `No.${patternNumberByCode[candidate.code] ?? "―"} ${p.name}（AI候補・確からしさ：${aiConfidenceLabels[candidate.confidence]}）`,
        comment: candidate.reason || undefined,
        statusLabel: selected ? "選択中" : undefined,
        hint: "押すと選択／解除できます。",
        selected,
        onPress: () => handleCandidate(candidate.code),
      },
    ];
  });

  // 説明パネル本体。グリッドの中で、開いたタイルの行末の直後に
  // 全幅（col-span-full）で差し込む。×で閉じても選択は変わらない。
  const detailPanel = openPattern ? (
    <div
      key={`pattern-detail-${openPattern.code}`}
      aria-live="polite"
      className="pattern-detail-panel relative col-span-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)]"
    >
      <button
        type="button"
        aria-label="説明を閉じる"
        onClick={() => setOpenCode(null)}
        className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-full text-2xl leading-none text-[var(--dim)]"
      >
        ×
      </button>
      <div className="flex flex-col gap-2">
        <p className="flex flex-wrap items-center gap-2 pr-12 text-xl font-bold text-[var(--text)]">
          {openPattern.name}
          {openPattern.clinical && (
            <span className="rounded-full bg-[var(--alert-bg)] px-2 py-0.5 text-sm font-bold text-[var(--alert)]">
              臨床フラグ対応
            </span>
          )}
          {value.patterns.includes(openPattern.code) && (
            <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-sm font-bold text-white">
              選択中
            </span>
          )}
        </p>
        <PatternDiagram
          code={openPattern.code}
          title={`${openPattern.name}の模式図`}
          className="h-28 w-full rounded border border-[var(--border)]"
        />
        <p className="text-lg leading-relaxed text-[var(--text)]">
          {openPattern.feature}
        </p>
        <p className="text-lg leading-relaxed text-[var(--accent-strong)]">
          原因：{openPattern.why}
        </p>
        <p className="text-base leading-relaxed text-[var(--dim)]">
          重なりやすい症状：{openPattern.symptoms}
        </p>
        <p className="text-base leading-relaxed text-[var(--dim)]">
          未病の見方：{openPattern.mibyo}
        </p>
      </div>
    </div>
  ) : null;

  const hasAnyFlag = Object.values(value.flags).some(Boolean);

  return (
    <div className="flex flex-col gap-6">
      <section aria-label="対象者と撮影条件" className="flex flex-col gap-4">
        <h2 className="text-xl font-bold text-[var(--text)]">2. 対象者と撮影条件</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <CustomerPicker
            className="sm:col-span-2"
            value={value.customer}
            onChange={(customer) =>
              set({
                customer,
                ...(customer?.id!==value.customer?.id ? {adviceMemo:""}:{}),
                subjectName: customer?.displayName ?? "",
                subjectId: customer?.localCode ?? "",
              })
            }
          />
          <label className={`${labelClass} lg:col-span-2`}>
            観察日時
            <input
              aria-label="観察日時"
              type="datetime-local"
              className={inputClass}
              value={value.observedAtLocal}
              onChange={(e) => set({ observedAtLocal: e.target.value })}
            />
          </label>
          <label className={`${labelClass} lg:col-span-2`}>
            撮影した指（標準は左手・薬指）
            <select
              aria-label="撮影した指"
              className={inputClass}
              value={value.finger}
              onChange={(e) => set({ finger: e.target.value })}
            >
              {capillaryFingers.map((f) => (
                <option key={f.code} value={f.code}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            室温（℃・任意）
            <input
              aria-label="室温"
              inputMode="decimal"
              className={inputClass}
              value={value.roomTempC}
              onChange={(e) => set({ roomTempC: e.target.value })}
              placeholder="例：24.5"
            />
          </label>
          <label className={labelClass}>
            安静時間（分・任意）
            <input
              aria-label="安静時間"
              inputMode="numeric"
              className={inputClass}
              value={value.restMinutes}
              onChange={(e) => set({ restMinutes: e.target.value })}
              placeholder="例：10"
            />
          </label>
        </div>
        <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 text-lg text-[var(--text)]">
          <input
            type="checkbox"
            checked={value.restrictionsOk}
            onChange={(e) => set({ restrictionsOk: e.target.checked })}
          />
          撮影前の制限（飲食・喫煙・運動など）を確認した
        </label>
        <p className="rounded-[var(--radius)] bg-[var(--paper)] p-3 text-base leading-relaxed text-[var(--text)]">
          動画を撮る場合は、安静時間をおいて指の状態が落ち着いてから撮影してください。血流速度は室温・安静・飲食などの条件で大きく変わるため、静止画と同じ条件でそろえることが大切です。
        </p>
      </section>

      <ConsentFields
        value={value.consent}
        onChange={(consent) => set({ consent })}
        idPrefix="findings-consent"
        customer={value.customer}
      />

      <section aria-label="所見" className="flex flex-col gap-5">
        <h2 className="text-xl font-bold text-[var(--text)]">3. 所見</h2>
        <label className={labelClass}>
          密度（本数/mm・任意）
          <input
            aria-label="密度"
            inputMode="decimal"
            className={inputClass}
            value={value.densityPerMm}
            onChange={(e) =>
              // 手で書き換えた本数は、数えた記録のものではなくなるので、数えた記録を外す
              // （「評価できない」の記録は残す）。
              set({
                densityPerMm: e.target.value,
                densityFields: Object.fromEntries(
                  Object.entries(value.densityFields).filter(([, c]) => c.status !== "counted"),
                ),
              })
            }
            placeholder="例：8.5"
          />
        </label>
        <DensityFieldsPanel
          images={measureImages}
          onRead={onRead}
          value={value.densityFields}
          onChange={(next) => {
            const keys = measureImages.map((img) => img.key);
            // 消した画像の記録も含めて、数えた視野があったかを見る
            // （数えた画像を消して1つも残らなくなったとき、本数の欄を空に戻すため）。
            const hadCounted = Object.values(value.densityFields).some(
              (c) => c.status === "counted",
            );
            const after = summarizeFields(keys, next);
            // 数えた視野があるとき（あったとき）は、平均を本数の欄に入れる。
            // 数えた視野が前後とも無いとき（「評価できない」の記録だけ）は、手で入れた本数に触らない。
            set(
              hadCounted || after.countedCount > 0
                ? {
                    densityFields: next,
                    densityPerMm: after.meanDensity != null ? String(after.meanDensity) : "",
                  }
                : { densityFields: next },
            );
          }}
        />
        <AutoMeasurePanel
          imageUrl={measureImageUrl}
          savedCalibrationUmPerPx={calibrationUmPerPx}
          onApplyDensity={(v) => set({ densityPerMm: v })}
        />
        <ChipGroup
          legend="流れの印象"
          options={capillaryFlowImpressions}
          value={value.flow}
          onSelect={(code) => set({ flow: code })}
        />
        <ChipGroup
          legend="色の印象"
          options={capillaryColorImpressions}
          value={value.color}
          onSelect={(code) => set({ color: code })}
        />
        <ChipGroup
          legend="前回比較"
          options={capillaryChangeOptions}
          value={value.changeVsPrev}
          onSelect={(code) => set({ changeVsPrev: code })}
        />

        <fieldset className="rounded-[var(--radius)] border-2 border-[var(--alert)] p-4">
          <legend className="px-2 text-lg font-bold text-[var(--alert)]">
            臨床フラグ（必ず4項目すべて確認してください）
          </legend>
          <div className="flex flex-col gap-2">
            {(Object.keys(capillaryClinicalFlagLabels) as ClinicalFlagKey[]).map(
              (key) => (
                <label
                  key={key}
                  className="flex min-h-14 cursor-pointer items-center gap-3 rounded-[var(--radius)] bg-[var(--surface)] px-3 text-lg text-[var(--text)]"
                >
                  <input
                    type="checkbox"
                    checked={value.flags[key]}
                    onChange={(e) =>
                      set({ flags: { ...value.flags, [key]: e.target.checked } })
                    }
                  />
                  {capillaryClinicalFlagLabels[key]}
                </label>
              ),
            )}
          </div>
          {hasAnyFlag && (
            <label className="mt-3 flex min-h-14 cursor-pointer items-center gap-3 rounded-[var(--radius)] bg-[var(--alert-bg)] px-3 text-lg font-medium text-[var(--text)]">
              <input
                type="checkbox"
                checked={value.referralGiven}
                onChange={(e) => set({ referralGiven: e.target.checked })}
              />
              受診案内を行った
            </label>
          )}
        </fieldset>
      </section>

      <section aria-label="形のパターン" className="flex flex-col gap-3">
        <h2 className="text-xl font-bold text-[var(--text)]">
          4. 形のパターン（実写と見比べて、近いものを複数選択）
        </h2>
        <p className="text-base text-[var(--dim)]">
          選択中：{value.patterns.length}件。パターンは断定ではなく「最も近い形」として記録します。タイルを押すと、その場で説明が開きます。
        </p>

        {onAskAi && (
          <div className="flex flex-col gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--paper)] p-3">
            {aiTierSlot}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={!aiImageAvailable || aiStatus === "loading"}
                onClick={handleAskAi}
                className="min-h-14 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] px-5 text-lg font-bold text-[var(--accent-strong)] disabled:opacity-40"
              >
                {aiStatus === "loading"
                  ? "AIに聞いています…"
                  : aiLabel ? aiLabel("AIに判定させる", "analysis") : "AIに判定させる"}
              </button>
              {!aiImageAvailable && (
                <p className="text-base text-[var(--dim)]">
                  画像がまだないため使えません。撮影するか、画像を追加すると使えます。
                </p>
              )}
            </div>
            <p className="text-sm leading-relaxed text-[var(--dim)]">
              AIの判定を、初めの選択として入れます。画像と見比べて、違うところだけ直してください。送信するのは画像のみです。
            </p>
            {aiStatus === "not-configured" && (
              <p className="text-base text-[var(--text)]">
                AI解析はまだ設定されていません。
              </p>
            )}
            {aiStatus === "error" && aiError && (
              <p role="alert" className="text-base font-medium text-[var(--alert)]">
                {aiError}
              </p>
            )}
            {aiStatus === "done" && candidateKey !== source?.key && (
              <p className="text-base font-bold text-[var(--alert)]">代表画像が変わりました。前の画像の所見を確認してください。</p>
            )}
            {aiStatus === "done" && candidateKey === source?.key && aiQuality && (
              <p data-testid="ai-quality" className="text-base font-medium text-[var(--alert)]">
                {aiQuality.level === "poor" ? "写りが不鮮明で、AIは形を選びませんでした。" : "写りが一部不鮮明です。"}
                {aiQuality.note}
              </p>
            )}
            {aiStatus === "done" && candidateKey === source?.key && aiCandidates.length === 0 && !aiQuality && (
              <p className="text-base text-[var(--text)]">
                AIから候補は提示されませんでした。実写と見比べて選んでください。
              </p>
            )}
            {aiCandidates.length > 0 && aiImageUrl && (
              <div className="flex flex-col gap-2">
                <p className="text-base leading-relaxed text-[var(--dim)]">
                  番号は、AIがその形の特徴が見えるとした場所です。マーカーを押すと、対応する候補が下の一覧で強調されます。場所が特定できなかった候補は、一覧にだけ出ます。
                </p>
                <AnnotatedImage
                  imageUrl={aiImageUrl}
                  imageAlt="AI解析の対象にした主画像（番号マーカーつき）"
                  items={aiAnnotations}
                  listLabel="AIの候補（番号つき）"
                />
              </div>
            )}
            {aiCandidates.length > 0 && !aiImageUrl && (
              <ul className="flex flex-col gap-2" aria-label="AIの候補">
                {aiCandidates.map((candidate) => {
                  const p = capillaryPatternByCode[candidate.code];
                  if (!p) return null;
                  const selected = value.patterns.includes(candidate.code);
                  return (
                    <li key={candidate.code}>
                      <button
                        type="button"
                        aria-pressed={selected}
                        onClick={() => handleCandidate(candidate.code)}
                        className={`flex min-h-14 w-full flex-col gap-1 rounded-[var(--radius)] border-2 p-3 text-left ${
                          selected
                            ? "border-[var(--accent)] bg-[var(--accent-bg)]"
                            : "border-[var(--accent)] bg-[var(--surface)]"
                        }`}
                      >
                        <span className="flex flex-wrap items-center gap-2 text-lg font-bold text-[var(--text)]">
                          {p.name}
                          <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-sm font-bold text-white">
                            AI候補
                          </span>
                          <span className="rounded-full border border-[var(--border-strong)] px-2 py-0.5 text-sm font-bold text-[var(--accent-strong)]">
                            確からしさ：{aiConfidenceLabels[candidate.confidence]}
                          </span>
                          {selected && (
                            <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-sm font-bold text-white">
                              選択中
                            </span>
                          )}
                        </span>
                        {candidate.reason && (
                          <span className="text-base leading-relaxed text-[var(--dim)]">
                            {candidate.reason}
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

        <PatternReviewNote aiCodes={value.aiPatterns} patterns={value.patterns} />
        {value.patterns.length > 0 && (
          <div className="flex flex-wrap gap-2" aria-label="選択中のパターン">
            {value.patterns.map((code) => {
              const p = capillaryPatternByCode[code];
              if (!p) return null;
              return (
                <span
                  key={code}
                  className="flex items-center gap-1 rounded-full border border-[var(--accent)] bg-[var(--accent-bg)] py-0.5 pl-2 pr-0.5"
                >
                  <button
                    type="button"
                    onClick={() => openFromChip(code)}
                    className="min-h-11 rounded-full px-2 text-base font-bold text-[var(--accent-strong)]"
                  >
                    {p.name}
                  </button>
                  <PatternSourceMark code={code} aiCodes={value.aiPatterns} />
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

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-2">
          {capillaryPatterns.flatMap((pattern, index) => {
            const selected = value.patterns.includes(pattern.code);
            const focused = openPattern?.code === pattern.code;
            const isAiCandidate = aiCandidateCodes.has(pattern.code);
            const tile = (
              <button
                key={pattern.code}
                id={`pattern-tile-${pattern.code}`}
                type="button"
                aria-pressed={selected}
                onClick={() => handleTile(pattern.code)}
                className={`relative flex min-h-14 flex-col gap-2 rounded-[var(--radius)] border-2 p-3 text-left ${
                  selected
                    ? "border-[var(--accent)] bg-[var(--accent-bg)]"
                    : isAiCandidate
                      ? "border-dashed border-[var(--accent)] bg-[var(--surface)]"
                      : focused
                        ? "border-[var(--border-strong)] bg-[var(--surface)]"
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
                  {pattern.name}
                </span>
                {isAiCandidate && (
                  <span className="self-start rounded-full bg-[var(--accent)] px-2 py-0.5 text-sm font-bold text-white">
                    AI候補
                  </span>
                )}
              </button>
            );
            // 開いたタイルの行の末尾の直後に、説明パネルを差し込む。
            return detailPanel && index === panelAfterIndex
              ? [tile, detailPanel]
              : [tile];
          })}
        </div>
      </section>

      <section
        id="obs-step-confirm"
        aria-label="まとめとアドバイス"
        className="flex scroll-mt-32 flex-col gap-4 lg:scroll-mt-4"
      >
        <h2 className="text-xl font-bold text-[var(--text)]">5. まとめとアドバイス</h2>
        {/* レポートの結論（今回の目安）は、表示時に所見から組み立てる（reportGuide.ts）。
            スタッフが下の欄に文を書いた場合（AIの下書きを手直しした場合を含む）は、
            その文を summaryNote として保存し、レポートの「所見のまとめ」に出す。
            次回の標準文は、レポート側で「今回の目安」の中に出す。 */}
        {onDraftReport && (
          <div className="flex flex-col gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--paper)] p-3">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={draftStatus === "loading"}
                onClick={() => void handleDraftReport()}
                className="min-h-14 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] px-5 text-lg font-bold text-[var(--accent-strong)] disabled:opacity-40"
              >
                {draftStatus === "loading"
                  ? "AIが下書きを作っています…"
                  : aiLabel ? aiLabel("AIで下書きを作る", "report") : "AIで下書きを作る"}
              </button>
            </div>
            <p className="text-sm leading-relaxed text-[var(--dim)]">
              所見から「所見のまとめ」を下書きします。生活のヒントは下で選びます。確かめて手直ししてから保存してください（氏名・IDは送りません）。
            </p>
            {draftStatus === "not-configured" && (
              <p className="text-base text-[var(--text)]">
                AIの下書きはまだ設定されていません。
              </p>
            )}
            {draftStatus === "error" && draftError && (
              <p role="alert" className="text-base font-medium text-[var(--alert)]">
                {draftError}
              </p>
            )}
            {draftStatus === "done" && (
              <p className="text-base font-medium text-[var(--accent-strong)]">
                下書きを下の欄に入れました。内容を確認し、必要に応じて手直ししてください。
              </p>
            )}
          </div>
        )}
        <p className="text-base leading-relaxed text-[var(--dim)]">
          「今回の目安」はレポートに自動で出ます。下の欄は、書き添えたいことがあるときだけ使います。
        </p>
        <label className={labelClass}>
          所見のまとめ（任意）
          <textarea
            aria-label="所見のまとめ"
            className={`${inputClass} min-h-28 py-3`}
            rows={4}
            value={value.summary}
            onChange={(e) => set({ summary: e.target.value })}
            placeholder="ここに書くと、この文がレポートの「所見のまとめ」に表示されます。空のままなら、この項目はレポートに出ません。"
          />
        </label>
        <AdvicePicker evidence={{
          keys:measureImages.map(i=>i.key),counts:value.densityFields,
          density:value.densityPerMm.trim() ? Number(value.densityPerMm) : null,
          patterns:value.patterns,flagged:hasAnyFlag||value.referralGiven,flow:value.flow,color:value.color
        }} value={value.adviceMemo} onChange={text=>set({adviceMemo:text})}/>
        <WordingCheck texts={[value.summary]} kind="capillary" />
      </section>

      {trialMode && (
        <section aria-label="試験情報" className="flex flex-col gap-4">
          <h2 className="text-xl font-bold text-[var(--text)]">
            6. 試験情報（研究用）
          </h2>
          <p className="text-base text-[var(--dim)]">
            試験として記録する観察では、試験名と群、この観察の前後・期間中に実施したことを記録します。実施内容は事実の記録です。
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>
              試験名（プロトコル名）
              <input
                aria-label="試験名"
                className={inputClass}
                value={value.trialName}
                onChange={(e) => set({ trialName: e.target.value })}
                placeholder="例：水素吸入の観察記録"
              />
            </label>
            <label className={labelClass}>
              群
              <input
                aria-label="群"
                className={inputClass}
                value={value.trialGroup}
                onChange={(e) => set({ trialGroup: e.target.value })}
                placeholder="例：実施群／対照群"
              />
            </label>
          </div>

          <div className="flex flex-col gap-3">
            <p className="text-base font-medium text-[var(--text)]">
              実施内容（{value.interventions.length}件）
            </p>
            {value.interventions.map((iv, i) => (
              <div
                key={i}
                className="flex flex-col gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)]"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className={labelClass}>
                    種別
                    <select
                      aria-label={`実施内容 ${i + 1} の種別`}
                      className={inputClass}
                      value={iv.category}
                      onChange={(e) =>
                        set({
                          interventions: value.interventions.map((x, j) =>
                            j === i ? { ...x, category: e.target.value } : x,
                          ),
                        })
                      }
                    >
                      {interventionCategories.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {iv.category === "gas" && (
                    <label className={labelClass}>
                      ガスの種類
                      <select
                        aria-label={`実施内容 ${i + 1} のガスの種類`}
                        className={inputClass}
                        value={iv.gasType}
                        onChange={(e) =>
                          set({
                            interventions: value.interventions.map((x, j) =>
                              j === i ? { ...x, gasType: e.target.value } : x,
                            ),
                          })
                        }
                      >
                        {gasTypes.map((g) => (
                          <option key={g.code} value={g.code}>
                            {g.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className={labelClass}>
                    実施のタイミング
                    <select
                      aria-label={`実施内容 ${i + 1} のタイミング`}
                      className={inputClass}
                      value={iv.timing}
                      onChange={(e) =>
                        set({
                          interventions: value.interventions.map((x, j) =>
                            j === i ? { ...x, timing: e.target.value } : x,
                          ),
                        })
                      }
                    >
                      {interventionTimings.map((t) => (
                        <option key={t.code} value={t.code}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className={labelClass}>
                  内容の詳細（濃度・時間・製品名など）
                  <input
                    aria-label={`実施内容 ${i + 1} の詳細`}
                    className={inputClass}
                    value={iv.detail}
                    onChange={(e) =>
                      set({
                        interventions: value.interventions.map((x, j) =>
                          j === i ? { ...x, detail: e.target.value } : x,
                        ),
                      })
                    }
                    placeholder="例：水素ガス吸入 30分 × 週2回・8週間"
                  />
                </label>
                <button
                  type="button"
                  aria-label={`実施内容 ${i + 1} を削除`}
                  onClick={() =>
                    set({
                      interventions: value.interventions.filter((_, j) => j !== i),
                    })
                  }
                  className="min-h-11 self-start rounded border border-[var(--border)] px-3 text-base text-[var(--alert)]"
                >
                  この実施内容を削除
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                set({ interventions: [...value.interventions, emptyIntervention()] })
              }
              className="min-h-14 self-start rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] px-5 text-lg font-bold text-[var(--accent-strong)]"
            >
              実施内容を追加する
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
