import { useState, type ReactNode } from "react";

const action="inline-flex min-h-12 items-center justify-center rounded-[var(--radius)] bg-[var(--accent)] px-5 py-2 text-lg font-bold text-white disabled:opacity-40";
const secondary="min-h-12 rounded-[var(--radius)] border border-[var(--border-strong)] bg-white px-4 text-lg text-[var(--text)]";

// 宛先は1件だけ。メールのヘッダー、複数宛先、エンコードされた区切りを受け付けない。
export function reportAddress(input:string):string {
  if (/[\r\n]/.test(input)) return "";
  const value=input.normalize("NFKC").trim();
  const [user,host,...rest]=value.split("@");
  if (!user || !host || rest.length || value.length>254 || user.length>64 ||
      !/^[a-z0-9_'+-]+(?:\.[a-z0-9_'+-]+)*$/i.test(user) ||
      !host.includes(".") || !host.split(".").every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))) return "";
  return value;
}

type Props={
  name:string; email:string|null; link:string; draft:boolean; hasVideo:boolean;
  busy:boolean; issue:()=>void; error?:string|null; children:ReactNode;
};

export function ReportMail({name,email,link,draft,hasVideo,busy,issue,error,children}:Props) {
  const saved=reportAddress(email??"");
  const [manual,setManual]=useState(false);
  const [input,setInput]=useState("");
  const direct=manual || !saved;
  const address=direct ? reportAddress(input) : saved;
  const ready=!!address && !!link && !hasVideo && !draft;
  const [handoff,setHandoff]=useState<{address:string;link:string;copied:boolean}|null>(null);
  const [copyFailed,setCopyFailed]=useState(false);
  const prepared=ready && handoff?.address===address && handoff.link===link;
  const reset=()=>{ setHandoff(null); setCopyFailed(false); };
  // 個人名・検査結果・スタッフ用メモは件名や本文に入れない。
  const body=ready ? [
    "お客様のレポートをお届けします。",
    "次のリンクからご覧ください。","",link,"",
    "ご本人専用のリンクです。転送はお控えください。",
    "お心当たりがない場合は、リンクを開かずにこのメールを削除してください。",
  ].join("\r\n") : "";
  const mailto=ready ? "mailto:"+encodeURIComponent(address).replace("%40","@")+
    "?subject="+encodeURIComponent("レポートのお届け")+"&body="+encodeURIComponent(body) : "";
  const copy=async()=>{
    if(!ready || busy)return;
    try {
      await navigator.clipboard.writeText(body);
      setCopyFailed(false); setHandoff({address,link,copied:true});
    } catch { setCopyFailed(true); }
  };
  return <div className="grid min-w-0 gap-3">
    <fieldset className="grid min-w-0 gap-2" disabled={busy}>
      <legend className="mb-2 text-lg font-bold">送信先　{name} 様</legend>
      {saved ? <div className="flex flex-wrap gap-2">
        {["顧客カルテのアドレス","直接入力"].map((title,i)=>
          <button type="button" className={direct===(i===1)?action:secondary}
            aria-pressed={direct===(i===1)} key={title} onClick={()=>{setManual(i===1);reset();}}>{title}</button>)}
      </div> : <p>{email ? "登録アドレスの形式を確認できません。" : "カルテにメールアドレスがありません。"}今回の送信先を入力してください。</p>}
      {direct ? <label className="grid min-w-0 gap-1">
        <span>メールアドレス（今回のみ）</span>
        <input type="email" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false}
          aria-label="送信先メールアドレス" placeholder="例　name@example.jp" maxLength={254}
          value={input} onChange={e=>{setInput(e.target.value);reset();}}
          className="min-h-12 w-full min-w-0 rounded-[var(--radius)] border border-[var(--border-strong)] bg-white px-3 text-lg"/>
        {input && !address && <span role="alert" className="text-[var(--alert)]">正しいメールアドレスを1件入力してください。</span>}
      </label> : <b className="text-xl [overflow-wrap:anywhere]">{saved}</b>}
    </fieldset>
    <p className="text-base">写真を含むレポートの閲覧リンクを送ります。リンクを知っている方はログインせずに開けます。宛先をご本人とご確認ください。</p>
    {error && <p role="alert" className="text-[var(--alert)]">{error}</p>}
    {busy ? <p role="status">準備しています…</p> : !link || hasVideo || draft ? <>
      {hasVideo && <p className="font-bold">発行済みのQRには動画が含まれています。メールには動画を含めません。</p>}
      {!draft && <p>新しく発行すると、以前の未使用のQRとメールのリンクは無効になります。</p>}
      <div><button className={action} type="button" disabled={!address} onClick={issue}>
        {draft?"確定して閲覧リンクを発行":hasVideo?"動画なしのリンクを再発行":"閲覧リンクを発行"}
      </button></div>
    </> : ready && <>
      <div className="flex flex-wrap gap-2">
        <a className={action} href={mailto} onClick={()=>setHandoff({address,link,copied:false})}>メールアプリを開く</a>
        <button type="button" className={secondary} onClick={()=>void copy()}>リンク付き本文をコピー</button>
      </div>
      {copyFailed && <div>
        <p>コピーできませんでした。本文を選択してコピーしてください。</p>
        <textarea aria-label="メール本文" className="w-full bg-white p-2" readOnly rows={6} value={body} onFocus={e=>e.target.select()}/>
        <button type="button" className={secondary} onClick={()=>setHandoff({address,link,copied:true})}>本文をコピーしました</button>
      </div>}
      <p role="status">{prepared && handoff?.copied ? "本文をメールに貼り付け、宛先を確認してください。" : "宛先と本文が入ります。アプリが開かない場合は本文をコピーしてください。"}
        <b> メールアプリで「送信」を押してください。</b>
      </p>
      {prepared && <div className="grid gap-2 border-t border-[var(--border)] pt-3">
        <p>送信が完了したら、下のボタンでカルテに記録してください。</p>
        {children}
      </div>}
    </>}
  </div>;
}
