// レポート表示。どの回・どの人のレポートでも、項目と並びを同じにする（標準の並び）：
//   ⓪毛細血管について（短い説明。指先だけの話に見えないように）
//   → ①今回の観察画像（数えた位置つき）→ ②計測値と所見 → ③本数の推移 → ④前回との比較
//   → ⑤見られた形 → ⑥所見のまとめ（スタッフが書いたときだけ）→ ⑦アドバイス
//   → ⑧今回の目安（今の状態を保つ／継続して観察。本数・生活のヒント・次回もここに書く）
//   → ⑨撮影の条件 → ⑩同意の記録
// 医療機関への受診をすすめる回だけは、今回の目安（受診案内）を先頭に出す。
// 記録の無い項目は、その項目だけを出さない（並びは変えない）。⓪①②⑤⑧⑨は必ず出す。
// 2026-11-29、ユーザーの指示：「トップから継続観察のコメントは要らない、最後で」
// 「最初に毛細血管についてのちょっとした情報を入れてから」。
// 形の説明は、見え方／この一覧での見方（名前どおりの読み方）／研究で分かっていること
// （文献で確かめた形だけ）／生活のヒント（reportGuide.ts）。「原因」と言い切る文などの
// もとの説明は、研究用の表示のときだけ出す。
// 数値の変化は事実の表示に留め、良し悪しの判定文は出さない。
// 印刷時は #report-print だけがA4レイアウトで出る（theme.css の @media print）。

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { sharedReportUrl } from "./sharedReportUrl";
import type { ObservationRecord } from "./api";
import {
capillaryChangeLabels,
capillaryClinicalFlagLabels,
capillaryColorLabels,
capillaryFingerLabels,
capillaryFlowLabels,
capillaryPatternByCode,
patternNumberByCode,
type ClinicalFlagKey,
} from "./patterns";
import { consentMethodText, consentReportRows } from "./consentText";
import { VisitComparison, PhotoDetail, FieldGeometry } from "./ScopeViewer";
import { comparison, milestones } from "./fieldReview";
import { Overview, ThreeVisits, PrintDigest } from "./ReportDigest";
import { MeasurementLevels } from "./MeasurementLevels";
import { flowText } from "./flowSegments";
import { CountDetails, PatternEvidence } from "./ReportEvidence";
import { CountedImage } from "./CountedImage";
import { fromStoredFields, representativeMeasurement, summarizeFields } from "./densityFields";
import { TrendChart } from "./TrendChart";
import type { TrendInput } from "./trend";
import { PatternDiagram } from "./PatternDiagram";
import {
  buildReportGuide,
  CAPILLARY_INTRO,
  FOLLOW_LEVEL_LABELS,
  shapeGuideByCode,
} from "./reportGuide";
import { LogoMark } from "./Logo";
import { AiCompareBlock } from "./AiCompare";
import { CapillaryGradeChart } from "./CapillaryGradeChart";
import { GradeBasis } from "./GradeBasis";
import { CAPILLARY_GRADE_BASIS } from "./gradeBasis";
import { densityGrade, shapeGrade } from "./capillaryGrades";
import {
colorLabel,
conditionSummaryText,
conditionWarnings,
fingerLabel,
flagTextOf,
flowLabel,
formatDensity,
formatSigned,
formatSpeed,
patternBaseline,
patternDiff,
patternNamesOf,
} from "./compare";
import {
interventionLine,
interventionTimingLabels,
interventionsBetween,
} from "./trial";

export type ObservationDetail = ObservationRecord | null;
type Observation = ObservationRecord;

const DISCLAIMER =
  "このレポートは観察の記録と生活アドバイスです。診断は症状と検査を合わせて医療機関で行います。";

/** 種データのダミーレポートかどうか（対象者名に「（ダミー）」を含む）。 */
/**
 * レポートを印刷する。画面のボタンは large（お渡し用。文字を大きくして読みやすくする）だけ。
 * compact（控え用。文字を小さくして枚数を少なくする）は、2026-11-29 にユーザーの判断「枚数を少なくはいらない」で
 * ボタンを外した。印刷の指定（theme.css）は残してある。
 * 切り替えは html の data-print 属性で行い、大きさそのものは theme.css の @media print にある。
 */
export function printReport(size: "large" | "compact" = "large"): void {
  document.documentElement.dataset.print = size;
  window.print();
}

/** 本数（密度）の、レポートでの呼び方。 */
const DENSITY_LABEL = "本数（1mmあたり）";

const CALIBRATION_LABELS: Record<string, string> = {
  auto_scale: "自動で読み取り",
  manual: "画像の上で合わせた値",
  saved: "前に合わせた値",
  scope_field: "スコープの登録値から計算",
};

export function isDummySubject(subjectName: string): boolean {
  return subjectName.includes("（ダミー）");
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 日付だけ（比較の図の説明など、短く出したいところ用）。 */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

export function activeFlags(obs: Observation): ClinicalFlagKey[] {
  const flags: ClinicalFlagKey[] = [];
  if (obs.flagGiant) flags.push("giant");
  if (obs.flagHemorrhage) flags.push("hemorrhage");
  if (obs.flagLoss) flags.push("loss");
  if (obs.flagRamified) flags.push("ramified");
  return flags;
}

export function useReportQr(id: string, token: string | null) {
  const payload = id && token ? sharedReportUrl(window.location.origin, id, token) : "";
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ payload: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!payload) {
      setResult(null);
      return;
    }
    let cancelled = false;
    // 端末内で作成。余白を4セル確保し、画面でも印刷でも拡大できる形にする。
    void Promise.resolve().then(() => QRCode.toString(payload, {
      type: "svg", width: 480, margin: 4, errorCorrectionLevel: "M",
    })).then(svg => {
      if (!cancelled) setResult({ payload, url: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg) });
    }).catch(() => {
      if (!cancelled) setResult({ payload, url: null });
    });
    return () => { cancelled = true; };
  }, [payload, attempt]);
  // 別のレポートへ移った直後にも、古いQRは一瞬も出さない。
  const current = result?.payload === payload ? result : null;
  return {
    dataUrl: current?.url ?? null,
    failed: current?.url === null,
    rendering: !!payload && !current,
    retry: () => { setResult(null); setAttempt(n => n + 1); },
  };
}

export function useQrDataUrl(id: string, token: string | null) {
  return useReportQr(id, token).dataUrl;
}

export function ReportBody({
  obs,
  prev: supplied,
  qrDataUrl,
  trialMode = false,
  history,
}: {
  obs: Observation;
  /** 同じ顧客の、この回までの本数の記録（推移グラフ用）。2回分以上あるときだけグラフを出す。 */
  history?: TrendInput[];
  /** 同じ対象者の直前の観察（ビフォアアフター比較欄用）。なければ欄ごと出さない。 */
  prev?: Observation | null;
  qrDataUrl?: string | null;
  /** 研究用モードのときだけ、試験名・群・実施内容を表示する。 */
  trialMode?: boolean;
}) {
  const prev = supplied && supplied.patientId === obs.patientId && supplied.id !== obs.id ? supplied : null;
  const flags = activeFlags(obs);
  const primary = obs.images.find((i) => i.isPrimary) ?? obs.images[0];
  const others = obs.images.filter((i) => i !== primary);

  // 前回との比較（ビフォアアフター）欄の材料。prev がなければ欄ごと出さない。
  const prevWarnings = prev ? conditionWarnings(prev, obs) : [];
  const prevPd = prev ? patternDiff(prev, obs) : null;
  const criteria = prev ? comparison(prev,obs) : null;
  const steps = milestones(history ?? [],prev,obs);
  const compareRows: { label: string; value: string }[] = [];
  if (prev && prevPd) {
    compareRows.push({
      label: DENSITY_LABEL,
      value:
        criteria?.densityDelta && prev.densityPerMm != null && obs.densityPerMm != null
          ? `${formatDensity(prev.densityPerMm)} → ${formatDensity(obs.densityPerMm)}（${formatSigned(obs.densityPerMm - prev.densityPerMm, 1)} 本）`
          : `${formatDensity(prev.densityPerMm)} → ${formatDensity(obs.densityPerMm)}`,
    });
    compareRows.push({
      label: "血流速度（参考値）",
      value:
        criteria?.speedDelta && prev.flowSpeedMmPerSec != null && obs.flowSpeedMmPerSec != null
          ? `${formatSpeed(prev)} → ${formatSpeed(obs)}（${formatSigned(obs.flowSpeedMmPerSec - prev.flowSpeedMmPerSec, 2)} mm/秒）`
          : `${formatSpeed(prev)} → ${formatSpeed(obs)}`,
    });
    compareRows.push({
      label: "流れの印象",
      value: `${flowLabel(prev.flow)} → ${flowLabel(obs.flow)}`,
    });
    compareRows.push({
      label: "色の印象",
      value: `${colorLabel(prev.color)} → ${colorLabel(obs.color)}`,
    });
    // 形の比較は、両回に形の記録があるときだけ増減として表示する。
    // 片方に記録がない回との差を「今回のみ記録した形」と表示しない。
    const baseline = patternBaseline(prev, obs);
    const shapeParts: string[] = [];
    if (baseline === "both") {
      if (prevPd.added.length > 0)
        shapeParts.push(`新たに見られた形：${prevPd.added.join("、")}`);
      if (prevPd.removed.length > 0)
        shapeParts.push(`前回のみ記録した形：${prevPd.removed.join("、")}`);
    }
    compareRows.push({
      label: "形の変化",
      value:
        baseline === "before_missing"
          ? `今回の形：${patternNamesOf(obs).join("、")}（前回は形の記録がないため、今回を基準として記録しました）`
          : baseline === "after_missing"
            ? `前回の形：${patternNamesOf(prev).join("、")}（今回は形の記録がありません）`
            : baseline === "none"
              ? "形の記録がありません"
              : shapeParts.length > 0
                ? shapeParts.join("／")
                : "前回と同じ種類の形を記録しました",
    });
    compareRows.push({
      label: "臨床フラグ",
      value: `${flagTextOf(prev)} → ${flagTextOf(obs)}`,
    });
    if (trialMode) {
      const between = interventionsBetween(prev, obs);
      compareRows.push({
        label: "この間に実施したこと",
        value:
          between.length > 0
            ? between.map((item) => interventionLine(item.iv)).join("／")
            : "記録なし",
      });
    }
  }

  // ②計測値と所見：数値は大きく、印象は一覧で。
  // 視野（画像）ごとに数えた記録。視野の平均が今回の本数と合うときだけ使う
  // （本数を手で書き換えた回は、数えた記録が今の本数のものではない）。
  const imageKeys = obs.images.map((img) => img.id);
  const fieldCounts = fromStoredFields(obs.densityFields ?? []);
  const fieldSummary = summarizeFields(imageKeys, fieldCounts);
  const fieldsValid =
    fieldSummary.meanDensity != null && fieldSummary.meanDensity === obs.densityPerMm;
  // 観察画像（代表画像）に重ねるのは、その画像で数えた記録だけ。
  const primaryKey = (obs.images.find((img) => img.isPrimary) ?? obs.images[0])?.id ?? null;
  const primaryCount = primaryKey ? fieldCounts[primaryKey] : undefined;
  const measurement =
    fieldsValid && primaryCount?.status === "counted" ? primaryCount.measurement : null;
  // 目盛りの記録などに使う、代表の1視野（代表画像で数えていなければ、最初に数えた視野）。
  const anyMeasurement = fieldsValid
    ? representativeMeasurement(imageKeys, primaryKey, fieldCounts)
    : null;
  const impressions: { label: string; value: string }[] = [];
  if (obs.flow)
    impressions.push({ label: "流れの印象", value: capillaryFlowLabels[obs.flow] ?? obs.flow });
  if (obs.color)
    impressions.push({ label: "色の印象", value: capillaryColorLabels[obs.color] ?? obs.color });
  if (obs.changeVsPrev)
    impressions.push({
      label: "前回比較",
      value: capillaryChangeLabels[obs.changeVsPrev] ?? obs.changeVsPrev,
    });

  // ③本数の推移：本数の記録が2回分以上あるときだけ出す。
  const trendRows = (history ?? []).filter((r) => r.value != null);
  const showTrend = trendRows.length >= 2;

  // ⑩同意の記録：お客様が選んだ内容を、そのままの言葉で載せる（確認していない回は出さない）。
  const consentRows = obs.consent ? consentReportRows(obs.consent) : [];

  // ⓪今回の目安：選ばれた形と臨床フラグから、結論を先に書く。
  const pendingTips = obs.images.some(img =>
    !fieldCounts[img.id] && img.tipReading && img.tipReading.kind !== "unclear");
  const guide = buildReportGuide({
    pendingTips,
    patterns: obs.patterns,
    flagLabels: flags.map((f) => capillaryClinicalFlagLabels[f]),
    density: obs.densityPerMm,
    prevDensity: prev?.densityPerMm ?? null,
    comparable: prevWarnings.length === 0,
    comparisonUnverified: !!prev && prevWarnings.length===0 && !criteria?.densityDelta,
  });

  // ⑨撮影の条件：比べるときの前提になる記録。
  const conditions: { label: string; value: string }[] = [
    { label: "撮影した指", value: capillaryFingerLabels[obs.finger] ?? obs.finger },
  ];
  if (obs.roomTempC != null) conditions.push({ label: "室温", value: `${obs.roomTempC}℃` });
  if (obs.restMinutes != null)
    conditions.push({ label: "安静時間", value: `${obs.restMinutes}分` });
  conditions.push({
    label: "撮影前の制限の確認",
    value: obs.restrictionsOk ? "確認済み" : "未確認",
  });
  if (anyMeasurement)
    conditions.push({
      label: "目盛り",
      value: `${CALIBRATION_LABELS[anyMeasurement.calibrationSource ?? "manual"]}（${anyMeasurement.umPerPx.toFixed(2)} μm/px）`,
    });
  else if (obs.calibrationUmPerPx != null)
    conditions.push({ label: "校正値", value: `${obs.calibrationUmPerPx} μm/px` });
  if (trialMode && obs.trialName)
    conditions.push({ label: "試験名", value: obs.trialName });
  if (trialMode && obs.trialGroup)
    conditions.push({ label: "群", value: obs.trialGroup });

  // 今回の目安（結論の一言・見られた形・本数・生活のヒント・次回）。
  // ふだんはレポートの最後のほうに出す。医療機関への受診をすすめる回だけ、先頭に出す。
  const guideAtTop = guide.level === "consult";
  const guideBlock = (
    <>
      <h2 className="r-sec" style={guideAtTop ? { marginTop: 0 } : undefined}>
        今回の目安
      </h2>
        <div
          role={guide.level === "consult" ? "alert" : undefined}
          data-testid="report-guide"
          data-level={guide.level}
          className={
            guide.level === "consult"
              ? "r-keep r-nobreak rounded-[var(--radius)] border-2 border-[var(--alert)] bg-[var(--alert-bg)] p-4"
              : "r-keep r-nobreak r-card"
          }
        >
          {/* 色はインラインで決める（theme.css の指定は Tailwind のクラスより強い）。 */}
          <p
            className="r-guide"
            style={{ color: guide.level === "consult" ? "var(--alert)" : "var(--heading)" }}
          >
            {guide.headline}
          </p>
          <p className="r-body mt-1">{guide.text}</p>
          {obs.nextNote && <p className="r-body whitespace-pre-wrap">{obs.nextNote}</p>}
          {flags.length > 0 && (
            <p className="r-small mt-1">
              今回の観察で、次の項目が確認されました：
              {flags.map((f) => capillaryClinicalFlagLabels[f]).join("、")}。
              {obs.referralGiven
                ? "受診案内は行いました。"
                : "まだ受診案内を行っていない場合は、このレポートをお渡しする際にあわせてご案内ください。"}
            </p>
          )}
        </div>
    </>
  );

  return (
    <div id="report-print" className="bg-[var(--surface)]">
      <div className="bg-[var(--paper)] px-5 py-4 sm:px-7">
        <div className="r-head flex items-start gap-3">
          <LogoMark size={46} className="mt-1 shrink-0" />
          <div className="min-w-0 flex-1">
            <h1 className="r-title">毛細血管観察レポート</h1>
            {/* 項目の途中で折り返さないよう、項目ごとにまとめる。 */}
            <p className="r-meta mt-1 flex flex-wrap gap-x-5">
              <span>観察日：{formatDateTime(obs.observedAt)}</span>
              <span>
                対象：{obs.subjectName} 様{obs.subjectId ? `（ID：${obs.subjectId}）` : ""}
              </span>
              {obs.customer?.memberNumber && <span>会員番号：{obs.customer.memberNumber}</span>}
            </p>
          </div>
          <p className="r-src r-issuer shrink-0 pt-2 text-right">
            毛細血管 観察・記録システム
            <br />
            メディプロ医薬
          </p>
        </div>
        {isDummySubject(obs.subjectName) && (
          <p className="r-src mt-1">
            ※
            これは表示確認用のダミーレポートです。対象者・所見・観察画像はすべて実在しないサンプルで、観察画像は実写ではありません。
          </p>
        )}
      </div>

      <div className="px-5 py-4 sm:px-7">
        <PrintDigest key={obs.id} obs={obs} prev={prev} qr={qrDataUrl} steps={steps} guide={guide} />
        {guideAtTop && guideBlock}

        <h2 className="r-sec" style={guideAtTop ? undefined : { marginTop: 0 }}>
          毛細血管について
        </h2>
        {/* 短い説明なので、形の説明と同じ小さめの文字（印刷で18pt）。1枚目に観察画像と一緒に収める。 */}
        <p className="r-small" data-testid="capillary-intro">
          {CAPILLARY_INTRO}
        </p>

        <Overview obs={obs} prev={prev} />
        <MeasurementLevels obs={obs} prev={prev} />
        <h2 className="r-sec">今回の観察画像</h2>
        {primary ? (
          <div className="flex flex-col gap-3">
            <CountedImage src={primary.url} alt="代表の観察画像" measurement={measurement} />
            {others.length > 0 && <p className="r-small">画像{obs.images.indexOf(primary) + 1}（代表）</p>}
            {measurement && (
              <p className="r-small">
                番号の点：白い線（{measurement.lengthMm.toFixed(2)} mm）の範囲で数えた先端
              </p>
            )}
            {others.length > 0 && (
              <div className="no-print grid grid-cols-2 gap-3 sm:grid-cols-4">
                {others.map((img) => {
                  const field = fieldCounts[img.id];
                  return <div key={img.id}>
                    <CountedImage src={img.url} alt={`観察画像 ${obs.images.indexOf(img) + 1}`}
                      measurement={fieldsValid && field?.status === "counted" ? field.measurement : null} />
                    <p className="r-small">画像{obs.images.indexOf(img) + 1}</p>
                  </div>;
                })}
              </div>
            )}
          </div>
        ) : (
          <p className="r-body">画像は登録されていません。</p>
        )}

        <PhotoDetail key={"photo-"+obs.id} obs={obs}/>
        {obs.video?.url && (
          <div className="no-print">
            <h2 className="r-sec">今回の観察動画</h2>
            <video
              src={obs.video.url}
              controls
              playsInline
              aria-label="観察動画"
              className="aspect-video w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--video-bg)]"
            />
            {obs.video.durationSec != null && (
              <p className="r-small mt-1">長さ：約{obs.video.durationSec.toFixed(0)}秒</p>
            )}
          </div>
        )}

        {(shapeGrade(obs.patterns, flags.length).score !== null || densityGrade(obs.densityPerMm).score !== null) && (
          <>
            <h2 className="r-sec">今回の評価</h2>
            <CapillaryGradeChart
              now={{ patterns: obs.patterns, flagCount: flags.length, density: obs.densityPerMm }}
              previous={
                prev && criteria?.densityDelta
                  ? { patterns: prev.patterns, flagCount: activeFlags(prev).length, density: prev.densityPerMm }
                  : null
              }
              trialMode={trialMode}
            />
            <GradeBasis lines={CAPILLARY_GRADE_BASIS} />
          </>
        )}

        <h2 className="r-sec">計測値と所見</h2>
        <div className={`r-keep grid gap-3 ${obs.flowSpeedPxPerSec != null ? "sm:grid-cols-2" : ""}`}>
          <div className="r-card">
            <p className="r-small font-bold">{DENSITY_LABEL}</p>
            {obs.densityPerMm != null ? (
              <p>
                <span className="r-big">{obs.densityPerMm}</span>
                <span className="r-num"> 本/mm</span>
              </p>
            ) : (
              <p className="r-small">{pendingTips ? "未確定（先端候補あり）" : "記録なし"}</p>
            )}
            {fieldsValid && fieldSummary.countedCount >= 2 ? (
              <p className="r-small">
                {fieldSummary.countedCount}か所で数えた平均（{fieldSummary.densities.join("、")} 本/mm）
              </p>
            ) : (
              anyMeasurement && (
                <p className="r-small">
                  数えた本数 {anyMeasurement.count}本／範囲 {anyMeasurement.lengthMm.toFixed(2)} mm
                </p>
              )
            )}
            <CountDetails obs={obs} fields={fieldCounts} summary={fieldSummary} valid={fieldsValid} pending={pendingTips} />
            {prev && criteria?.densityDelta && prev.densityPerMm != null && obs.densityPerMm != null && (
              <p className="r-small">
                前回 {prev.densityPerMm} 本/mm（{formatSigned(obs.densityPerMm - prev.densityPerMm, 1)} 本）
              </p>
            )}
          </div>
          {obs.flowSpeedPxPerSec != null && (
            <div className="r-card">
              <p className="r-small font-bold">血流速度（参考値）</p>
              {obs.flowSpeedMmPerSec != null ? (
                <p>
                  <span className="r-big">{obs.flowSpeedMmPerSec.toFixed(2)}</span>
                  <span className="r-num"> mm/秒</span>
                </p>
              ) : (
                <p>
                  <span className="r-big">{obs.flowSpeedPxPerSec.toFixed(1)}</span>
                  <span className="r-num"> ピクセル/秒</span>
                </p>
              )}
              {obs.flowSpeedMethod === "auto" && <p className="r-small">{flowText(obs.segmentsPx,obs.calibrationUmPerPx)}</p>}
              {prev && criteria?.speedDelta && prev.flowSpeedMmPerSec != null && obs.flowSpeedMmPerSec != null && (
                <p className="r-small">
                  前回 {prev.flowSpeedMmPerSec.toFixed(2)} mm/秒（
                  {formatSigned(obs.flowSpeedMmPerSec - prev.flowSpeedMmPerSec, 2)} mm/秒）
                </p>
              )}
            </div>
          )}
        </div>
        <FieldGeometry obs={obs}/>
        {impressions.length > 0 && (
          <dl className="mt-3 grid gap-x-6 gap-y-1 sm:grid-cols-2">
            {impressions.map((f) => (
              <div key={f.label} className="flex items-baseline gap-2">
                <dt className="r-small shrink-0 font-bold">{f.label}：</dt>
                <dd className="r-small">{f.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {flags.length > 0 ? (
          <p className="r-small mt-2 font-bold text-[var(--alert)]">
            臨床フラグ：{flags.map((f) => capillaryClinicalFlagLabels[f]).join("、")}
          </p>
        ) : (
          <p className="r-small mt-2">臨床フラグ：なし</p>
        )}

        <ThreeVisits steps={steps} />
        {showTrend && (
          <div className="r-keep">
            <h2 className="r-sec">本数の推移</h2>
            <TrendChart rows={trendRows} highlightId={obs.id} latestLabel="今回" large />
          </div>
        )}

        {prev && (
          <>
            <h2 className="r-sec">前回との比較（ビフォアアフター）</h2>
            <VisitComparison key={prev.id+":"+obs.id} before={prev} after={obs}/>
            {prevWarnings.length > 0 ? (
              <p className="r-small mt-2 font-bold text-[var(--alert)]">
                撮影条件が前回と異なるため、数値の単純比較はできません。{prevWarnings.join(" ")}
              </p>
            ) : (
              <p className="r-small mt-2">
                {prev ? conditionSummaryText(prev, obs) : null}
              </p>
            )}
            {obs.aiCompare && obs.aiCompare.previousId === prev.id &&
              prev.finger === obs.finger && prevWarnings.length===0 && (
              <AiCompareBlock compare={obs.aiCompare} currentSrc={primary?.url ?? null} />
            )}
            <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
              {compareRows.map((row) => (
                <div key={row.label} className="flex items-baseline gap-2">
                  <dt className="r-small shrink-0 font-bold">{row.label}：</dt>
                  <dd
                    className={
                      row.label === DENSITY_LABEL || row.label.startsWith("血流速度")
                        ? "r-num"
                        : "r-small"
                    }
                  >
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          </>
        )}

        <h2 className="r-sec">見られた形</h2>
        {obs.patterns.length > 0 ? (
          <div className="flex flex-col gap-3">
            {obs.patterns.map((code) => {
              const pattern = capillaryPatternByCode[code];
              if (!pattern) return null;
              const shape = shapeGuideByCode[code];
              const matched = obs.patternMatches?.some(m => m.code === code &&
                (obs.images.some(img => img.id === m.imageKey) || obs.patternFrames?.some(img => img.id === m.imageKey)));
              return (
                <article
                  key={code}
                  className="r-keep rounded-[var(--radius)] border border-[var(--border)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-[var(--accent)] px-4 py-2">
                    <h3 className="r-pattern text-lg font-bold text-white">
                      No.{patternNumberByCode[code] ?? "―"} {pattern.name}
                    </h3>
                    {shape && (
                      <span
                        data-testid="shape-level"
                        className="r-level"
                        style={{ color: shape.level === "consult" ? "var(--alert)" : "var(--heading)" }}
                      >
                        {FOLLOW_LEVEL_LABELS[shape.level]}
                      </span>
                    )}
                  </div>
                  {matched && <PatternEvidence obs={obs} code={code} name={pattern.name} />}
                  <div className="r-pattern-body flex flex-col gap-3 px-4 py-3 sm:flex-row">
                    {!matched && <PatternDiagram
                      code={code}
                      title={`${pattern.name}の模式図`}
                      className="r-pattern-fig h-28 w-full shrink-0 rounded border border-[var(--border)] sm:w-52"
                    />}
                    <div className="r-pattern-text flex flex-col gap-1">
                      {shape ? (
                        <>
                          <p className="r-body">{shape.seen}</p>
                          {shape.level === "consult" ? (
                            <>
                              {shape.known && (
                                <p className="r-small" data-testid="shape-known">
                                  {shape.known}
                                </p>
                              )}
                              <p className="r-small font-bold" data-testid="shape-tip">
                                {shape.view}
                                {shape.tip}
                              </p>
                            </>
                          ) : (
                            <>
                              <p className="r-small" data-testid="shape-view">
                                <span className="font-bold">この一覧での見方：</span>
                                {shape.view}
                              </p>
                              {shape.known && (
                                <p className="r-small" data-testid="shape-known">
                                  <span className="font-bold">研究で分かっていること：</span>
                                  {shape.known}
                                </p>
                              )}
                              <p className="r-small" data-testid="shape-tip">
                                <span className="font-bold">生活のヒント：</span>
                                {shape.tip}
                              </p>
                            </>
                          )}
                        </>
                      ) : (
                        <p className="r-body">{pattern.feature}</p>
                      )}
                      {/* 研究用の表示のときだけ、もとの説明（特徴・原因・症状・未病の見方）も出す。 */}
                      {trialMode && (
                        <div data-testid="shape-detail" className="mt-1 border-t border-[var(--border)] pt-1">
                          <p className="r-small">{pattern.feature}</p>
                          <p className="r-why">原因：{pattern.why}</p>
                          <p className="r-small">重なりやすい症状：{pattern.symptoms}</p>
                          <p className="r-small">未病の見方：{pattern.mibyo}</p>
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <p className="r-body">今回は、形の記録がありません。</p>
        )}

        {/* 自動で組み立てた文は「今回の目安」に置き換えた。ここはスタッフが書いた文だけを出す。 */}
        {obs.summaryNote?.trim() && (
          <>
            <h2 className="r-sec">所見のまとめ</h2>
            <p className="r-body whitespace-pre-wrap">{obs.summaryNote}</p>
          </>
        )}

        {obs.adviceMemo && (
          <>
            <h2 className="r-sec">アドバイス</h2>
            <p className="r-body whitespace-pre-wrap">{obs.adviceMemo}</p>
          </>
        )}

        {!guideAtTop && guideBlock}

        <div className="r-keep">
          <h2 className="r-sec">撮影の条件</h2>
          <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
            {conditions.map((f) => (
              <div key={f.label} className="flex items-baseline gap-2">
                <dt className="r-small shrink-0 font-bold">{f.label}：</dt>
                <dd className="r-small">{f.value}</dd>
              </div>
            ))}
          </dl>
        </div>

        {consentRows.length > 0 && (
          <div className="r-keep">
            <h2 className="r-sec">同意の記録</h2>
            <dl className="flex flex-col gap-y-1">
              {consentRows.map((row) => (
                <div key={row.label} className="flex flex-wrap items-baseline gap-x-2">
                  <dt className="r-small shrink-0 font-bold">{row.label}：</dt>
                  <dd className="r-small">{row.value}</dd>
                </div>
              ))}
            </dl>
            <p className="r-small mt-2">
              {obs.consentRecord?.recordedAt &&
                `確認した日：${formatDate(obs.consentRecord.recordedAt)}　`}
              {consentMethodText(obs.consent.method)}
              {obs.consentRecord?.formVersion && `（文面の版：${obs.consentRecord.formVersion}）`}
            </p>
          </div>
        )}

        {trialMode && obs.interventions.length > 0 && (
          <>
            <h2 className="r-sec">実施内容の記録</h2>
            <ul className="flex flex-col gap-1">
              {obs.interventions.map((iv) => (
                <li key={iv.id} className="r-small">
                  {interventionLine(iv)}（タイミング：
                  {interventionTimingLabels[iv.timing] ?? iv.timing}）
                </li>
              ))}
            </ul>
            <p className="r-small mt-1">
              実施内容は記録として記載しています。変化との関係は、この記録だけでは判断できません。
            </p>
          </>
        )}

        {qrDataUrl && (
          <div className="r-keep mt-8 flex items-center gap-4 border-t border-[var(--border)] pt-4">
            <img
              src={qrDataUrl}
              alt="受け取りQRコード"
              className="h-28 w-28 shrink-0 bg-white"
            />
            <p className="r-small">
              スマートフォンのカメラで読み取ると、このレポートを開けます。
            </p>
          </div>
        )}

        <p className="r-src mt-6 border-t border-[var(--border)] pt-3">{DISCLAIMER}</p>
      </div>
    </div>
  );
}

export function ReceiveQr({
  qrDataUrl,
}: {
  id?: string;
  token?: string;
  qrDataUrl: string | null;
}) {
  return (
    <section
      aria-label="レポートのQRコード"
      className="no-print flex flex-wrap items-center gap-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3"
    >
      {qrDataUrl ? (
        <img
          src={qrDataUrl}
          alt="レポートのQRコード"
          data-testid="report-qr"
          className="h-auto w-56 max-w-full rounded border border-[var(--border)] bg-white p-1"
        />
      ) : (
        <p className="text-lg text-[var(--dim)]">QRコードを作成しています…</p>
      )}
      <div className="flex flex-col gap-2">
        <h2 className="text-lg font-bold text-[var(--heading)]">レポートのQRコード</h2>
        <button
          type="button"
          disabled={!qrDataUrl}
          onClick={() => printReport("large")}
          className="min-h-12 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 text-base font-medium text-[var(--text)]"
        >
          レポートと一緒に印刷する
        </button>
      </div>
    </section>
  );
}
