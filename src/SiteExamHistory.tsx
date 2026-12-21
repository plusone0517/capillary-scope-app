// 顧客の画面に出す、肌・頭皮の記録（試作）。新しい順に並べ、押すとその回のレポートを開く。
// 1つ前の同じ対象の記録があれば、レポートに「前回との比較」が出る。

import { useMutation, useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useAccessLog } from "./useAccessLog";
import { ReportDeliveryBox } from "./ReportDelivery";
import { api, describeFirebaseError, type SiteExamRecord } from "./api";
import { scalpItems, skinItems } from "./examItems";
import { formatDateTime, useQrDataUrl } from "./ReportView";
import { scalpSites } from "./scalpSites";
import { ReportStep } from "./SiteReport";
import { skinSites } from "./skinSites";

const TARGET_LABEL = { skin: "肌", scalp: "頭皮" } as const;

const toMaps = (exam: SiteExamRecord) => ({
  observedAt: exam.observedAt,
  images: Object.fromEntries(exam.sites.map((s) => [s.siteId, s.imageUrl])),
  grades: Object.fromEntries(exam.sites.map((s) => [s.siteId, s.grades])),
});

export function SiteExamHistory({ customerId, subjectName }: { customerId: string; subjectName: string }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ["siteExams", customerId],
    queryFn: () => api.listSiteExams({ customerId }),
  });
  const exams = list.data?.exams ?? [];
  const open = exams.find((e) => e.id === openId) ?? null;
  useAccessLog(open ? { action: "siteExam.view", targetType: "report", targetId: open.id, patientId: customerId } : null);
  // 前回＝同じ対象で、この回より前の、いちばん新しい記録。
  const previous = open
    ? exams.find((e) => e.target === open.target && e.observedAt < open.observedAt) ?? null
    : null;

  return (
    <section aria-label="肌・頭皮の記録" className="flex flex-col gap-3">
      <h2 className="text-xl font-bold text-[var(--heading)]">肌・頭皮の記録（{exams.length}件）</h2>
      {list.isLoading && <p className="text-base text-[var(--dim)]">読み込み中…</p>}
      {list.error && (
        <p role="alert" className="text-lg font-medium text-[var(--alert)]">
          {describeFirebaseError(list.error)}
        </p>
      )}
      {!list.isLoading && !list.error && exams.length === 0 && (
        <p className="text-base text-[var(--dim)]">まだ記録がありません。</p>
      )}
      <ul className="flex flex-col gap-2">
        {exams.map((exam) => (
          <li key={exam.id}>
            <button
              type="button"
              data-testid="site-exam-row"
              aria-expanded={openId === exam.id}
              onClick={() => setOpenId(openId === exam.id ? null : exam.id)}
              className="flex min-h-12 w-full items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 text-left text-lg text-[var(--text)]"
            >
              <span className="font-bold text-[var(--heading)]">{TARGET_LABEL[exam.target]}</span>
              <span>{formatDateTime(exam.observedAt)}</span>
              <span className="ml-auto text-base text-[var(--accent-strong)]">
                {openId === exam.id ? "閉じる" : "レポートを開く"}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {open && (
        <ReportDeliveryBox customerId={customerId} reportKind={open.target} reportId={open.id} observedAt={open.observedAt} />
      )}
      {open && <OpenSiteExam key={open.id} exam={open} previous={previous} subjectName={subjectName} />}
    </section>
  );
}

/** 開いた回（お客様の画面と、肌・頭皮の一覧から開いたとき）。QRコードを出すと、印刷にも載る。 */
export function OpenSiteExam({ exam, previous, subjectName }: { exam: SiteExamRecord; previous: SiteExamRecord | null; subjectName: string }) {
  const [token, setToken] = useState<string | null>(() => api.cachedReportQr(exam.id));
  const issue = useMutation({
    mutationFn: () => api.issueReportQr({ reportId: exam.id }),
    onSuccess: (r) => setToken(r.token),
  });
  const qrDataUrl = useQrDataUrl(exam.id, token);
  return (
    <>
      <SiteExamReport
        exam={exam}
        previous={previous}
        subjectName={subjectName}
        qrDataUrl={qrDataUrl}
        actions={
          !token && (
            <button
              type="button"
              disabled={issue.isPending}
              onClick={() => issue.mutate()}
              className="min-h-12 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 text-base font-medium text-[var(--text)] disabled:opacity-40"
            >
              {issue.isPending ? "作成しています…" : "QRコードを付ける"}
            </button>
          )
        }
      />
      {issue.error && (
        <p role="alert" className="no-print text-lg font-medium text-[var(--alert)]">
          {describeFirebaseError(issue.error)}
        </p>
      )}
    </>
  );
}

/** 保存した肌・頭皮の記録のレポート（お客様の画面と、QRで開くレポートで使う）。 */
export function SiteExamReport({
  exam,
  previous,
  subjectName,
  actions,
  qrDataUrl,
}: {
  exam: SiteExamRecord;
  previous: SiteExamRecord | null;
  subjectName: string;
  actions?: ReactNode;
  qrDataUrl?: string | null;
}) {
  return (
    <ReportStep
      kind={exam.target}
      sites={exam.target === "skin" ? skinSites : scalpSites}
      items={exam.target === "skin" ? skinItems : scalpItems}
      observedAt={exam.observedAt}
      subjectName={subjectName}
      previous={previous ? toMaps(previous) : null}
      {...{ images: toMaps(exam).images, grades: toMaps(exam).grades }}
      ai={Object.fromEntries(exam.sites.map((x) => [x.siteId, x.ai]))}
      compares={Object.fromEntries(exam.sites.map((x) => [x.siteId, x.compare && previous && x.compare.previousId === previous.id ? x.compare : null]))}
      comment={exam.comment}
      actions={actions}
      qrDataUrl={qrDataUrl}
    />
  );
}
