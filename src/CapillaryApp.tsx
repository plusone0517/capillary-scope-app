import {VisitPhoto} from "./VisitPhoto";
import { MeasurementGuide } from "./MeasurementGuide";
// 毛細血管 分析アプリ：院内スタッフ向けの観察・レポートツール。
// 主な入口は「検査履歴」「顧客カルテ」「検査をはじめる」。
// 対応環境は Windows PC（Chrome/Edge）と iPad（Safari）。

import { ReportReview, reviewKey, type ReviewTarget } from "./ReportReview";
import { usePhotoRetry } from "./usePhotoRetry";
import { sixItems, staffSteps } from "./observationSix";
import { missingItems, useReportSaveCheck } from "./ReportSaveCheck";
import { useEffect, useRef, useState } from "react";
import { zoomLabel } from "./zoomLabel";
import { BaselineSurvey, WithdrawSurvey } from "./BaselineSurvey";
import { geometry, measurements } from "./fieldReview";
import type { TipReading } from "./tipReading";
import { useAccessLog } from "./useAccessLog";
import { ReportDeliveryBox, DeliveryQrPanel } from "./ReportDelivery";
import { AiTierSelector, aiButtonLabel, CreditReturnNotice, useAiExam, withAiExam } from "./ProMode";
import { CustomerDetailScreen, CustomerListScreen } from "./CustomerScreens";
import { usePreselectedCustomer } from "./CustomerPicker";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  describeFirebaseError,
  type CreateObservationArgs,
  type UpdateObservationArgs,
} from "./api";
import { logout, useAuth } from "./auth/AuthGate";
import { patternReviewOf } from "./patternReview";
import type { StaffRole } from "./types/models";
import { ManageScreen, SalonSettingsScreen, setSelfUid } from "./ManageScreen";
import {
  CaptureControls,
  CaptureToolbar,
  CaptureIntro,
  CaptureMediaDisplay,
  useCapturePanel,
} from "./CapturePanel";
import { CompareScreen } from "./CompareView";
import { FlowMeasure } from "./FlowMeasure";
import { useFieldGuide } from "./FieldGuide";
import { SimpleNewScreen } from "./SimpleExam";
import { SiteExamScreen } from "./SkinExam";
import { TrialDataScreen } from "./TrialData";
import { useVideoStill, VideoStillNote } from "./VideoStill";
import { FindingsForm, emptyFindings, type FindingsState } from "./FindingsForm";
import {
  fromStoredFields,
  representativeMeasurement,
  toStoredFields,
} from "./densityFields";
import {
ReportBody,
formatDateTime,
isDummySubject,
useReportQr,
} from "./ReportView";
import {
captureSharpestFramesFromVideoUrl,
fileToCaptured,
fileToCapturedVideo,
type CapturedImage,
type CapturedVideo,
} from "./camera";
import { LoadingState } from "./States";
import { LogoMark } from "./Logo";
import {
capillaryChangeLabels,
capillaryClinicalFlagLabels,
capillaryColorLabels,
capillaryFingerLabels,
capillaryFlowLabels,
capillaryPatternByCode,
type ClinicalFlagKey,
} from "./patterns";

type View =
  | { kind: "list" }
  | { kind: "customers"; register?: boolean }
  | { kind: "manage" }
  | { kind: "salonSettings" }
  | { kind: "customer"; id: string; justCreated?:boolean }
  | { kind: "new"; customerId?: string }
  | { kind: "report"; id: string }
  | { kind: "edit"; id: string; recheck?: ReviewTarget }
  | { kind: "measure"; id: string }
  | { kind: "trialData" }
  | { kind: "compare"; beforeId: string; afterId: string };

/**
 * 観察の対象（血管・肌・頭皮）と、モード（一般・研究）。上のメニューで別々に切り替える
 * （2026-11-29、ユーザーの指示「血管と肌と頭皮でボタンをつくって、それぞれ一般と研究で切り替え」）。
 *
 * モード:
 * - simple（一般）：入力は名前だけ。撮影 → AI解析 → 28種の結果 →
 *   レポートを最小の操作で進める。
 * - research（研究）：室温・安静時間などの撮影条件、所見の詳細入力、
 *   試験データ・CSV など、従来の詳細な機能をすべて使う。
 * 肌・頭皮は試作で、いまは一般と研究で同じ画面（研究用の項目はこれから）。
 * 旧「試験モード」はこの2モード制に置き換えた（ONだった端末は研究へ移行）。
 */
export type AppMode = "simple" | "research";
export type AppTarget = "capillary" | "skin" | "scalp";

const MODE_KEY = "capillary-app:mode";
const TARGET_KEY = "capillary-app:target";
/** 旧・試験モードの設定キー（移行の読み取り専用）。 */
const LEGACY_TRIAL_MODE_KEY = "capillary-app:trial-mode";

function loadMode(): AppMode {
  try {
    const saved = window.localStorage.getItem(MODE_KEY);
    if (saved === "simple" || saved === "research") return saved;
    // 移行：旧・試験モードが ON だった端末は研究モードにする。
    if (window.localStorage.getItem(LEGACY_TRIAL_MODE_KEY) === "on") {
      return "research";
    }
  } catch {
    // 読めない場合は既定の一般にする。
  }
  return "simple";
}

function loadTarget(): AppTarget {
  try {
    const saved = window.localStorage.getItem(TARGET_KEY);
    if (saved === "capillary" || saved === "skin" || saved === "scalp") return saved;
    // 移行：対象を分ける前は、モードの欄に「肌」が入っていた。
    if (window.localStorage.getItem(MODE_KEY) === "skin") return "skin";
  } catch {
    // 読めない場合は既定の血管にする。
  }
  return "capillary";
}

/** 上のメニューのボタンの絵（線だけの小さな絵。文字の前に置く）。 */
const NAV_ICONS = {
  // 毛細血管のループ（ヘアピンの形）。
  capillary: <path d="M7 21V10a5 5 0 0 1 10 0v11M11 21v-9.5a1 1 0 0 1 2 0V21" />,
  skin: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.5 10h.01M15.5 10h.01M9 15c1.7 1.3 4.3 1.3 6 0" />
    </>
  ),
  scalp: <path d="M4 15a8 8 0 0 1 16 0M8 15V9M12 15V7M16 15V9M4 19h16" />,
  list: <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
  customers: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
  new: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  logout: <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10" />,
  manage: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />
    </>
  ),
  simple: <path d="M5 12l4.5 4.5L19 7" />,
  research: <path d="M9 3h6M10 3v6l-5.5 9.5A2 2 0 0 0 6.2 21h11.6a2 2 0 0 0 1.7-2.5L14 9V3M7.5 15h9" />,
} as const;

type NavIcon = keyof typeof NAV_ICONS;

function Icon({ name }: { name: NavIcon }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {NAV_ICONS[name]}
    </svg>
  );
}

const TARGET_OPTIONS: { value: AppTarget; label: string; icon: NavIcon }[] = [
  { value: "capillary", label: "血管", icon: "capillary" },
  { value: "skin", label: "肌", icon: "skin" },
  { value: "scalp", label: "頭皮", icon: "scalp" },
];

const MODE_OPTIONS: { value: AppMode; label: string; icon: NavIcon }[] = [
  { value: "simple", label: "一般", icon: "simple" },
  { value: "research", label: "研究", icon: "research" },
];

/** 横に並べた切り替え（対象・モードで共通）。1つずつ独立したボタンにする。 */
function Segment<T extends string>({
  label,
  value,
  options,
  onChange,
  tone,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; icon: NavIcon }[];
  onChange: (next: T) => void;
  /** 選んでいるボタンの見せ方。対象は操作の青で塗り、モードはネイビーの枠にして、メニューと見分ける。 */
  tone: "accent" | "outline";
}) {
  return (
    <div role="group" aria-label={label} className="nav-group" data-compact="">
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            data-on={active}
            data-tone={tone}
            onClick={() => onChange(opt.value)}
            className="nav-btn"
          >
            <Icon name={opt.icon} />
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/* ================= 共通ナビ・ステップ表示 ================= */

/**
 * 全画面共通のナビ（画面上部に追随）。対象（血管・肌・頭皮）の切り替え、
 * 主要メニューと現在地、モード（一般・研究）の切り替えをここに集約する。
 * 幅のせまい画面（1024px未満）では2段：上に対象とモード、下に主要メニュー。
 * ボタンは1つずつ独立した形（styles.css の .nav-btn）。
 */
export function AppNav({
  onHome,
  view,
  go,
  mode,
  onModeChange,
  target,
  onTargetChange,
  wide,
  role,
  userName,
  userEmail,
}: {
  onHome?: () => void;
  /** ログイン中のスタッフ（右端に出す）。 */
  userName: string;
  userEmail: string;
  role: StaffRole;
  view: View;
  go: (v: View) => void;
  mode: AppMode;
  onModeChange: (next: AppMode) => void;
  target: AppTarget;
  onTargetChange: (next: AppTarget) => void;
  wide: boolean;
}) {
  const item = (kind: View["kind"], label: string, icon: NavIcon, active: boolean) => (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      data-on={active}
      data-tone="navy"
      onClick={() => go({ kind } as View)}
      className="nav-btn"
    >
      <Icon name={icon} />
      {label}
    </button>
  );
  return (
    <div
      className="app-bar sticky top-0 z-50"
    >
      <div
        className="mx-auto flex w-full max-w-[1680px] flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 sm:px-6"
      >
        <div className="order-1 flex items-center gap-3">
          {onHome ? (
            <button type="button" className="nav-btn scope-top" onClick={onHome} aria-label="トップに戻る" title="トップに戻る">
              <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                <path d="M3 10 12 2l9 8v11h-6v-7H9v7H3Z" />
              </svg>
              <span>トップ</span>
            </button>
          ) : <span className="nav-brand" title="毛細血管 観察・記録システム">
            <LogoMark size={30} tone="onDark" />
            <span className="nav-brand-name">観察・記録</span>
          </span>}
          <Segment label="観察の対象" value={target} options={TARGET_OPTIONS} onChange={onTargetChange} tone="accent" />
        </div>
        <nav
          aria-label="主要メニュー"
          data-fill=""
          className="nav-group order-3 w-full lg:order-2 lg:w-auto lg:border-l lg:border-[var(--border)] lg:pl-3"
        >
          {item("list", "検査履歴", "list", view.kind === "list")}
          {item("customers", "顧客カルテ", "customers", view.kind === "customers" || view.kind === "customer")}
          {item("new", "検査をはじめる", "new", view.kind === "new")}
          {role === "admin" && item("manage", "管理", "manage", view.kind === "manage")}
          {role === "manager" && item("salonSettings", "自店設定", "manage", view.kind === "salonSettings")}
        </nav>
        <div className="order-2 ml-auto flex shrink-0 items-center gap-2 lg:order-3">
          <Segment label="モード" value={mode} options={MODE_OPTIONS} onChange={onModeChange} tone="outline" />
          <span className="nav-user" title={userEmail}>
            {userName}
          </span>
          <button
            type="button"
            className="nav-btn nav-logout"
            aria-label="ログアウト"
            title={userName ? `${userName}（${userEmail}）をログアウト` : "ログアウト"}
            onClick={() => void logout()}
          >
            <Icon name="logout" />
            <span className="nav-logout-label">ログアウト</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/** 観察の入力フロー（新しい観察・編集）のステップ定義。 */
const OBS_STEPS = [
  { label: "撮影", targetId: "obs-step-capture" },
  { label: "所見", targetId: "obs-step-findings" },
  { label: "確認・レポート", targetId: "obs-step-confirm" },
] as const;

/**
 * スクロール位置に応じて、今いるステップを返す。
 * 各セクションが画面中央の帯に入ったかどうかで判定する。
 */
function useActiveStep(targetIds: string[]): number {
  const [active, setActive] = useState(0);
  const key = targetIds.join("|");
  useEffect(() => {
    const ids = key.split("|");
    const elements = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el != null);
    if (elements.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const idx = elements.indexOf(entry.target as HTMLElement);
          if (idx >= 0) setActive(idx);
        }
      },
      { rootMargin: "-30% 0px -60% 0px", threshold: 0 },
    );
    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [key]);
  return active;
}

/**
 * 入力フローのステップ表示（画面上部に追随）。
 * 押すとそのセクションへスクロール移動する。
 */
function StepNav() {
  const active = useActiveStep(OBS_STEPS.map((s) => s.targetId));
  return (
    <nav
      aria-label="入力の進み具合"
      className="sticky top-14 z-40 -mx-4 border-b border-[var(--border)] bg-[var(--bg)]/95 px-4 shadow-[0_8px_16px_-12px_rgba(11,37,69,0.35)] backdrop-blur sm:-mx-6 sm:px-6"
    >
      <ol className="flex h-[52px] items-center gap-1 overflow-x-auto sm:gap-2">
        {OBS_STEPS.map((step, i) => {
          const isActive = i === active;
          const isDone = i < active;
          return (
            <li key={step.targetId} className="flex shrink-0 items-center gap-1 sm:gap-2">
              <button
                type="button"
                aria-current={isActive ? "step" : undefined}
                onClick={() =>
                  document
                    .getElementById(step.targetId)
                    ?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
                className={`flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full px-3 text-base font-bold sm:px-4 sm:text-lg ${
                  isActive
                    ? "bg-[var(--accent)] text-white"
                    : "text-[var(--dim)] hover:bg-[var(--paper)]"
                }`}
              >
                <span
                  aria-hidden
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                    isActive
                      ? "bg-white text-[var(--accent-strong)]"
                      : isDone
                        ? "bg-[var(--accent)] text-white"
                        : "border-2 border-[var(--border-strong)] text-[var(--dim)]"
                  }`}
                >
                  {isDone ? "✓" : i + 1}
                </span>
                {step.label}
              </button>
              {i < OBS_STEPS.length - 1 && (
                <span aria-hidden className="text-[var(--dim)]">
                  ›
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

type CreateArgs = CreateObservationArgs;
type UpdateArgs = UpdateObservationArgs;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function nowLocalInput(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function isoToLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return nowLocalInput();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function findingsToPayload(
  f: FindingsState,
  /** この観察の画像の鍵（並び順）と、代表画像の鍵。 */
  imageKeys: string[],
  primaryKey: string | null,
) {
  const num = (s: string) => {
    const t = s.trim();
    if (!t) return undefined;
    const n = Number(t);
    return Number.isFinite(n) ? n : undefined;
  };
  return {
    customerId: f.customer?.id,
    subjectName: f.subjectName.trim(),
    subjectId: f.subjectId.trim() ? f.subjectId.trim() : undefined,
    observedAt: new Date(f.observedAtLocal).toISOString(),
    finger: f.finger as CreateArgs["finger"],
    roomTempC: num(f.roomTempC),
    restMinutes: num(f.restMinutes),
    restrictionsOk: f.restrictionsOk,
    consent: f.consent,
    densityPerMm: num(f.densityPerMm),
    // 旧い形の記録（代表の1視野）も残す。数えた視野が無ければ消す。
    densityMeasurement: representativeMeasurement(imageKeys, primaryKey, f.densityFields),
    flow: f.flow ? (f.flow as NonNullable<CreateArgs["flow"]>) : undefined,
    color: f.color ? (f.color as NonNullable<CreateArgs["color"]>) : undefined,
    flagGiant: f.flags.giant,
    flagHemorrhage: f.flags.hemorrhage,
    flagLoss: f.flags.loss,
    flagRamified: f.flags.ramified,
    patterns: f.patterns as CreateArgs["patterns"],
    patternMatches: f.patternMatches?.filter(m => f.patterns.includes(m.code) && imageKeys.includes(m.imageKey)),
    patternReview: f.aiPatterns ? patternReviewOf(f.aiPatterns, f.patterns, f.aiMeta) : undefined,
    changeVsPrev: f.changeVsPrev
      ? (f.changeVsPrev as NonNullable<CreateArgs["changeVsPrev"]>)
      : undefined,
    adviceMemo: f.adviceMemo.trim() ? f.adviceMemo : undefined,
    summaryNote: f.summary.trim() ? f.summary : undefined,
    referralGiven: f.referralGiven,
    trialName: f.trialName.trim() ? f.trialName.trim() : undefined,
    trialGroup: f.trialGroup.trim() ? f.trialGroup.trim() : undefined,
    interventions: f.interventions.map((iv) => ({
      category: iv.category as NonNullable<CreateArgs["interventions"]>[number]["category"],
      gasType:
        iv.category === "gas"
          ? (iv.gasType as NonNullable<CreateArgs["interventions"]>[number]["gasType"])
          : undefined,
      detail: iv.detail,
      timing: iv.timing as NonNullable<CreateArgs["interventions"]>[number]["timing"],
    })),
  };
}

/** AI下書き（試作）へ渡す所見。フォームの現在値から組み立てる。 */
function draftArgsFromForm(f: FindingsState) {
  const t = f.densityPerMm.trim();
  const n = t ? Number(t) : NaN;
  return {
    finger: f.finger,
    densityPerMm: Number.isFinite(n) ? n : null,
    flow: f.flow ? f.flow : null,
    color: f.color ? f.color : null,
    patterns: f.patterns,
    flagGiant: f.flags.giant,
    flagHemorrhage: f.flags.hemorrhage,
    flagLoss: f.flags.loss,
    flagRamified: f.flags.ramified,
    changeVsPrev: f.changeVsPrev ? f.changeVsPrev : null,
  };
}

/* ================= 一覧 ================= */

/** 一覧カードに出す形のパターンの要約（先頭3件＋ほかN件）。 */
function patternSummary(codes: string[]): string | null {
  const names = codes
    .map((c) => capillaryPatternByCode[c]?.name)
    .filter((n): n is string => Boolean(n));
  if (names.length === 0) return null;
  return names.length <= 3
    ? names.join("、")
    : `${names.slice(0, 3).join("、")} ほか${names.length - 3}件`;
}

function ListScreen({
  go,
  mode,
}: {
  go: (v: View) => void;
  mode: AppMode;
}) {
  // 試験データ・CSVなどの研究寄りの導線は、研究用モードでのみ出す。
  const research = mode === "research";
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectNote, setSelectNote] = useState<string | null>(null);
  // お名前と画像は、探したときだけ出す（画面をお客様と一緒に見ることがあるため、
  // 開いただけで他の方の記録が並ばないようにする）。最近の分を見たいときはボタンで出す。
  const [showRecent, setShowRecent] = useState(false);
  const listing = submittedSearch !== "" || showRecent;
  const list = useQuery({
    queryKey: ["observations", submittedSearch],
    queryFn: () =>
      api.listObservations({
        search: submittedSearch ? submittedSearch : undefined,
        limit: 100,
      }),
    enabled: listing,
  });
  const closeList = () => {
    setShowRecent(false);
    setSubmittedSearch("");
    setSearch("");
    setSelectedIds([]);
    setSelectNote(null);
  };

  const selectedObs = (listing ? (list.data?.observations ?? []) : []).filter((o) =>
    selectedIds.includes(o.id),
  );
  const [selA, selB] = selectedObs;
  const sameSubject =
    selA != null &&
    selB != null &&
    !!selA.patientId && selA.patientId === selB.patientId;

  const toggleSelect = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter((x) => x !== id));
      setSelectNote(null);
      return;
    }
    if (selectedIds.length >= 2) {
      setSelectNote(
        "比べられるのは2件までです。選択中のものを外してから選び直してください。",
      );
      return;
    }
    setSelectedIds([...selectedIds, id]);
    setSelectNote(null);
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold tracking-wide text-[var(--heading)]">検査履歴</h1>
        <button
          type="button"
          onClick={() => go({ kind: "new" })}
          className="min-h-16 rounded-[var(--radius)] bg-[var(--accent)] px-7 text-xl font-bold text-white shadow-[var(--shadow-card)]"
        >
          検査をはじめる
        </button>
      </div>

      {research && (
        <div className="flex flex-col gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
          <p className="text-base leading-relaxed text-[var(--text)]">
            研究用モードです。観察の入力・編集で試験名・群・実施内容を記録でき、ビフォアアフターでは「この間に実施したこと」が表示されます。
          </p>
          <button
            type="button"
            onClick={() => go({ kind: "trialData" })}
            className="min-h-14 shrink-0 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] px-5 text-lg font-bold text-[var(--accent-strong)]"
          >
            試験データ（CSV書き出し）
          </button>
        </div>
      )}

      <div className="sticky top-14 z-30 -mx-4 bg-[var(--bg)]/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        <form
          className="flex gap-2"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setSubmittedSearch(search.trim());
          }}
        >
          <input
            aria-label="お名前・ふりがな・会員番号で検索"
            className="min-h-16 min-w-0 flex-1 rounded-[var(--radius)] border-2 border-[var(--border-strong)] bg-[var(--surface)] px-4 text-xl text-[var(--text)] shadow-[var(--shadow-card)]"
            placeholder="お名前・ふりがな・会員番号で検索"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button
            type="submit"
            className="min-h-16 rounded-[var(--radius)] bg-[var(--accent)] px-6 text-xl font-bold text-white"
          >
            検索
          </button>
        </form>
      </div>

      {!listing && (
        <div className="flex flex-col gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)]">
          <p className="text-lg leading-relaxed text-[var(--text)]">
            検索すると、該当する方の血管の観察レポートを検査ごとに表示します。
          </p>
          <button
            type="button"
            onClick={() => setShowRecent(true)}
            className="min-h-11 self-start rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-4 text-base text-[var(--text)]"
          >
            最近の検査を表示する
          </button>
        </div>
      )}

      {listing && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 text-base text-[var(--dim)]">
            各レポートの「比べる」を2件押すと、ビフォアアフターで比較できます（同じ対象者の2件）。
          </p>
          <button
            type="button"
            onClick={closeList}
            className="min-h-11 shrink-0 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-4 text-base text-[var(--text)]"
          >
            表示を閉じる
          </button>
        </div>
      )}

      {selectedObs.length > 0 && (
        <div className="flex flex-col gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)]">
          <p className="text-lg text-[var(--text)]">
            比較に選択中：{selectedObs.length}件
            {selectedObs.map((o) => (
              <span key={o.id} className="block text-base text-[var(--dim)]">
                {o.subjectName}（{formatDateTime(o.observedAt)}）
              </span>
            ))}
          </p>
          {selectNote && (
            <p role="alert" className="text-base font-medium text-[var(--alert)]">
              {selectNote}
            </p>
          )}
          {selectedObs.length === 2 && !sameSubject && (
            <p role="alert" className="text-base font-medium text-[var(--alert)]">
              別の対象者が選ばれています。同じ対象者の観察を2件選んでください。
            </p>
          )}
          {selectedObs.length === 2 && sameSubject && selA && selB && (
            <button
              type="button"
              onClick={() => {
                const [b, a] =
                  selA.observedAt <= selB.observedAt ? [selA, selB] : [selB, selA];
                go({ kind: "compare", beforeId: b.id, afterId: a.id });
              }}
              className="min-h-14 self-start rounded-[var(--radius)] bg-[var(--accent)] px-6 text-lg font-bold text-white"
            >
              ビフォアアフターで比べる
            </button>
          )}
        </div>
      )}

      {listing && list.isLoading && <LoadingState />}
      {listing && list.error && (
        <p role="alert" className="text-lg text-[var(--alert)]">
          検査履歴の読み込みに失敗しました。もう一度お試しください。
        </p>
      )}
      {listing && list.data && list.data.observations.length === 0 && (
        <div className="flex flex-col items-center gap-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center shadow-[var(--shadow-card)]">
          <LogoMark size={56} />
          <p className="max-w-xl text-xl leading-relaxed text-[var(--text)]">
            {submittedSearch
              ? "条件に合う観察レポートはありません。"
              : "まだ検査履歴がありません。"}
          </p>
          {!submittedSearch && (
            <button
              type="button"
              onClick={() => go({ kind: "new" })}
              className="min-h-16 rounded-[var(--radius)] bg-[var(--accent)] px-7 text-xl font-bold text-white"
            >
              検査をはじめる
            </button>
          )}
        </div>
      )}
      {listing && list.data && list.data.observations.length > 0 && (
        <ul className="flex flex-col gap-3">
          {list.data.observations.map((obs) => (
            <li
              key={obs.id}
              className="flex overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)]"
            >
              <button
                type="button"
                onClick={() => go({ kind: "report", id: obs.id })}
                className="flex min-w-0 flex-1 items-center gap-4 p-4 text-left"
                aria-label={`${obs.subjectName} のレポートを開く`}
              >
                <VisitPhoto source={obs} size="h-20 w-24"/>
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="text-xl font-bold text-[var(--text)]">
                    {obs.subjectName}
                    {obs.memberNumber && (
                      <span className="ml-2 text-base font-normal text-[var(--dim)]">
                        会員番号 {obs.memberNumber}
                      </span>
                    )}
                    {obs.subjectId && (
                      <span className="ml-2 text-base font-normal text-[var(--dim)]">
                        施設内番号 {obs.subjectId}
                      </span>
                    )}
                  </span>
                  <span className="text-base text-[var(--dim)]">
                    {formatDateTime(obs.observedAt)}／
                    {capillaryFingerLabels[obs.finger] ?? obs.finger}
                  </span>
                  {(obs.densityPerMm != null || patternSummary(obs.patternCodes)) && (
                    <span className="text-base leading-relaxed text-[var(--text)]">
                      {obs.densityPerMm != null && (
                        <>
                          密度{" "}
                          <span className="text-[22px] font-bold leading-none text-[var(--heading)]">
                            {obs.densityPerMm}
                          </span>{" "}
                          本/mm
                        </>
                      )}
                      {obs.densityPerMm != null && patternSummary(obs.patternCodes) && "／"}
                      {patternSummary(obs.patternCodes) && (
                        <>形：{patternSummary(obs.patternCodes)}</>
                      )}
                    </span>
                  )}
                  <span className="flex flex-wrap gap-2">
                    {isDummySubject(obs.subjectName) && (
                      <span className="rounded-full border border-[var(--accent)] bg-[var(--surface)] px-3 py-0.5 text-sm font-bold text-[var(--accent-strong)]">
                        ダミー
                      </span>
                    )}
                    <span
                      className={`rounded-full px-3 py-0.5 text-sm font-bold ${
                        obs.status === "finalized"
                          ? "bg-[var(--accent)] text-white"
                          : "bg-[var(--paper)] text-[var(--text)]"
                      }`}
                    >
                      {obs.status === "finalized" ? "確定済み" : "下書き"}
                    </span>
                    {obs.hasClinicalFlag && (
                      <span className="rounded-full bg-[var(--alert-bg)] px-3 py-0.5 text-sm font-bold text-[var(--alert)]">
                        臨床フラグあり
                      </span>
                    )}
                    {obs.hasVideo && (
                      <span className="rounded-full bg-[var(--paper)] px-3 py-0.5 text-sm font-bold text-[var(--text)]">
                        動画あり
                      </span>
                    )}
                    {research && obs.trialName && (
                      <span className="rounded-full bg-[var(--paper)] px-3 py-0.5 text-sm font-bold text-[var(--text)]">
                        試験：{obs.trialName}
                      </span>
                    )}
                    {obs.flowSpeedMmPerSec != null && (
                      <span className="rounded-full bg-[var(--paper)] px-3 py-0.5 text-base font-bold text-[var(--text)]">
                        血流速度{" "}
                        <span className="text-lg text-[var(--heading)]">
                          {obs.flowSpeedMmPerSec.toFixed(2)}
                        </span>{" "}
                        mm/秒（参考値）
                      </span>
                    )}
                  </span>
                </span>
              </button>
              <button
                type="button"
                aria-pressed={selectedIds.includes(obs.id)}
                aria-label={`${obs.subjectName}（${formatDateTime(obs.observedAt)}）を比較に選ぶ`}
                onClick={() => toggleSelect(obs.id)}
                className={`shrink-0 border-l border-[var(--border)] px-3 text-base font-bold ${
                  selectedIds.includes(obs.id)
                    ? "bg-[var(--accent)] text-white"
                    : "text-[var(--accent-strong)]"
                }`}
              >
                {selectedIds.includes(obs.id) ? "選択中" : "比べる"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ================= 新しい観察 ================= */

/** 研究用モードの「新しい観察」。従来の詳細フォームをそのまま使う。 */
function NewScreen({
  go,
  customerId,
}: {
  go: (v: View) => void;
  customerId?: string;
}) {
  const queryClient = useQueryClient();
  const [analyzing, setAnalyzing] = useState(false);
  // datetime-local displays whole minutes. Preserve the original seconds for chronological sorting.
  const [startedAt] = useState(() => new Date().toISOString());
  const [form, setForm] = useState<FindingsState>(() => emptyFindings(isoToLocalInput(startedAt)));
  const aiExam = useAiExam("capillary");
  usePreselectedCustomer(customerId, (customer) =>
    setForm((f) => ({
      ...f,
      customer,
      subjectName: customer.displayName,
      subjectId: customer.localCode ?? "",
    })),
  );
  const [images, setImages] = useState<CapturedImage[]>([]);
  const [tipReadings, setTipReadings] = useState<Record<string, TipReading>>({});
  const [primaryIndex, setPrimaryIndex] = useState(0);
  const [video, setVideo] = useState<CapturedVideo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cap = useCapturePanel({
    capillaryGuide: true,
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
    failureHint: "AI候補・自動計測を使う場合は、静止画も撮影してください。",
  });

  const observationTime = form.observedAtLocal === isoToLocalInput(startedAt) ? startedAt : form.observedAtLocal;
  const alignment = useFieldGuide(form.customer?.id, form.finger, images.map(i=>i.previewUrl), cap.cameraOn, observationTime);

  const create = useMutation({
    mutationFn: async () => {
      const keys = images.map((img) => img.previewUrl);
      const payload = findingsToPayload(
        form,
        keys,
        (images[primaryIndex] ?? images[0])?.previewUrl ?? null,
      );
      return api.createObservation({
        ...payload,
        observedAt: new Date(observationTime).toISOString(),
        fieldLinks: alignment.links,
        // 画像ごとの視野の記録（画像の並び順）。
        imageCounts: keys.map((key) => form.densityFields[key] ?? null),
        images: images.map((img) => ({
          sourceKey: img.previewUrl,
          tipReading: tipReadings[img.previewUrl],
          frame: img.frame,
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
    if (create.isPending || create.isSuccess) return;
    if (!form.customer) {
      setError("お客様を選んでください。");
      return;
    }
    if (!form.observedAtLocal || Number.isNaN(new Date(form.observedAtLocal).getTime())) {
      setError("観察日時を入力してください。");
      return;
    }
    setError(null);
    create.mutate();
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold tracking-wide text-[var(--heading)]">検査をはじめる</h1>
        <CaptureToolbar cap={cap} />
        <MeasurementGuide/>
        <button
          type="button"
          onClick={() => go({ kind: "list" })}
          className="min-h-14 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-5 text-lg text-[var(--text)]"
        >
          検査履歴に戻る
        </button>
      </div>

      <StepNav />

      {/* lg以上：左＝操作・所見フォーム（カラム内スクロール）、右＝画像画面（全面）。
          lg未満：ラッパーを display:contents にして従来どおりの縦積み
          （見出し→メディア上部固定→操作→フォーム）に戻す。 */}
      <div className="flex flex-col gap-5 lg:grid lg:h-[calc(100dvh-13rem)] lg:min-h-[400px] lg:grid-cols-[352px_minmax(0,1fr)] lg:gap-4">
        <div className="contents lg:order-1 lg:flex lg:min-h-0 lg:flex-col lg:gap-8 lg:overflow-y-auto lg:pr-1">
          <CaptureIntro
            support={cap.support}
            id="obs-step-capture"
            className="order-1 scroll-mt-32 lg:scroll-mt-4"
          />
          {alignment.panel && <div className="order-3">{alignment.panel}</div>}
          <CaptureControls cap={cap} className="order-3" />
          <div id="obs-step-findings" className="order-4 scroll-mt-32 lg:scroll-mt-4">
            <FindingsForm
              value={form}
              onChange={setForm}
              trialMode={true}
              measureImageUrl={
                (images[primaryIndex] ?? images[0])?.previewUrl ?? null
              }
              onRead={(key, reading) => setTipReadings(old => ({ ...old, [key]: reading }))}
              measureImages={images.map((img, i) => ({
                tipReading: tipReadings[img.previewUrl],
                key: img.previewUrl,
                url: img.previewUrl,
                frame: img.frame ?? null,
                isPrimary: i === (images[primaryIndex] ? primaryIndex : 0),
              }))}
              aiImageAvailable={!cap.guide.running && images.length > 0}
              aiImageUrl={
                (images[primaryIndex] ?? images[0])?.previewUrl ?? null
              }
              aiTierSlot={<AiTierSelector exam={aiExam} />}
              aiLabel={(base, step) => aiButtonLabel(aiExam, base, step)}
              onAnalyzing={setAnalyzing}
              onAskAi={() =>
                withAiExam(aiExam, "analysis", async (proExamId) => {
                  // 対象は編集中のドラフトの主画像1枚。画像だけを送る。
                  const img = images[primaryIndex] ?? images[0];
                  if (!img) throw new Error("画像がありません。");
                  return api.analyzeImagePatterns({
                    image: { dataBase64: img.dataBase64, mimeType: img.mimeType },
                    proExamId,
                  });
                })
              }
              onDraftReport={() =>
                withAiExam(aiExam, "report", (proExamId) => api.draftReportText({ ...draftArgsFromForm(form), proExamId }))
              }
            />
          </div>
          {error && (
            <p role="alert" className="order-5 text-lg font-medium text-[var(--alert)]">
              {error}
            </p>
          )}
          <div className="sticky bottom-0 z-20 order-6 -mx-4 border-t border-[var(--border)] bg-[var(--bg)]/95 px-4 py-3 shadow-[0_-8px_16px_-12px_rgba(11,37,69,0.35)] backdrop-blur max-lg:shrink-0 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 lg:pb-1">
            <button
              type="button"
              disabled={cap.guide.running || cap.busy || create.isPending || create.isSuccess || analyzing}
              onClick={handleSave}
              className="min-h-16 w-full rounded-[var(--radius)] bg-[var(--accent)] px-6 text-xl font-bold text-white disabled:opacity-40"
            >
              {create.isPending ? "下書きを保存しています…" : "下書き保存して確認する"}
            </button>
          </div>
        </div>
        <div className="contents lg:order-2 lg:block lg:min-h-0">
          <CaptureMediaDisplay
            alignment={alignment.overlay}
            cap={cap}
            className="order-2 lg:h-full"
            afterImages={!cap.guide.running && <VideoStillNote still={still} className="lg:shrink-0" />}
          />
        </div>
      </div>
    </div>
  );
}

/* ================= レポート ================= */

export function ReportScreen({
  id,
  go,
  mode,
  finishSurvey,
}: {
  finishSurvey?:()=>void;
  id: string;
  go: (v: View) => void;
  mode: AppMode;
}) {
  const queryClient = useQueryClient();
  const [printHost, setPrintHost] = useState<HTMLSpanElement | null>(null);
  const authState = useAuth();
  // 観察の削除は Firestore ルールで管理者（admin）のみ許可されているため、
  // ボタンも管理者にだけ出す（一般スタッフでは必ず失敗する操作を出さない）。
  const isAdmin =
    authState.status === "ready" && authState.staff.role === "admin";
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const detail = useQuery({
    queryKey: ["observation", id],
    queryFn: () => api.getObservation({ id }),
  });
  const obs = detail.data?.observation ?? null;
  useAccessLog(obs && !finishSurvey ? { action: "report.view", targetType: "observation", targetId: id, patientId: obs.patientId ?? null } : null);


  // 同じ対象者の履歴から直前の観察を探す（ビフォアアフター比較用）。
  const history = useQuery({
    queryKey: ["subjectHistory", id],
    queryFn: () => api.getSubjectHistory({ id, comparison:true }),
    retry:1,
    gcTime:0,refetchOnWindowFocus:false,
  });
  const prior=history.data?.previous;
  const prevObs=!history.isError && prior && obs?.patientId && prior.patientId===obs.patientId ? prior : null;
  const prevId=prevObs?.id;
  const mediaMissing=(visit:typeof obs)=>visit?.images.some(image=>!image.url) || visit?.patternFrames?.some(image=>!image.url);
  const missingCurrent=mediaMissing(obs) || (!!obs?.video && !obs.video.url);
  const missingPrevious=mediaMissing(prevObs);
  const historyPending=history.isFetching || history.isPending;

  const [selectedVideo,setSelectedVideo] = useState("");
  const clip = obs?.video?.storagePath;
  const includeVideoPath = clip && selectedVideo === clip ? clip : undefined;
  const finalize = useMutation({
    mutationFn: async (includeVideoPath:string|undefined) => {
      if (obs?.status === "finalized" && obs.reportId) {
        const { token,includesVideo } = await api.issueReportQr({ reportId: obs.reportId, ...(includeVideoPath ? {includeVideoPath} : {}) });
        return { reportId: obs.reportId, receiveToken: token, includesVideo, claimError: null };
      }
      return api.finalizeObservation(includeVideoPath ? {id,includeVideoPath} : {id});
    },
    onMutate: () => setActionError(null),
    onSuccess: (res,videoPath) => {
      setSelectedVideo("");
      if (res.receiveToken && !res.includesVideo && videoPath) setActionError("動画を追加できなかったため、写真のみで発行しました。");
      queryClient.setQueryData<Awaited<ReturnType<typeof api.getObservation>>>(["observation", id], old =>
        old?.observation ? { observation: { ...old.observation, status: "finalized", reportId: res.reportId, receiveToken: res.receiveToken } } : old,
      );
      void queryClient.invalidateQueries({ queryKey: ["observation", id] });
      void queryClient.invalidateQueries({ queryKey: ["observations"] });
    },
    onError: (e) => setActionError(describeFirebaseError(e)),
  });
  const check=useReportSaveCheck();
  const [accepted,setAccepted]=useState<string|null>(null);
  const results=obs ? sixItems(obs) : [];
  const incomplete=results.filter(row=>!row.result);
  const pending=obs?.status==="draft" && incomplete.length ? reviewKey(obs,results) : null;
  const reviewed=pending!=null && pending===accepted;
  const missing=obs?.status==="draft" ? incomplete.map(row=>row.label) : obs ? missingItems(obs) : [];
  const hints=obs ? staffSteps(obs,results) : [];
  const recorded=results.filter(item=>item.result).map(item=>item.label);
  const needsFlow=!!obs?.video && results.some(row=>(row.id==="speed" || row.id==="stability") && !row.result);
  const requestIssue=(channel:"qr"|"email"="qr")=>{
    if(!obs || finalize.isPending)return;
    const draft=obs.status!=="finalized";
    const sendMail=channel==="email";
    const target=sendMail?"閲覧リンク":"QR";
    const videoPath=sendMail?undefined:includeVideoPath;
    check.run({missing, reviewed,
      label:draft ? "この内容で確定して"+target+"を発行する" : "この内容で"+target+"を発行する",
      note:(draft ? "今の内容で確定して"+target+"を発行します。" :
        "発行すると以前の未使用のQRとメールのリンクは無効になります。")+
        (videoPath?"今回の動画もQRで再生できます。":sendMail?"動画は含みません。メールはまだ送信されません。":""),
      proceed:()=>finalize.mutate(videoPath)});
  };
  const reportId = obs?.status === "finalized" ? obs.reportId ?? "" : "";
  const token = reportId && finalize.data?.reportId === reportId ? finalize.data.receiveToken : obs?.receiveToken;
  const issuedWithVideo = !!token && (finalize.data?.reportId === reportId ?
    finalize.data.includesVideo === true : api.cachedVideoFlag(reportId));
  const qr = {
    ...useReportQr(reportId, finalize.isPending ? null : token ?? null),
    draft: obs?.status !== "finalized",
    busy: finalize.isPending,
    issue: requestIssue,
    includesVideo: issuedWithVideo,
    resetVideo: ()=>setSelectedVideo(""),
    videoControl: clip && <div className="no-print grid gap-2 border-l-4 border-[var(--accent)] bg-white px-4 py-3">
        {token && <strong>発行済みのQR　{issuedWithVideo ? "今回の動画あり" : "動画なし"}</strong>}
        <label className="flex min-h-12 cursor-pointer items-center gap-3 text-lg">
          <input type="checkbox" checked={!!includeVideoPath} disabled={finalize.isPending}
            onChange={e=>setSelectedVideo(e.target.checked ? clip : "")}/>
          {token ? "再発行するQR" : "発行するQR"}に今回の動画を含める
        </label>
        {includeVideoPath && <p>有効期間中、QRを持つ人はログインせずに今回の動画を再生できます。音声や映り込みもご確認ください。</p>}
        {token && <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="min-h-12 rounded border border-[var(--accent)] px-4 font-bold text-[var(--accent)]"
            disabled={finalize.isPending} onClick={()=>requestIssue("qr")}>動画{includeVideoPath?"あり":"なし"}でQRを再発行</button>
          <span>再発行すると以前の未使用のQRとメールのリンクは無効になります。</span>
        </div>}
      </div>,
    error: finalize.data?.claimError ? "確定済みです。閲覧リンクを発行できませんでした。" + finalize.data.claimError : null,
  };

  const remove = useMutation({
    mutationFn: () => api.deleteObservation({ id }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["observations"] });
      go({ kind: "list" });
    },
    onError: (e) => setActionError(describeFirebaseError(e)),
  });

  if (detail.isPending) return <LoadingState label={detail.isPaused?"通信の回復を待っています…":"検査記録と写真を読み込んでいます…"} />;
  if (detail.error || !obs)
    return (
      <div className="flex flex-col gap-4">
        <p role="alert" className="text-lg text-[var(--alert)]">
          レポートを読み込めませんでした。
        </p>
        <button type="button" className="min-h-12 self-start rounded border px-4" disabled={detail.isFetching}
          onClick={()=>void detail.refetch()}>{detail.isFetching?"確認中…":"レポートを再読み込み"}</button>
        <button
          type="button"
          onClick={() => go({ kind: "list" })}
          className="min-h-14 self-start rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-5 text-lg text-[var(--text)]"
        >
          検査履歴に戻る
        </button>
      </div>
    );

  // Do not mount printing, sharing or the report until the draft has been reviewed.
  if(obs.status==="draft" && detail.isFetching && !detail.isFetchedAfterMount)return <LoadingState/>;
  if(pending && !reviewed)return <ReportReview key={pending} obs={obs} rows={results}
    onRetry={target=>target==="video" && obs.video
      ? go({kind:"measure",id}) : go({kind:"edit",id,recheck:target})}
    onSkip={()=>{setAccepted(pending);window.scrollTo({top:0});}}
    onExit={()=>go({kind:"list"})}/>;

  if(finishSurvey && obs.status==="draft"){
    const gaps=[...measurements(obs).values()].filter(m=>m.calibrationSource && m.calibrationSource!=="saved")
      .map(m=>geometry(m).spacing?.max??0);
    const metrics=Object.fromEntries(results.map(r=>[r.id,r.result?.value??null]));
    return <BaselineSurvey key={obs.patientId} id={id} patientId={obs.patientId}
      eligible={obs.consent?.futureResearch==="granted"}
      metrics={{...metrics,maxGapUm:Math.max(0,...gaps)||null,umPerPx:obs.calibrationUmPerPx??null}}
      done={finishSurvey}/>;
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="no-print flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => go({ kind: "list" })}
          className="min-h-12 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 text-base text-[var(--text)]"
        >
          検査履歴に戻る
        </button>
        <button
          type="button"
          onClick={() => go({ kind: "edit", id })}
          className="min-h-12 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 text-base text-[var(--text)]"
        >
          編集する
        </button>
        <WithdrawSurvey id={id} patientId={obs.patientId}/>
        {prevId != null && (
          <button
            type="button"
            onClick={() => go({ kind: "compare", beforeId: prevId, afterId: id })}
            className="min-h-12 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] px-4 text-base font-bold text-[var(--accent-strong)]"
          >
            前回と比べる（ビフォアアフター）
          </button>
        )}
        <MeasurementGuide/>
        {obs.video && (
          <button
            type="button"
            onClick={() => go({ kind: "measure", id })}
            className={"min-h-12 rounded-[var(--radius)] border px-4 text-base "+(needsFlow ?
              "border-[var(--accent)] bg-[var(--accent)] font-bold text-white" :
              "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]")}
          >
            血流速度を測る
          </button>
        )}
        {obs.status==="finalized" && <span className="ml-auto font-bold text-[var(--accent)]">確定済み</span>}
        {!obs.patientId && <span ref={setPrintHost}/>}
      </div>

      {actionError && (
        <p role="alert" className="no-print text-lg font-medium text-[var(--alert)]">
          {actionError}
        </p>
      )}

      {(history.isError || missingCurrent || missingPrevious) &&
        <section className="no-print patient-next" role="alert">
          {history.isError && <p>履歴を取得できないため、前回との比較を表示できません。</p>}
          {missingCurrent && <p>今回の写真または動画の一部を読み込めませんでした。</p>}
          {missingPrevious && <p>前回の写真の一部を読み込めませんでした。</p>}
          <button type="button" className="min-h-12 rounded border px-4 font-bold"
            disabled={detail.isFetching || history.isFetching}
            onClick={()=>{
              if(missingCurrent)void detail.refetch();
              if(history.isError || missingPrevious)void history.refetch();
            }}>{detail.isFetching || history.isFetching?"確認中…":"読み込めなかった記録を再確認"}</button>
        </section>}
      {!obs.patientId && qr.videoControl}
      {check.dialog}
      {(obs.status!=="finalized" || hints.length>0 || recorded.length<results.length) && <div className="no-print patient-next" data-testid="staff-report-check">
        <strong>{obs.status!=="finalized" ? "下書き保存済み" : "お渡し内容の確認"}</strong>
        {obs.status!=="finalized" && <p>検査履歴からいつでも続きを入力できます。お渡しの方法は下の「レポートのお渡し」から選べます。</p>}
        <p><strong>{recorded.length ? "今回の掲載項目　"+recorded.length+" / "+results.length : "撮影記録のみ　評価なし"}</strong>　{recorded.length ? recorded.join("・") : "本数・形などの評価は含まれません。"}</p>
        {!reviewed && obs.status==="finalized" && recorded.length<results.length && <div className="rv-actions">
          {results.some(r=>r.id!=="speed" && r.id!=="stability" && !r.result) &&
            <button type="button" onClick={()=>go({kind:"edit",id,recheck:"photos"})}>{obs.images.length?"保存した写真を再確認":"写真を追加して確認"}</button>}
          {needsFlow && <button type="button" onClick={()=>go({kind:"measure",id})}>保存した動画で流れを確認</button>}
        </div>}
        {reviewed && <div className="rv-actions">
          <button type="button" onClick={()=>{setAccepted(null);window.scrollTo({top:0});}}>未確認の項目を見直す</button>
        </div>}
        {!reviewed && hints.length>0 && <details open={missing.length>0 || needsFlow || undefined} className="mt-2">
          <summary className="cursor-pointer font-bold">結果を追加するには（スタッフ用）</summary>
          <ul className="list-disc pl-5">{hints.map(step=><li key={step}>{step}</li>)}</ul>
        </details>}
      </div>}
        {obs.patientId ? (
          <ReportDeliveryBox customerId={obs.patientId} reportKind="capillary" reportId={id} observedAt={obs.observedAt} qr={qr} setPrintHost={setPrintHost} />
      ) : <DeliveryQrPanel qr={qr} />}

      <div className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] shadow-sm">
        <ReportBody
          printHost={printHost}
          reviewed={reviewed}
          obs={obs}
          prev={prevObs}
          historyPending={historyPending}
          historyFailed={history.isError}
          history={(history.data?.observations ?? [])
            .filter(o => o.observedAt < obs.observedAt || (o.observedAt === obs.observedAt && o.id <= obs.id))
            .map((o) => ({ id: o.id, observedAt: o.observedAt, value: o.densityPerMm }))}
          qrDataUrl={qr.dataUrl}
          trialMode={mode === "research"}
        />
      </div>


      {isAdmin && (
      <div className="no-print flex flex-col gap-3 border-t border-[var(--border)] pt-4">
        {confirmDelete ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-lg font-medium text-[var(--alert)]">
              この観察レポートと画像をすべて削除します。よろしいですか？
            </p>
            <button
              type="button"
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
              className="min-h-14 rounded-[var(--radius)] bg-[var(--alert)] px-5 text-lg font-bold text-white disabled:opacity-40"
            >
              削除する
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="min-h-12 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 text-base text-[var(--text)]"
            >
              やめる
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="min-h-14 self-start rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-5 text-lg text-[var(--alert)]"
          >
            このレポートを削除する
          </button>
        )}
      </div>
      )}
    </div>
  );
}

/* ================= 編集 ================= */

function EditScreen({
  id,
  go,
  mode,
  recheck,
}: {
  id: string;
  recheck?:ReviewTarget;
  go: (v: View) => void;
  mode: AppMode;
}) {
  const queryClient = useQueryClient();
  const detail = useQuery({
    queryKey: ["observation", id],
    queryFn: () => api.getObservation({ id }),
  });
  const obs = detail.data?.observation ?? null;
  const [analyzing, setAnalyzing] = useState(false);
  const [form, setForm] = useState<FindingsState | null>(null);
  const aiExam = useAiExam("capillary");
  const [error, setError] = useState<string | null>(null);
  const editCheck=useReportSaveCheck();
  const reload=usePhotoRetry(obs,recheck==="photos");
  const initializedFor = useRef<string | null>(null);
  const addFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (obs && initializedFor.current !== obs.id) {
      initializedFor.current = obs.id;
      setForm({
        customer: obs.customer,
        subjectName: obs.subjectName,
        subjectId: obs.subjectId ?? "",
        observedAtLocal: isoToLocalInput(obs.observedAt),
        finger: obs.finger,
        roomTempC: obs.roomTempC != null ? String(obs.roomTempC) : "",
        restMinutes: obs.restMinutes != null ? String(obs.restMinutes) : "",
        restrictionsOk: obs.restrictionsOk,
        consent: obs.consent,
        densityPerMm: obs.densityPerMm != null ? String(obs.densityPerMm) : "",
        densityFields: fromStoredFields(obs.densityFields),
        flow: obs.flow ?? "",
        color: obs.color ?? "",
        flags: {
          giant: obs.flagGiant,
          hemorrhage: obs.flagHemorrhage,
          loss: obs.flagLoss,
          ramified: obs.flagRamified,
        },
        patterns: obs.patterns,
        changeVsPrev: obs.changeVsPrev ?? "",
        // まとめ欄には手直し済みの保存値だけを入れる（自動組立の文は
        // フォーム側でプレビュー表示し、欄が空ならそちらが使われる）。
        summary: obs.summaryNote ?? "",
        adviceMemo: obs.adviceMemo ?? "",
        nextNote: obs.nextNote ?? "",
        referralGiven: obs.referralGiven,
        trialName: obs.trialName ?? "",
        trialGroup: obs.trialGroup ?? "",
        interventions: obs.interventions.map((iv) => ({
          category: iv.category,
          gasType: iv.gasType ?? "hydrogen",
          detail: iv.detail,
          timing: iv.timing,
        })),
      });
    }
  }, [obs]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["observation", id] });
    void queryClient.invalidateQueries({ queryKey: ["observations"] });
  };

  const update = useMutation({
    mutationFn: async (f: FindingsState) => {
      const stored = detail.data?.observation?.images ?? [];
      const keys = stored.map((img) => img.id);
      const payload = findingsToPayload(
        f,
        keys,
        (stored.find((img) => img.isPrimary) ?? stored[0])?.id ?? null,
      );
      const original = detail.data?.observation?.observedAt;
      if (original && f.observedAtLocal === isoToLocalInput(original)) payload.observedAt = original;
      const args: UpdateArgs = {
        id,
        ...payload,
        // 画像ごとの視野の記録（いまある画像のぶんだけ）。
        densityFields: toStoredFields(keys, f.densityFields),
        // 校正値は計測画面で管理するため、編集では既存値をそのまま保持する。
        calibrationUmPerPx:
          detail.data?.observation?.calibrationUmPerPx ?? undefined,
      };
      return api.updateObservation(args);
    },
    onSuccess: () => {
      refresh();
      go({ kind: "report", id });
    },
    onError: (e) => setError(`保存できませんでした：${describeFirebaseError(e)}`),
  });

  const addImage = useMutation({
    mutationFn: async (file: File) => {
      const captured = await fileToCaptured(file);
      return api.addImage({
        observationId: id,
        image: { dataBase64: captured.dataBase64, mimeType: captured.mimeType },
        makePrimary: false,
      });
    },
    onSuccess: refresh,
    onError: (e) => setError(describeFirebaseError(e)),
  });

  const removeImage = useMutation({
    mutationFn: (imageId: string) =>
      api.removeImage({ imageId, observationId: id }),
    onSuccess: refresh,
    onError: (e) => setError(describeFirebaseError(e)),
  });

  const setPrimary = useMutation({
    mutationFn: (imageId: string) =>
      api.setPrimaryImage({ observationId: id, imageId }),
    onSuccess: refresh,
    onError: (e) => setError(describeFirebaseError(e)),
  });

  const videoFileRef = useRef<HTMLInputElement | null>(null);
  const replaceVideo = useMutation({
    mutationFn: async (file: File) => {
      const captured = await fileToCapturedVideo(file);
      return api.setVideo({
        observationId: id,
        video: {
          blob: captured.blob,
          mimeType: captured.mimeType,
          durationSec: captured.durationSec ?? undefined,
        },
      });
    },
    onSuccess: refresh,
    onError: (e) => setError(describeFirebaseError(e)),
  });

  const removeVideo = useMutation({
    mutationFn: () => api.removeVideo({ observationId: id }),
    onSuccess: refresh,
    onError: (e) => setError(describeFirebaseError(e)),
  });

  // 保存済みの動画から静止画を切り出して画像として追加する。
  // 動画だけの観察でも AI候補・自動計測（静止画が対象）を使えるようにするため。
  const extractStill = useMutation({
    mutationFn: async () => {
      const current = detail.data?.observation;
      if (!current?.video) throw new Error("動画が登録されていません");
      const blob = await api.fetchStoredBlob(current.video.storagePath);
      const url = URL.createObjectURL(blob);
      try {
        // 保存済みの動画でも、いちばん鮮明な場面を選んで切り出す。
        const frame = (await captureSharpestFramesFromVideoUrl(url, 1)).frames[0].image;
        try {
          return await api.addImage({
            observationId: id,
            image: { dataBase64: frame.dataBase64, mimeType: frame.mimeType },
            makePrimary: current.images.length === 0,
          });
        } finally {
          URL.revokeObjectURL(frame.previewUrl);
        }
      } finally {
        URL.revokeObjectURL(url);
      }
    },
    onSuccess: refresh,
    onError: (e) => setError(describeFirebaseError(e)),
  });

  if (detail.isPending || (!form && !detail.error && obs)) return <LoadingState />;
  if (detail.error || !obs || !form)
    return (
      <p role="alert" className="text-lg text-[var(--alert)]">
        レポートを読み込めませんでした。
      </p>
    );

  const photoMeasures = measurements(obs);
  const retrying=!!recheck;
  const selectedPhoto=obs.images.find(img=>img.isPrimary) ?? obs.images[0];
  const localPhoto=(img:typeof obs.images[number])=>reload.values.get(img.id)?.url ?? img.url;
  const jump=(target:string)=>document.querySelector<HTMLElement>(target)?.scrollIntoView({block:"center"});
  const handleSave = () => {
    if (!form.customer) {
      setError("お客様を選んでください。");
      return;
    }
    if (!form.observedAtLocal || Number.isNaN(new Date(form.observedAtLocal).getTime())) {
      setError("観察日時を入力してください。");
      return;
    }
    setError(null);
    if(update.isPending || analyzing || reload.busy || addImage.isPending || replaceVideo.isPending || removeVideo.isPending || extractStill.isPending || removeImage.isPending || setPrimary.isPending)return;
    const value=form.densityPerMm.trim();
    const missing=obs.status==="finalized" ? missingItems({...obs,patterns:form.patterns,densityPerMm:value ? Number(value) : null}) : [];
    editCheck.run({missing,label:"変更を保存する",note:"保存すると、発行済みの有効なQRで開くレポートにも変更が反映されます。",proceed:()=>update.mutate(form)});
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {editCheck.dialog}
        <h1 className="text-xl font-bold tracking-wide text-[var(--heading)]">{retrying ? "未確認の項目を再評価" : "レポートを編集"}</h1>
        <MeasurementGuide/>
        <button
          type="button"
          onClick={() => go({ kind: "report", id })}
          className="min-h-14 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-5 text-lg text-[var(--text)]"
        >
          {retrying && obs.status==="draft" ? "作成前の確認に戻る" : "レポートに戻る"}
        </button>
      </div>

      <StepNav />

      {/* lg以上：左＝操作・所見フォーム（カラム内スクロール）、右＝画像・動画の表示面。
          lg未満：ラッパーを display:contents にして従来どおりの縦積みに戻す。 */}
      <div className="flex flex-col gap-5 lg:grid lg:h-[calc(100dvh-13rem)] lg:min-h-[400px] lg:grid-cols-[minmax(380px,440px)_minmax(0,1fr)] lg:gap-4">
        <div className="contents lg:order-1 lg:flex lg:min-h-0 lg:flex-col lg:gap-8 lg:overflow-y-auto lg:pr-1">
          {retrying && <section className="rv-reload order-first" data-testid="staff-retry">
            {recheck==="photos" ? <>
              <h2>保存した写真を再確認</h2>
              <p role="status">{!obs.images.length ? "写真を追加するか、動画から静止画を選んでください。" :
                (reload.busy ? "読み込み中" : "確認終了")+"　成功 "+reload.values.size+" / "+obs.images.length+"枚"+(reload.failed.length?"　失敗 "+reload.failed.length+"枚":"")}</p>
              {!!reload.retrying.length && <p role="status">写真{reload.retrying.join("・")}を自動で再読み込みしています。</p>}
              {!!reload.failed.length && <div role="alert">{reload.failed.map(f=><p key={f.number}>写真{f.number}　{f.message}</p>)}</div>}
              {!!obs.images.length && <>
              <p>本数は写真に印を付けて確認します。幅や間隔も同じ画面で測ります。</p>
                <p>形は図から選べます。AIを使うときだけ「AIに判定させる」を押してください。</p>
                <div className="rv-actions">
                  <button type="button" disabled={reload.busy} onClick={()=>jump('[data-testid="field-row"]')}>本数・幅・間隔を確認</button>
                  <button type="button" onClick={()=>jump('section[aria-label="形のパターン"] h2')}>形を確認</button>
                  {!!reload.failed.length && <button type="button" disabled={reload.busy} onClick={reload.again}>失敗した写真だけ再読み込み</button>}
                </div>
              </>}
            </> : <>
              <h2>{obs.video ? "動画を確認" : "動画を追加して再確認"}</h2>
              <p>{obs.video ? "撮り直した場合は、下のボタンで動画を差し替えてください。" : "下のボタンで今回の動画を追加してください。保存後に測る位置を選びます。"}</p>
            </>}
            <p>写真・動画の変更はその場で保存されます。所見を保存すると、6項目を再確認します。</p>
          </section>}
          {obs.images.length < 5 && (
            <div className="order-2 flex flex-col gap-3">
              <button
                type="button"
                disabled={addImage.isPending}
                onClick={() => addFileRef.current?.click()}
                className="min-h-14 self-start rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] px-5 text-lg font-bold text-[var(--accent-strong)] disabled:opacity-40"
              >
                {addImage.isPending ? "追加しています…" : "画像ファイルを追加する"}
              </button>
              <input
                ref={addFileRef}
                type="file"
                accept="image/*"
                aria-label="画像ファイルを追加する"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) addImage.mutate(file);
                  e.target.value = "";
                }}
              />
            </div>
          )}

          <div className={(retrying && recheck==="video" ? "order-1" : "order-4")+" flex flex-col gap-3"}>
            {obs.video ? (
              <>
                <p className="text-base text-[var(--dim)]">
                  動画を差し替えると、保存済みの血流速度の計測結果は消えます。新しい動画で測り直してください。{retrying && obs.status==="draft" ? "保存後に「動画を再読み込みして評価する」を選んでください。" : "計測はレポート画面の「血流速度を測る」から行います。"}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={replaceVideo.isPending}
                    onClick={() => videoFileRef.current?.click()}
                    className="min-h-14 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] px-5 text-lg font-bold text-[var(--accent-strong)] disabled:opacity-40"
                  >
                    {replaceVideo.isPending ? "設定しています…" : "動画ファイルで差し替える"}
                  </button>
                  <button
                    type="button"
                    disabled={removeVideo.isPending}
                    onClick={() => removeVideo.mutate()}
                    className="min-h-14 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-5 text-lg text-[var(--alert)] disabled:opacity-40"
                  >
                    動画を削除する（計測結果も消えます）
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                disabled={replaceVideo.isPending}
                onClick={() => videoFileRef.current?.click()}
                className="min-h-14 self-start rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] px-5 text-lg font-bold text-[var(--accent-strong)] disabled:opacity-40"
              >
                {replaceVideo.isPending ? "設定しています…" : "動画ファイルを追加する"}
              </button>
            )}
            <input
              ref={videoFileRef}
              type="file"
              accept="video/webm,video/mp4"
              aria-label="動画ファイルを設定する"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) replaceVideo.mutate(file);
                e.target.value = "";
              }}
            />
          </div>

          <div id="obs-step-findings" className="order-5 scroll-mt-32 lg:scroll-mt-4">
            <FindingsForm
              value={form}
              onChange={setForm}
              trialMode={mode === "research"}
              measureImageUrl={selectedPhoto ? localPhoto(selectedPhoto) : null}
              measureImages={obs.images.map((img) => ({
                tipReading: recheck==="photos" ? reload.values.get(img.id)?.reading : img.tipReading,
                frame: img.frame ?? photoMeasures.get(img.id)?.frame,
                key: img.id,
                url: localPhoto(img),
                isPrimary: img.isPrimary,
              }))}
              calibrationUmPerPx={obs.calibrationUmPerPx}
              aiImageAvailable={obs.images.length > 0}
              aiImageUrl={selectedPhoto ? localPhoto(selectedPhoto) : null}
              aiTierSlot={<AiTierSelector exam={aiExam} />}
              aiLabel={(base, step) => aiButtonLabel(aiExam, base, step)}
              onAnalyzing={setAnalyzing}
              onAskAi={() =>
                withAiExam(aiExam, "analysis", async (proExamId) => {
                  // 対象は保存済みの主画像1枚（id = Storage パス）。
                  // Storage から読み出して base64 化し、画像だけを送る。
                  const primary =
                    obs.images.find((img) => img.isPrimary) ?? obs.images[0];
                  if (!primary) throw new Error("画像がありません。");
                  const image = await api.fetchStoredImageInput(primary.id);
                  return api.analyzeImagePatterns({ image, proExamId });
                })
              }
              onDraftReport={() =>
                withAiExam(aiExam, "report", (proExamId) => api.draftReportText({ ...draftArgsFromForm(form), proExamId }))
              }
            />
          </div>

          {error && (
            <p role="alert" className="order-6 text-lg font-medium text-[var(--alert)]">
              {error}
            </p>
          )}
          <div className="sticky bottom-0 z-20 order-7 -mx-4 border-t border-[var(--border)] bg-[var(--bg)]/95 px-4 py-3 shadow-[0_-8px_16px_-12px_rgba(11,37,69,0.35)] backdrop-blur sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 lg:pb-1">
            <button
              type="button"
              disabled={update.isPending || analyzing || reload.busy || addImage.isPending || replaceVideo.isPending || removeVideo.isPending || extractStill.isPending || removeImage.isPending || setPrimary.isPending}
              onClick={handleSave}
              className="min-h-16 w-full rounded-[var(--radius)] bg-[var(--accent)] px-6 text-xl font-bold text-white disabled:opacity-40"
            >
              {update.isPending ? "保存しています…" : retrying ? "保存して6項目を再確認" : "変更を保存する"}
            </button>
          </div>
        </div>

        <div className="contents lg:order-2 lg:flex lg:min-h-0 lg:flex-col lg:gap-8 lg:overflow-y-auto">
          <section
            id="obs-step-capture"
            aria-label="登録済みの画像"
            className="order-1 flex scroll-mt-32 flex-col gap-3 lg:scroll-mt-4"
          >
            <h2 className="text-xl font-bold text-[var(--text)]">登録済みの画像（{obs.images.length}枚）</h2>
            {obs.images.length > 0 ? (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
                {obs.images.map((img, i) => (
                  <li
                    key={img.id}
                    className="flex flex-col gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-2"
                  >
                    <div className="relative">
                      <img src={localPhoto(img)} alt={`観察画像 ${i + 1}`} className="aspect-[4/3] w-full rounded object-contain bg-[var(--video-bg)]" />
                      <span className="photo-zoom" data-testid="registered-zoom">
                        {zoomLabel(photoMeasures.get(img.id), img.frame) || "倍率不明"}
                      </span>
                    </div>
                    {img.isPrimary ? (
                      <span className="text-center text-base font-bold text-[var(--accent-strong)]">
                        代表画像
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPrimary.mutate(img.id)}
                        className="min-h-11 rounded border border-[var(--border)] px-2 text-base text-[var(--text)]"
                      >
                        代表にする
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => removeImage.mutate(img.id)}
                      aria-label={`画像 ${i + 1} を削除`}
                      className="min-h-11 rounded border border-[var(--border)] px-2 text-base text-[var(--alert)]"
                    >
                      削除
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-lg text-[var(--dim)]">画像は登録されていません。</p>
            )}
          </section>

          <section aria-label="登録済みの動画" className="order-3 flex flex-col gap-3">
            <h2 className="text-xl font-bold text-[var(--text)]">登録済みの動画</h2>
            {obs.video ? (
              <>
                <video
                  src={obs.video.url}
                  controls
                  playsInline
                  aria-label="登録済みの観察動画"
                  className="aspect-video w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--video-bg)]"
                />
                {obs.images.length < 5 && (
                  <div className="flex flex-col gap-1">
                    <button
                      type="button"
                      disabled={extractStill.isPending}
                      onClick={() => extractStill.mutate()}
                      className="min-h-14 self-start rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] px-5 text-lg font-bold text-[var(--accent-strong)] disabled:opacity-40"
                    >
                      {extractStill.isPending
                        ? "切り出しています…"
                        : "動画から静止画を切り出して画像に追加する"}
                    </button>
                    <p className="text-base text-[var(--dim)]">
                      AI候補と自動計測は静止画が対象です。静止画が無い観察では、動画から切り出した1枚を代表画像として追加できます。
                    </p>
                  </div>
                )}
              </>
            ) : (
              <p className="text-lg text-[var(--dim)]">動画は登録されていません。</p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

/* ================= 血流速度の計測 ================= */

function MeasureScreen({ id, go }: { id: string; go: (v: View) => void }) {
  const detail = useQuery({
    queryKey: ["observation", id],
    queryFn: () => api.getObservation({ id }),
  });
  const obs = detail.data?.observation ?? null;

  if (detail.isPending) return <LoadingState />;
  if (detail.error || !obs || !obs.video)
    return (
      <div className="flex flex-col gap-4">
        <p role="alert" className="text-lg text-[var(--alert)]">
          計測に使う動画が登録されていません。
        </p>
        <button
          type="button"
          onClick={() => go({ kind: "report", id })}
          className="min-h-14 self-start rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-5 text-lg text-[var(--text)]"
        >
          レポートに戻る
        </button>
      </div>
    );

  return (
    <><div className="rv-actions">
      <MeasurementGuide/>
      {obs.status==="draft" && <button type="button" onClick={()=>go({kind:"edit",id,recheck:"video"})}>撮り直した動画を選ぶ画面へ</button>}
    </div>
    <FlowMeasure
      key={obs.video.storagePath}
      draft={obs.status==="draft"}
      savedCheck={obs.flowCheck}
      observationId={id}
      videoUrl={obs.video.url}
      videoStoragePath={obs.video.storagePath}
      initialCalibrationUmPerPx={obs.calibrationUmPerPx}
      savedResult={
        obs.flowSpeedPxPerSec != null
          ? {
              pxPerSec: obs.flowSpeedPxPerSec,
              mmPerSec: obs.flowSpeedMmPerSec,
              method: obs.flowSpeedMethod ?? "auto",
            }
          : null
      }
      onClose={() => go({ kind: "report", id })}
    /></>
  );
}

/* ================= 本体 ================= */

export function CapillaryApp({ initialView, onHome }: { initialView: "list" | "new"; onHome: () => void }) {
  const [view, setView] = useState<View>({ kind: initialView });
  const [mode, setMode] = useState<AppMode>(() => loadMode());
  // 肌・頭皮：保存のあと「次の検査をはじめる」で、画面を作り直す。
  const [examSeq, setExamSeq] = useState(0);
  // Only a fresh capillary capture starts the survey. Keep it through staff rechecks.
  const [surveyId,setSurveyId]=useState<string|null>(null);
  const go = (v: View) => {
    if(view.kind==="new" && v.kind==="report")setSurveyId(v.id);
    else if(!("id" in v) || v.id!==surveyId)setSurveyId(null);
    setView(v);
    window.scrollTo({ top: 0 });
  };
  const [target, setTarget] = useState<AppTarget>(() => loadTarget());
  const remember = (key: string, value: string) => {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // 保存できなくても、この画面を開いている間は切り替えが効く。
    }
  };
  const changeMode = (next: AppMode) => {
    setMode(next);
    remember(MODE_KEY, next);
  };
  const changeTarget = (next: AppTarget) => {
    setTarget(next);
    remember(TARGET_KEY, next);
    // 設定画面では、選択中の対象をもう一度押しても検査に移る。
    if (view.kind === "manage" || view.kind === "salonSettings") {
      go({ kind: "new" });
    }
  };

  // 観察の入力・編集画面は分割レイアウトで画像を大きく見せるため幅を広げる。
  // 一般検査の新しい観察も2カラム化したので同じく広げる。
  // それ以外の画面の幅は従来どおり。
  const wideView = view.kind === "edit" || view.kind === "new";
  const authNow = useAuth();
  const myRole = authNow.status === "ready" ? authNow.staff.role : "staff";
  if (authNow.status === "ready") setSelfUid(authNow.staff.uid);

  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <AppNav
        onHome={() => {
          if (view.kind !== "list" && !window.confirm("トップに戻りますか？ 未保存の入力や撮影内容は失われます。")) return;
          onHome();
        }}
        view={view}
        go={go}
        mode={mode}
        onModeChange={changeMode}
        target={target}
        onTargetChange={changeTarget}
        wide={wideView}
        role={myRole}
        userName={authNow.status === "ready" ? (authNow.staff.displayName ?? "") : ""}
        userEmail={authNow.status === "ready" ? (authNow.staff.email ?? "") : ""}
      />
      <main
        className={`mx-auto w-full px-4 sm:px-6 ${wideView ? "max-w-[1680px] pb-3 pt-3" : "max-w-6xl pb-10 pt-4"}`}
      >
        <div id="scope-consent-action" className="no-print text-right" />
        <CreditReturnNotice />
        {view.kind === "list" && <ListScreen go={go} mode={mode} />}
        {view.kind === "new" &&
          (target !== "capillary" ? (
            // key：対象を切り替えたら、撮った画像を持ち越さない。
            <SiteExamScreen
              key={`${target}:${examSeq}`}
              go={go}
              kind={target}
              research={mode === "research"}
              customerId={view.customerId}
              onRestart={() => {
                setExamSeq((n) => n + 1);
                window.scrollTo({ top: 0 });
              }}
            />
          ) : mode === "simple" ? (
            <SimpleNewScreen go={go} customerId={view.customerId} />
          ) : (
            <NewScreen go={go} customerId={view.customerId} />
          ))}
        {view.kind === "customers" && <CustomerListScreen go={go} register={view.register} />}
        {view.kind === "salonSettings" && myRole === "manager" && <SalonSettingsScreen />}
        {view.kind === "manage" && myRole === "admin" && (
          <ManageScreen
            onOpenCustomer={(id) => go({ kind: "customer", id })}
            onRegisterCustomer={() => go({ kind: "customers", register: true })}
          />
        )}
        {view.kind === "customer" && <CustomerDetailScreen key={view.id} id={view.id} go={go} justCreated={view.justCreated} />}
        {view.kind === "report" && (
          <ReportScreen key={view.id} id={view.id} go={go} mode={mode} finishSurvey={surveyId===view.id?()=>setSurveyId(null):undefined} />
        )}
        {view.kind === "edit" && (
          <EditScreen key={view.id} id={view.id} go={go} mode={mode} recheck={view.recheck} />
        )}
        {view.kind === "measure" && <MeasureScreen id={view.id} go={go} />}
        {view.kind === "trialData" && (
          <TrialDataScreen onBack={() => go({ kind: "list" })} />
        )}
        {view.kind === "compare" && (
          <CompareScreen
            beforeId={view.beforeId}
            afterId={view.afterId}
            onBackToList={() => go({ kind: "list" })}
            onOpenReport={(rid) => go({ kind: "report", id: rid })}
            trialMode={mode === "research"}
          />
        )}
      </main>
    </div>
  );
}
