// 顧客の画面に出す、肌・頭皮の記録（試作）。新しい順に並べ、押すとその回のレポートを開く。
// 1つ前の同じ対象の記録があれば、レポートに「前回との比較」が出る。

import { useMutation, useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useAccessLog } from "./useAccessLog";
import { ReportDeliveryBox } from "./ReportDelivery";
import { api, describeFirebaseError, type SiteExamRecord } from "./api";
import { scalpItems, skinItems } from "./examItems";
import { formatDateTime, useReportQr } from "./ReportView";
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
      {open && <OpenSiteExam customerId={customerId} key={open.id} exam={open} previous={previous} subjectName={subjectName} />}
    </section>
  );
}

/** お客様の画面で開いた回。QRコードを出すと、印刷にも載る。 */
function OpenSiteExam({ exam, previous, subjectName, customerId }: { customerId: string; exam: SiteExamRecord; previous: SiteExamRecord | null; subjectName: string }) {
  const [token, setToken] = useState<string | null>(() => api.cachedReportQr(exam.id));
  const issue = useMutation({
    mutationFn: () => api.issueReportQr({ reportId: exam.id }),
    onSuccess: (r) => setToken(r.token),
  });
  const qr = {
    ...useReportQr(exam.id, token),
    draft: false,
    busy: issue.isPending,
    issue: () => issue.mutate(),
    error: issue.error ? describeFirebaseError(issue.error) : null,
  };
  return (
    <>
      <ReportDeliveryBox customerId={customerId} reportKind={exam.target} reportId={exam.id} observedAt={exam.observedAt} qr={qr} />
      <SiteExamReport exam={exam} previous={previous} subjectName={subjectName} qrDataUrl={qr.dataUrl} printInDelivery />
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
  printInDelivery,
}: {
  printInDelivery?: boolean;
  exam: SiteExamRecord;
  previous: SiteExamRecord | null;
  subjectName: string;
  actions?: ReactNode;
  qrDataUrl?: string | null;
}) {
  return (
    <ReportStep issuer={exam.issuer}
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
      printInDelivery={printInDelivery}
    />
  );
}
