// 方法を選んでお渡しし、完了を確認したスタッフがカルテに記録する。
import { ReportMail } from "./ReportMail";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { api, describeFirebaseError } from "./api";
import {
  DELIVERY_METHODS,
  REPORT_KIND_LABEL,
  type ReportDelivery,
  type ReportKind,
} from "./customer";
import { formatDate, formatDateTime, printReport, ReceiveQr, type useReportQr } from "./ReportView";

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
  issue: (channel?:"qr"|"email") => void;
  includesVideo?:boolean;
  videoControl?:ReactNode;
  resetVideo?:()=>void;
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
      <button type="button" className={primary} onClick={qr.failed ? qr.retry : ()=>qr.issue("qr")}>
        {qr.failed ? "表示を再試行する" : qr.draft ? "レポートを確定してQRを表示" : "QRコードを発行する"}
      </button>
      {!qr.failed && !qr.draft && <p className="text-base text-[var(--dim)]">新しく発行すると、以前の未使用のQRとメールのリンクは無効になります。</p>}
    </div>
  );
}

const options = [
  ["email","メールで送る"], ["qr","QRコードで渡す"], ["paper","印刷して渡す"],
  ["screen","画面で一緒に見る"], ["other","その他"],
] as const;
type Choice=typeof options[number][0];
const doneLabels:Record<Choice,string>={
  email:"送信済みとして記録する",qr:"QRでのお渡しを記録する",paper:"手渡し済みとして記録する",
  screen:"一緒に見たことを記録する",other:"この内容で記録する",
};

export function ReportDeliveryBox({
  customerId,reportKind,reportId,observedAt,qr,setPrintHost,
}: {
  qr: DeliveryQr;
  customerId:string; reportKind:ReportKind; reportId:string; observedAt:string;
  setPrintHost?:(node:HTMLSpanElement|null)=>void;
}) {
  const queryClient=useQueryClient();
  const customer=useDeliveries(customerId);
  const record=customer.data?.customer;
  const [open,setOpen]=useState(false);
  const [printed,setPrinted]=useState(false);
  const [method,setMethod]=useState<Choice|null>(null);
  const [note,setNote]=useState("");
  const remove=useRemoveDelivery(customerId);
  const close=()=>{
    setOpen(false); setPrinted(false); setMethod(null); setNote(""); qr.resetVideo?.();
  };
  const add=useMutation({
    mutationFn:(choice:Choice)=>api.addReportDelivery({customerId,reportKind,reportId,observedAt,method:choice,note}),
    onSuccess:()=>{
      close();
      void queryClient.invalidateQueries({queryKey:["customer",customerId]});
    },
  });
  const busy=add.isPending || qr.busy;
  // 印刷の終了はキャンセルでも届く。紙を渡した記録にはしない。
  useEffect(()=>{
    const after=()=>{
      if(busy || (open && method && method!=="paper") || document.querySelector("dialog.measure-dialog[open]"))return;
      setPrinted(true); setMethod("paper"); setOpen(true);
    };
    window.addEventListener("afterprint",after);
    return ()=>window.removeEventListener("afterprint",after);
  },[busy,open,method]);

  const canRecord=!busy && !!method && (method!=="qr" || !!qr.dataUrl);
  const mine=(record?.deliveries??[]).filter(d=>d.reportId===reportId && d.reportKind===reportKind);
  const finish=method && <form className="flex flex-wrap items-end gap-2" onSubmit={e=>{
    e.preventDefault();
    if(canRecord)add.mutate(method);
  }}>
    <label className="flex min-w-0 flex-1 basis-64 flex-col gap-1 text-base text-[var(--dim)]">
      メモ（任意・カルテ用）
      <input aria-label="お渡しのメモ" value={note} maxLength={500} disabled={busy}
        onChange={e=>setNote(e.target.value)}
        onKeyDown={e=>{if(e.key==="Enter")e.preventDefault();}}
        placeholder="例　次回の来店日をお伝えした"
        className="min-h-12 w-full rounded-[var(--radius)] border border-[var(--border-strong)] bg-white px-3 text-lg text-[var(--text)]"/>
    </label>
    <button type="submit" className={primary} disabled={!canRecord}>
      {add.isPending?"記録しています…":doneLabels[method]}
    </button>
  </form>;
  return (
    <section aria-label="レポートのお渡し" data-testid="delivery-box" className={`no-print ${card} flex min-w-0 flex-col gap-3 p-3`}>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={open?plain:primary} aria-expanded={open} disabled={busy}
          onClick={()=>{add.reset();if(open)close();else setOpen(true);}}>
          {open?"閉じる":"レポートのお渡し"}
        </button>
        {open && <h2 className="text-lg font-bold text-[var(--heading)]">レポートのお渡し</h2>}
        {!open && <span className="text-base text-[var(--dim)]">メール・QRコード・印刷など</span>}
        <span className="ml-auto text-base text-[var(--dim)]" data-testid="delivery-status">
          {mine.length===0?"未記録":mine.length+"回お渡し済み"}
        </span>
      </div>
      <div hidden={!open} className="rounded-[var(--radius)] bg-[var(--paper)] p-3">
        {open && <fieldset className="flex min-w-0 flex-wrap gap-2" disabled={busy}>
          <legend className="mb-2 text-lg font-bold">お渡しの方法を選んでください</legend>
          {options.map(([key,label])=><button key={key} type="button" aria-pressed={method===key}
            onClick={()=>{if(method!==key){qr.resetVideo?.();setMethod(key);setPrinted(false);setNote("");add.reset();}}}
            className={method===key?"min-h-12 rounded-[var(--radius)] bg-[var(--heading)] px-4 text-lg font-bold text-white":plain}>
            {label}
          </button>)}
        </fieldset>}
        <div hidden={!open || method!=="paper"} className="mt-3">
          {setPrintHost ? <span ref={setPrintHost}/> :
            <button type="button" className={primary} onClick={()=>printReport("large")}>印刷する</button>}
          <p className="mt-2">印刷したレポートをお渡ししたら、カルテに記録してください。</p>
          {printed && <button type="button" className={plain} disabled={busy} onClick={close}>まだ渡していない</button>}
        </div>
        {open && method && <div className="mt-3 flex min-w-0 flex-col gap-3">
          {method==="qr" && <>
            {qr.videoControl}
            <DeliveryQrPanel qr={qr}/>
            {qr.dataUrl && <p>お客様のスマートフォンで開いたら、カルテに記録してください。</p>}
          </>}
          {method==="email" ? (
            customer.isError ? <p>カルテを読み込めません。もう一度開いてください。</p> :
            !record || record.id!==customerId ? <p role="status">{customer.isPending?"カルテを確認しています…":"お客様のカルテを確認できません。"}</p> :
            <ReportMail name={record.displayName} email={record.email} link={qr.shareUrl} hasVideo={!!qr.includesVideo}
              busy={busy} issue={()=>qr.issue("email")} draft={qr.draft} error={qr.error}>{finish}</ReportMail>
          ) : finish}
        </div>}
      </div>
      {(add.error || remove.error || customer.error) && (
        <p role="alert" className="text-base font-bold text-[var(--alert)]">
          {describeFirebaseError(add.error ?? remove.error ?? customer.error)}
        </p>
      )}
      {mine.length>0 && <details>
        <summary className="cursor-pointer text-base font-bold">お渡し履歴（{mine.length}件）</summary>
        <ul className="mt-2 flex flex-col gap-2">
          {mine.map(d=><DeliveryLine key={d.id} d={d} busy={remove.isPending} onRemove={()=>remove.mutate(d.id)}/>)}
        </ul>
      </details>}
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
          まだ記録がありません。レポートの画面の「レポートのお渡し」から記録できます。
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
