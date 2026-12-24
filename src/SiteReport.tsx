// 肌・頭皮モード（試作）の3つめ「レポート」の画面。
//
// 並びは血管のレポートに合わせる：はじめの短い説明 → 今回の観察画像 → 場所ごとの結果 →
// お手入れのヒント → 今回の目安（結論は最後）。文面は siteReportGuide.ts。
// 印刷は血管のレポートと同じ仕組み（#report-print と r-* のクラス。印刷は大きな文字の1通り）。
// お客様を選んであれば、お名前を載せる。前回の記録があれば「前回との比較」を出す（事実だけ）。
// この部品は、撮ったばかりの回（SkinExam.tsx）と、保存してある回（SiteExamHistory.tsx）の両方で使う。

import { GradeCell, SiteGradeChart } from "./SiteGradeChart";
import { GradeBasis } from "./GradeBasisPanel";
import { SCALP_GRADE_BASIS, SKIN_GRADE_BASIS } from "./gradeBasis";
import type { ReactNode } from "react";
import type { AiCompareResult, AnalyzeSiteImageResult, SiteComment } from "./api";
import { gradeScore, itemAverages, type ExamItem, type SiteGrades } from "./examItems";
import { compareSites } from "./siteCompare";
import { IssuerMark, IssuerText } from "./ReportIssuer";
import { MarkedImage } from "./MarkedImage";
import { AiCompareNotes } from "./AiCompare";
import { formatDate, formatDateTime, printReport } from "./ReportView";
import {
  SITE_REPORT_INTRO,
  SITE_REPORT_TITLE,
  buildSiteReportGuide,
  gradeLabel,
  type SiteExamKind,
} from "./siteReportGuide";
import type { GuideSite } from "./skinSites";

export function ReportStep({
  issuer,
  kind,
  sites,
  images,
  items,
  grades,
  observedAt,
  subjectName,
  previous,
  actions,
  note,
  ai,
  comment,
  compares,
  qrDataUrl,
  printInDelivery,
}: {
  printInDelivery?: boolean;
  /** レポートを開けるQRコード（あれば、印刷の最後に載せる）。 */
  issuer?: import("./api").Issuer|null;
  qrDataUrl?: string | null;
  /** 場所 → AIの読み取り（画像に印を重ね、見えたことを画像の下に出す）。 */
  ai?: Partial<Record<string, AnalyzeSiteImageResult | null>>;
  /** レポートに載せるコメント（あれば、決まった文とお手入れのヒントの代わりに出す）。 */
  comment?: SiteComment | null;
  kind: SiteExamKind;
  sites: GuideSite[];
  /** 場所 → 画像のURL。 */
  images: Partial<Record<string, string>>;
  items: ExamItem[];
  grades: Record<string, SiteGrades>;
  /** 観察の日時。 */
  observedAt: string;
  /** お客様のお名前（選んであるとき）。 */
  subjectName?: string | null;
  /** 前回の記録（あれば、前回との比較を出す）。 */
  previous?: { observedAt: string; images: Partial<Record<string, string>>; grades: Record<string, SiteGrades> } | null;
  /** 高機能で、前回の画像と見比べた結果（場所ごと）。 */
  compares?: Partial<Record<string, AiCompareResult | null>>;
  /** 印刷ボタンの横に並べるボタン（戻る・保存など）。 */
  actions?: ReactNode;
  /** ボタンの下に出す一言。 */
  note?: ReactNode;
}) {
  const shown = sites.filter((s) => images[s.id]);
  const comparison = previous
    ? compareSites({ sites: shown.filter((s) => previous.images[s.id]), items, before: previous.grades, after: grades })
    : [];
  const guide = buildSiteReportGuide({ kind, sites: shown, items, grades });
  const intro = SITE_REPORT_INTRO[kind];
  const hasComment = Boolean(comment && comment.summary.trim() !== "");
  const cell: React.CSSProperties = { padding: "6px 10px", borderBottom: "1px solid var(--border)", textAlign: "left" };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-3">
      {!printInDelivery && <div className="no-print flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => printReport("large")}
          className="min-h-12 rounded-[var(--radius)] bg-[var(--accent)] px-4 text-base font-bold text-white"
        >
          印刷する
        </button>
        {actions}
      </div>}
      {note && <div className="no-print text-base leading-relaxed text-[var(--dim)]">{note}</div>}

      <div
        id="report-print"
        data-testid="site-report"
        className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)]"
      >
        <div className="bg-[var(--paper)] px-5 py-4 sm:px-7">
          <div className="r-head flex items-start gap-3">
            <IssuerMark issuer={issuer}/>
            <div className="min-w-0 flex-1">
              <h1 className="r-title">{SITE_REPORT_TITLE[kind]}</h1>
              <p className="r-meta mt-1 flex flex-wrap gap-x-5">
                <span>観察日：{formatDateTime(observedAt)}</span>
                {subjectName && <span data-testid="site-report-name">対象：{subjectName} 様</span>}
              </p>
            </div>
            <IssuerText issuer={issuer}/>
          </div>
        </div>

        <div className="px-5 py-4 sm:px-7">
          <h2 className="r-sec" style={{ marginTop: 0 }}>
            {intro.heading}
          </h2>
          <p data-testid="site-report-intro" className="r-small">
            {intro.text}
          </p>

          <h2 className="r-sec">今回の観察画像</h2>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(shown.length, 1)}, minmax(0, 1fr))`, gap: 12 }}>
            {shown.map((site) => (
              <figure key={site.id} className="m-0">
                <MarkedImage src={images[site.id]!} alt={`${site.name}の画像`} findings={ai?.[site.id]?.findings ?? []} />
                <figcaption className="r-small mt-1" style={{ fontWeight: 700 }}>
                  {site.number}　{site.name}
                </figcaption>
                {ai?.[site.id]?.tendency && <p className="r-small">{ai[site.id]!.tendency}</p>}
                {(ai?.[site.id]?.findings ?? []).map((f, i) => (
                  <p key={i} className="r-small" data-testid="site-report-finding">
                    <span style={{ fontWeight: 700, color: "var(--accent-strong)" }}>{i + 1}</span>　{f.text}
                  </p>
                ))}
              </figure>
            ))}
          </div>

          {itemAverages(items, shown.map((s) => s.id), grades).some((a) => a.score !== null) && (
            <>
              <h2 className="r-sec">今回の評価</h2>
              <SiteGradeChart
                items={items}
                siteIds={shown.map((s) => s.id)}
                grades={grades}
                previous={previous ? { grades: previous.grades } : null}
              />
              <GradeBasis
                lines={kind === "skin" ? SKIN_GRADE_BASIS : SCALP_GRADE_BASIS}
                items={itemAverages(items, shown.map((s) => s.id), grades)
                  .filter((a) => a.score !== null)
                  .map((a) => a.item.label)}
              />
            </>
          )}

          <h2 className="r-sec">場所ごとの結果</h2>
          <div data-testid="site-report-cards" className="r-narrow-only">
            {shown.map((site) => (
              <div key={site.id} className="mb-3 rounded-[var(--radius)] border border-[var(--border)] p-3">
                <p className="mb-1 text-base font-bold text-[var(--heading)]">
                  {site.number}　{site.name}
                </p>
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-baseline justify-between gap-3 border-t border-[var(--border)] py-1.5 text-base"
                  >
                    <span className="shrink-0 text-[var(--dim)]">{item.label}</span>
                    <span className="text-right">
                      <GradeCell item={item} gradeId={grades[site.id]?.[item.id]} />
                      {gradeScore(item, grades[site.id]?.[item.id]) === null && gradeLabel(item, grades[site.id]?.[item.id])}
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <table data-testid="site-report-table" className="r-small r-nobreak r-wide-only w-full" style={{ borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={{ ...cell, borderBottom: "2px solid var(--border-strong)" }}> </th>
                {shown.map((site) => (
                  <th key={site.id} style={{ ...cell, borderBottom: "2px solid var(--border-strong)", color: "var(--heading)" }}>
                    {site.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <th style={{ ...cell, color: "var(--heading)", whiteSpace: "nowrap" }}>{item.label}</th>
                  {shown.map((site) => (
                    <td key={site.id} style={cell}>
                      <GradeCell item={item} gradeId={grades[site.id]?.[item.id]} />
                      {gradeScore(item, grades[site.id]?.[item.id]) === null && gradeLabel(item, grades[site.id]?.[item.id])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>

          {previous && comparison.length > 0 && (
            <>
              <h2 className="r-sec">前回との比較</h2>
              <p className="r-small">前回：{formatDate(previous.observedAt)}</p>
              <div data-testid="site-report-compare" className="mt-2 flex flex-col gap-3">
                {comparison.map(({ site, changes, sameCount }) => (
                  <div key={site.id} className="r-nobreak r-stack" style={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(0, 3fr)", gap: 12, alignItems: "start" }}>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                      {([["前回", previous.images[site.id]], ["今回", images[site.id]]] as const).map(([when, url]) => {
                        const cmp = compares?.[site.id];
                        const marks = when === "今回" && cmp?.comparable ? cmp.changes : [];
                        // 印は画像全体に対する位置なので、見比べた回は前回・今回とも切り抜かずに出す。
                        const whole = Boolean(cmp?.comparable && cmp.changes.length > 0);
                        return (
                          <figure key={when} className="m-0">
                            {marks.length > 0 ? (
                              <MarkedImage src={url!} alt={`${site.name}の${when}の画像`} findings={marks} small className="r-compare-img w-full rounded" />
                            ) : (
                              <img src={url} alt={`${site.name}の${when}の画像`} className="r-compare-img w-full rounded" style={whole ? undefined : { aspectRatio: "4 / 3", objectFit: "cover" }} />
                            )}
                            <figcaption className="r-src">{when}</figcaption>
                          </figure>
                        );
                      })}
                    </div>
                    <div>
                      <p className="r-small" style={{ fontWeight: 700, color: "var(--heading)" }}>
                        {site.name}
                      </p>
                      {changes.map((c) => (
                        <p key={c.itemLabel} className="r-small">
                          {c.itemLabel}：{c.before} → {c.after}
                        </p>
                      ))}
                      {changes.length === 0 && sameCount > 0 && <p className="r-small">前回と同じ段階でした。</p>}
                      {changes.length > 0 && sameCount > 0 && <p className="r-small">ほかの項目は、前回と同じ段階でした。</p>}
                      {changes.length === 0 && sameCount === 0 && !compares?.[site.id]?.comparable && <p className="r-small">比べられる項目がありませんでした。</p>}
                      {compares?.[site.id] && (
                        <div className="mt-1">
                          <AiCompareNotes compare={compares[site.id]!} />
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {hasComment && (
            <>
              <h2 className="r-sec">今回の所見</h2>
              <p data-testid="site-report-summary" className="r-body whitespace-pre-wrap">
                {comment!.summary}
              </p>
              {comment!.advice.length > 0 && (
                <>
                  <h2 className="r-sec">お手入れの提案</h2>
                  <div data-testid="site-report-advice" className="flex flex-col gap-1">
                    {comment!.advice.map((a, i) => (
                      <p key={i} className="r-body">
                        {a}
                      </p>
                    ))}
                  </div>
                </>
              )}
            </>
          )}

          {!hasComment && guide.hints.length > 0 && (
            <>
              <h2 className="r-sec">お手入れのヒント</h2>
              <p data-testid="site-report-hints" className="r-body">
                {guide.hints.join("")}
              </p>
            </>
          )}

          <h2 className="r-sec">今回の目安</h2>
          <div data-testid="site-report-guide" data-level={guide.level} className="r-keep r-nobreak r-card">
            {/* 色はインラインで決める（theme.css の指定は Tailwind のクラスより強い）。 */}
            <p className="r-guide" style={{ color: "var(--heading)" }}>
              {guide.headline}
            </p>
            {!hasComment && <p className="r-body mt-1">{guide.text}</p>}
            <p className="r-body">{guide.next}</p>
          </div>

          {qrDataUrl && (
            <div className="r-keep mt-8 flex items-center gap-4 border-t border-[var(--border)] pt-4">
              <img src={qrDataUrl} alt="レポートのQRコード" data-testid="site-report-qr" className="h-28 w-28 shrink-0 bg-white" />
              <p className="r-small">スマートフォンのカメラで読み取ると、このレポートを開けます。</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export { MarkedImage } from "./MarkedImage";
