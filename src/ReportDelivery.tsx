// レポートをお客様にお渡ししたことの記録（2026-11-30、ユーザーの指示「顧客へのレポート記録も顧客管理に残したい」）。
// ・ReportDeliveryBox：レポートの画面に置く。「お渡しを記録する」で方法を選んで残す。印刷のあとは記録をすすめる。
// ・DeliveryHistory：顧客の画面に置く。その方へのお渡しの一覧。
// 記録は顧客の文書（patients.deliveries）に入る。消せるのは記録した本人と管理者。

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, describeFirebaseError } from "./api";
import {
  DELIVERY_METHODS,
  REPORT_KIND_LABEL,
  type DeliveryMethod,
  type ReportDelivery,
  type ReportKind,
} from "./customer";
import { formatDate, formatDateTime, ReceiveQr, type useReportQr } from "./ReportView";

const card =
  "rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)]";
const primary =
  "min-h-12 rounded-[var(--radius)] bg-[var(--accent)] px-5 text-lg font-bold text-white disabled:opacity-40";
const plain =
  "min-h-12 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-4 text-lg text-[var(--text)]";

function useDeliveries(customerId: string) {
  return useQuery({
    queryKey: ["customer", customerId],
    queryFn: () => api.getCustomer({ id: customerId }),
  });
}

function useRemoveDelivery(customerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (deliveryId: string) => api.deleteReportDelivery({ customerId, deliveryId }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["customer", customerId] }),
  });
}

function DeliveryLine({ d, onRemove, busy }: { d: ReportDelivery; onRemove: () => void; busy: boolean }) {
  return (
    <li data-testid="delivery-row" className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-[var(--radius)] border border-[var(--border)] px-3 py-2">
      <span className="text-lg font-bold text-[var(--heading)]">{formatDateTime(d.at)}</span>
      <span className="text-lg text-[var(--text)]">{DELIVERY_METHODS[d.method] ?? d.method}</span>
      <span className="text-base text-[var(--dim)]">{d.byName || "スタッフ"}</span>
      {d.note && <span className="w-full text-base text-[var(--text)]">{d.note}</span>}
      <button
        type="button"
        className="ml-auto min-h-9 rounded-[var(--radius)] px-2 text-sm text-[var(--dim)] underline"
        style={{ minHeight: 36 }}
        disabled={busy}
        onClick={() => {
          if (window.confirm("このお渡しの記録を消します。よろしいですか？")) onRemove();
        }}
      >
        消す
      </button>
    </li>
  );
}

/** レポートの画面に置く「お渡しの記録」。保存済みのレポートで、お客様が分かっているときだけ出す。 */
type DeliveryQr = ReturnType<typeof useReportQr> & {
  draft: boolean;
  busy: boolean;
  issue: () => void;
  error?: string | null;
};

export function DeliveryQrPanel({ qr }: { qr: DeliveryQr }) {
  if (qr.dataUrl) return <ReceiveQr qrDataUrl={qr.dataUrl} />;
  if (qr.busy || qr.rendering) return <p role="status">QRコードを作成しています…</p>;
  return (
    <div className="no-print flex flex-wrap items-center gap-2">
      {(qr.error || qr.failed) && <p role="alert" className="text-[var(--alert)]">
        {qr.failed ? "QRコードを表示できませんでした。" : qr.error}
      </p>}
      <button type="button" className={primary} onClick={qr.failed ? qr.retry : qr.issue}>
        {qr.failed ? "表示を再試行する" : qr.draft ? "レポートを確定してQRを表示" : "QRコードを発行する"}
      </button>
      {!qr.failed && !qr.draft && <p className="text-base text-[var(--dim)]">発行すると以前の未使用のQRは無効になります。</p>}
    </div>
  );
}

export function ReportDeliveryBox({
  customerId,
  reportKind,
  reportId,
  observedAt,
  qr,
}: {
  qr: DeliveryQr;
  customerId: string;
  reportKind: ReportKind;
  reportId: string;
  observedAt: string;
}) {
  const queryClient = useQueryClient();
  const customer = useDeliveries(customerId);
  const [open, setOpen] = useState(false);
  const [printed, setPrinted] = useState(false);
  const [method, setMethod] = useState<DeliveryMethod>("paper");
  const [note, setNote] = useState("");
  const remove = useRemoveDelivery(customerId);
  const add = useMutation({
    mutationFn: () => api.addReportDelivery({ customerId, reportKind, reportId, observedAt, method, note }),
    onSuccess: () => {
      setOpen(false);
      setPrinted(false);
      setNote("");
      void queryClient.invalidateQueries({ queryKey: ["customer", customerId] });
    },
  });

  // 印刷したあとは、お渡しの記録をすすめる（紙で手渡しを選んだ状態で開く）。
  useEffect(() => {
    const after = () => {
      setPrinted(true);
      setMethod("paper");
      setOpen(true);
    };
    window.addEventListener("afterprint", after);
    return () => window.removeEventListener("afterprint", after);
  }, []);

  const canRecord = !add.isPending && (method !== "qr" || !!qr.dataUrl);
  const mine = (customer.data?.customer?.deliveries ?? []).filter((d) => d.reportId === reportId);

  return (
    <section aria-label="お渡しの記録" data-testid="delivery-box" className={`no-print ${card} flex flex-col gap-2 p-3`}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-bold text-[var(--heading)]">お渡しの記録</h2>
        <span className="text-base text-[var(--dim)]" data-testid="delivery-status">
          {mine.length === 0 ? "未記録" : `${mine.length}回お渡し済み`}
        </span>
        {!open && (
          <button type="button" className={`${primary} ml-auto`} onClick={() => setOpen(true)}>
            お渡しを記録する
          </button>
        )}
      </div>

      {!open && !qr.draft && <DeliveryQrPanel qr={qr} />}
      {open && (
        <form
          className="flex flex-col gap-3 rounded-[var(--radius)] bg-[var(--paper)] p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (canRecord) add.mutate();
          }}
        >
          {printed && (
            <p className="text-base font-bold text-[var(--heading)]">印刷しました</p>
          )}
          <fieldset className="flex flex-wrap gap-2">
            <legend className="mb-1 text-base text-[var(--dim)]">お渡しの方法</legend>
            {(Object.keys(DELIVERY_METHODS) as DeliveryMethod[]).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={method === m}
                onClick={() => setMethod(m)}
                className={
                  method === m
                    ? "min-h-12 rounded-[var(--radius)] bg-[var(--heading)] px-4 text-lg font-bold text-white"
                    : plain
                }
              >
                {DELIVERY_METHODS[m]}
              </button>
            ))}
          </fieldset>
          {method === "qr" && (
            <div className="flex flex-col gap-2">
              <DeliveryQrPanel qr={qr} />
              {qr.dataUrl && <p>お客様のスマートフォンでレポートが開いたら、下のボタンで記録してください。</p>}
            </div>
          )}
          <label className="flex flex-col gap-1 text-base text-[var(--dim)]">
            メモ（任意）
            <input
              aria-label="お渡しのメモ"
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
              placeholder="ご家族に渡した、次回の来店日をお伝えした、など"
              className="w-full rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-lg text-[var(--text)]"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={primary} disabled={!canRecord}>
              {add.isPending ? "記録しています…" : method === "qr" ? "QRでのお渡しを記録する" : "この内容で記録する"}
            </button>
            <button
              type="button"
              className={plain}
              onClick={() => {
                setOpen(false);
                setPrinted(false);
              }}
            >
              {printed ? "まだ渡していない" : "やめる"}
            </button>
          </div>
        </form>
      )}

      {(add.error || remove.error || customer.error) && (
        <p role="alert" className="text-base font-bold" style={{ color: "#C1272D" }}>
          {describeFirebaseError(add.error ?? remove.error ?? customer.error)}
        </p>
      )}

      {mine.length > 0 && (
        <ul className="flex flex-col gap-2">
          {mine.map((d) => (
            <DeliveryLine key={d.id} d={d} busy={remove.isPending} onRemove={() => remove.mutate(d.id)} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** 顧客の画面に置く「レポートのお渡し」の一覧。 */
export function DeliveryHistory({
  customerId,
  deliveries,
  onOpenCapillary,
}: {
  customerId: string;
  deliveries: ReportDelivery[];
  /** 血管のレポートを開く（肌・頭皮は、下の「肌・頭皮の記録」から開く）。 */
  onOpenCapillary: (observationId: string) => void;
}) {
  const remove = useRemoveDelivery(customerId);
  const last = deliveries[0];
  return (
    <section aria-label="レポートのお渡し" data-testid="delivery-history" className={`${card} flex flex-col gap-2 p-3`}>
      <h2 className="text-xl font-bold text-[var(--heading)]">レポートのお渡し（{deliveries.length}件）</h2>
      {deliveries.length === 0 ? (
        <p className="text-base text-[var(--dim)]">
          まだ記録がありません。レポートの画面の「お渡しを記録する」で残せます。
        </p>
      ) : (
        <>
          <p className="text-base text-[var(--dim)]">
            最後のお渡し：{formatDate(last.at)}（{REPORT_KIND_LABEL[last.reportKind]}のレポート・{DELIVERY_METHODS[last.method] ?? last.method}）
          </p>
          <ul className="flex flex-col gap-2">
            {deliveries.map((d) => (
              <li
                key={d.id}
                data-testid="delivery-history-row"
                className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-[var(--radius)] border border-[var(--border)] px-3 py-2"
              >
                <span className="text-lg font-bold text-[var(--heading)]">{formatDateTime(d.at)}</span>
                <span className="rounded-full bg-[var(--accent-bg)] px-2 py-0.5 text-sm font-bold text-[var(--accent-strong)]">
                  {REPORT_KIND_LABEL[d.reportKind]}
                </span>
                {d.reportKind === "capillary" ? (
                  <button
                    type="button"
                    className="text-lg font-bold text-[var(--accent-strong)] underline-offset-2 hover:underline"
                    style={{ padding: 0, minHeight: 0, background: "none", border: 0, fontSize: "1.125rem" }}
                    onClick={() => onOpenCapillary(d.reportId)}
                  >
                    {formatDate(d.observedAt)}の観察レポート
                  </button>
                ) : (
                  <span className="text-lg text-[var(--text)]">{formatDate(d.observedAt)}の観察レポート</span>
                )}
                <span className="text-lg text-[var(--text)]">{DELIVERY_METHODS[d.method] ?? d.method}</span>
                <span className="text-base text-[var(--dim)]">{d.byName || "スタッフ"}</span>
                {d.note && <span className="w-full text-base text-[var(--text)]">{d.note}</span>}
                <button
                  type="button"
                  className="ml-auto rounded-[var(--radius)] px-2 text-sm text-[var(--dim)] underline"
                  style={{ minHeight: 36 }}
                  disabled={remove.isPending}
                  onClick={() => {
                    if (window.confirm("このお渡しの記録を消します。よろしいですか？")) remove.mutate(d.id);
                  }}
                >
                  消す
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {remove.error && (
        <p role="alert" className="text-base font-bold" style={{ color: "#C1272D" }}>
          {describeFirebaseError(remove.error)}
        </p>
      )}
    </section>
  );
}
