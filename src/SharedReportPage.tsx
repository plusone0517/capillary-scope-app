// QRコードで開くレポート（お客様のスマホ。ログインなし）。2026-12-12。
// アドレスは /r/{レポートのID}#t={受け取りトークン}。トークンはアドレスの # の後ろに置き、サーバーの記録に残らないようにする。
// 見せるのは、スタッフの画面と同じレポートの本文だけ（編集・お渡しの記録・ほかのお客様の情報は出さない）。

import { useEffect, useRef, useState } from "react";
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
  return <ReportSession key={pathname+hash} pathname={pathname} hash={hash}/>;
}

function ReportSession({ pathname, hash }: { pathname:string; hash:string }) {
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
              <>
              {state.report.videoAvailable && where && <SharedClip where={where} expires={state.report.expiresAt}/>}
              <ReportBody
                obs={state.report.observation}
                prev={state.report.previous}
                history={state.report.history}
                qrDataUrl={null}
              />
              </>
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

function SharedClip({where,expires}:{where:{reportId:string;token:string};expires:string}) {
  const request=useRef<AbortController|null>(null);
  const [url,setUrl]=useState("");
  const [error,setError]=useState("");
  const [progress,setProgress]=useState<number|null>(null);
  const [expired,setExpired]=useState(false);
  useEffect(()=>{
    let timer:number;
    const check=()=>{
      const left=Date.parse(expires)-Date.now();
      if (!(left>0)) {
        request.current?.abort();
        setUrl("");
        setExpired(true);
      } else timer=window.setTimeout(check,Math.min(left,3600000));
    };
    check();
    return ()=>{clearTimeout(timer);request.current?.abort();};
  },[expires]);
  useEffect(()=>()=>{if(url) URL.revokeObjectURL(url);},[url]);
  const load=async()=>{
    if (request.current || expired) return;
    const controller=new AbortController();
    request.current=controller;
    setError("");setProgress(0);
    try {
      const blob=await api.loadReportVideo(where,controller.signal,setProgress);
      if(!controller.signal.aborted) setUrl(URL.createObjectURL(blob));
    } catch {
      if(!controller.signal.aborted) setError("動画を読み込めませんでした。QRの有効期限と通信状況をご確認ください。");
    } finally {
      if (!controller.signal.aborted) setProgress(null);
      request.current=null;
    }
  };
  if (expired) return <p>動画の再生期限を過ぎています。</p>;
  return <div className="no-print grid gap-2 bg-white p-3">
    {url ? <>
      <video controls playsInline src={url} aria-label="今回の観察動画" className="max-h-[60dvh] w-full bg-[var(--video-bg)]"
        onError={()=>setError("この端末では動画を再生できません。")}/>
      <button type="button" onClick={()=>{setUrl("");setError("");}}>動画を閉じる</button>
    </> : <button type="button" disabled={progress!=null} onClick={()=>void load()}
      className="min-h-14 rounded bg-[var(--accent)] px-4 text-lg font-bold text-white">
      {progress==null?"今回の動画を見る":"動画を読み込んでいます　"+progress+"％"}
    </button>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
