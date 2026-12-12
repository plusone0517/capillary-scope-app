// QRコードで開くレポート（お客様のスマホ。ログインなし）。2026-12-12。
// アドレスは /r/{レポートのID}#t={受け取りトークン}。トークンはアドレスの # の後ろに置き、サーバーの記録に残らないようにする。
// 見せるのは、スタッフの画面と同じレポートの本文だけ（編集・お渡しの記録・ほかのお客様の情報は出さない）。

import { useEffect, useState } from "react";
import { api, describeFirebaseError, type SharedReportView } from "./api";
import { LogoMark } from "./Logo";
import { ReportBody, formatDateTime } from "./ReportView";
import { SiteExamReport } from "./SiteExamHistory";
import { parseSharedReportLocation, rootsImportUrl } from "./sharedReportUrl";

export { parseSharedReportLocation, rootsImportUrl, sharedReportUrl, ROOTS_IMPORT_URL } from "./sharedReportUrl";

function formatDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

export function SharedReportPage({ pathname, hash }: { pathname: string; hash: string }) {
  const where = parseSharedReportLocation(pathname, hash);
  const [state, setState] = useState<
    { status: "loading" } | { status: "error"; message: string } | { status: "ready"; report: SharedReportView }
  >(where ? { status: "loading" } : { status: "error", message: "このQRコードではレポートを開けません。" });

  useEffect(() => {
    if (!where) return;
    let cancelled = false;
    api
      .openSharedReport(where)
      .then((report) => !cancelled && setState({ status: "ready", report }))
      .catch((e) => !cancelled && setState({ status: "error", message: describeFirebaseError(e) }));
    return () => {
      cancelled = true;
    };
    // where は pathname と hash から決まる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, hash]);

  const importUrl = where ? rootsImportUrl(where.reportId, where.token) : null;

  return (
    <div className="shared-report mx-auto flex min-h-dvh max-w-[900px] flex-col gap-3 px-3 py-3">
      <header className="no-print flex items-center gap-2 border-b border-[var(--border)] pb-2">
        <LogoMark size={32} />
        <span className="text-lg font-bold text-[var(--heading)]">観察レポート</span>
      </header>

      {state.status === "loading" && <p className="text-lg text-[var(--dim)]">レポートを読み込んでいます…</p>}

      {state.status === "error" && (
        <p role="alert" className="text-lg font-medium text-[var(--alert)]">
          {state.message}
        </p>
      )}

      {state.status === "ready" && (
        <>
          {importUrl && !state.report.importedAt && (
            <a
              href={importUrl}
              className="no-print flex min-h-14 items-center justify-center rounded-[var(--radius)] bg-[var(--accent)] px-5 text-lg font-bold text-white"
            >
              ROOTS MILE に記録を残す
            </a>
          )}
          {state.report.importedAt && (
            <p className="no-print text-base text-[var(--dim)]">ROOTS MILE に記録済みです（{formatDateTime(state.report.importedAt)}）</p>
          )}

          <div className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)]">
            {state.report.kind === "capillary" ? (
              <ReportBody
                obs={state.report.observation}
                prev={state.report.previous}
                history={state.report.history}
                qrDataUrl={null}
              />
            ) : (
              <div className="p-3">
                <SiteExamReport
                  exam={state.report.exam}
                  previous={state.report.previous}
                  subjectName={state.report.subjectName}
                />
              </div>
            )}
          </div>

          <p className="no-print text-sm text-[var(--dim)]">このページは {formatDate(state.report.expiresAt)} まで開けます。</p>
        </>
      )}
    </div>
  );
}
