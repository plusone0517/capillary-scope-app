// 肌・頭皮モード（試作）の3つめ「レポート」の画面。
//
// 並びは血管のレポートに合わせる：はじめの短い説明 → 今回の観察画像 → 場所ごとの結果 →
// お手入れのヒント → 今回の目安（結論は最後）。文面は siteReportGuide.ts。
// 印刷は血管のレポートと同じ仕組み（#report-print と r-* のクラス、大きな文字／枚数を少なく）。
// まだ顧客の記録に保存しないので、お名前は載らない。

import type { CapturedImage } from "./camera";
import type { ExamItem, SiteGrades } from "./examItems";
import { LogoMark } from "./Logo";
import { formatDateTime, printReport } from "./ReportView";
import {
  SITE_REPORT_INTRO,
  SITE_REPORT_TITLE,
  buildSiteReportGuide,
  gradeLabel,
  type SiteExamKind,
} from "./siteReportGuide";
import type { GuideSite } from "./skinSites";

export function ReportStep({
  kind,
  sites,
  shots,
  items,
  grades,
  observedAt,
  onBack,
}: {
  kind: SiteExamKind;
  sites: GuideSite[];
  shots: Partial<Record<string, CapturedImage>>;
  items: ExamItem[];
  grades: Record<string, SiteGrades>;
  /** 観察の日時（この画面を開いた回の、はじめの時刻）。 */
  observedAt: string;
  onBack: () => void;
}) {
  const shown = sites.filter((s) => shots[s.id]);
  const guide = buildSiteReportGuide({ kind, sites: shown, items, grades });
  const intro = SITE_REPORT_INTRO[kind];
  const cell: React.CSSProperties = { padding: "6px 10px", borderBottom: "1px solid var(--border)", textAlign: "left" };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <div className="no-print flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => printReport("large")}
          className="min-h-14 rounded-[var(--radius)] bg-[var(--accent)] px-5 text-lg font-bold text-white"
        >
          印刷する（大きな文字）
        </button>
        <button
          type="button"
          onClick={() => printReport("compact")}
          className="min-h-14 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] px-5 text-lg font-bold text-[var(--accent-strong)]"
        >
          印刷する（枚数を少なく）
        </button>
        <button
          type="button"
          onClick={onBack}
          className="min-h-14 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-5 text-lg text-[var(--text)]"
        >
          解析に戻る
        </button>
      </div>
      <p className="no-print text-base leading-relaxed text-[var(--dim)]">
        試作のため、このレポートはまだ顧客の記録に保存されません（お名前も載りません）。
      </p>

      <div
        id="report-print"
        data-testid="site-report"
        className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)]"
      >
        <div className="bg-[var(--paper)] px-5 py-4 sm:px-7">
          <div className="r-head flex items-start gap-3">
            <LogoMark size={46} className="mt-1 shrink-0" />
            <div className="min-w-0 flex-1">
              <h1 className="r-title">{SITE_REPORT_TITLE[kind]}</h1>
              <p className="r-meta mt-1">観察日：{formatDateTime(observedAt)}</p>
            </div>
            <p className="r-src r-issuer shrink-0 pt-2 text-right">
              毛細血管 観察・記録システム
              <br />
              メディプロ医薬
            </p>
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
                <img
                  src={shots[site.id]!.previewUrl}
                  alt={`${site.name}の画像`}
                  className="w-full rounded"
                  style={{ aspectRatio: "4 / 3", objectFit: "cover" }}
                />
                <figcaption className="r-small mt-1" style={{ fontWeight: 700 }}>
                  {site.number}　{site.name}
                </figcaption>
              </figure>
            ))}
          </div>

          <h2 className="r-sec">場所ごとの結果</h2>
          <table data-testid="site-report-table" className="r-small r-nobreak w-full" style={{ borderCollapse: "collapse" }}>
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
                      {gradeLabel(item, grades[site.id]?.[item.id])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>

          {guide.hints.length > 0 && (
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
            <p className="r-body mt-1">{guide.text}</p>
            <p className="r-body">{guide.next}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
