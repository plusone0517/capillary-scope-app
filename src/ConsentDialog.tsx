// 説明を画面に出して、お客様にその場で同意してもらう（同意の確認）。
// 2026-12-01、ユーザーの指示「同意は一括で、同意ボタン1つ。詳細に分けなくていい」：
// 3つの項目（AIによる解析・事例の紹介・将来の研究）は説明として並べ、ボタン1つですべてに同意してもらう。
// 文面は consentText.ts、判定は consent.ts。
import { useEffect, useRef, type ReactNode } from "react";
import { isConsentComplete, ALL_GRANTED_CONSENT, CONSENT_FORM_VERSION, type ConsentState } from "./consent";
import { CONSENT_QUESTIONS, type ConsentOffice, consentSections } from "./consentText";

// styles.css の `button { font: inherit; … }` はレイヤー外の指定で Tailwind のクラスより強い。
// ボタンの文字の大きさは、インラインスタイルで決める（お客様が読む文字なので大きくする）。
const bigText = { fontSize: "1.25rem", lineHeight: 1.6 } as const;

export function ConsentDialog({
  customerName,
  onRecord,
  onClose,
  busy, error, options, individual, office, retry,
}: {
  /** 画面の上に出すお名前（どなたの同意かを確かめるため）。 */
  customerName: string | null;
  onRecord: (next: ConsentState) => void;
  onClose: () => void;
  office:ConsentOffice|null;
  retry:()=>void;
  busy:boolean;
  error:string;
  options:ReactNode;
  individual:ConsentState|null;
}) {
  // 開いているあいだは、後ろの画面が動かないようにする。
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node=dialog.current!;
    node.showModal();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      node.close();
      document.body.style.overflow = prev;
    };
  }, []);

  return (
    <dialog ref={dialog} onCancel={e=>{e.preventDefault();if(!busy)onClose()}}
      role="dialog"
      aria-modal="true"
      aria-label="説明と同意の確認"
      className="fixed inset-0 m-auto flex flex-col overflow-hidden rounded-xl border-0 bg-[var(--bg)] p-0 backdrop:bg-black/60"
      style={{width:"min(900px,96vw)",maxWidth:"96vw",height:"94dvh",maxHeight:"94dvh",color:"var(--text)"}}
    >
      <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-3 sm:px-6">
        <div className="min-w-0">
          <h2 className="text-2xl font-bold text-[var(--heading)]">毛細血管の観察と記録についてのご説明</h2>
          {customerName && <p className="text-lg text-[var(--text)]">{customerName} 様</p>}
        </div>
        <button
          type="button"
          disabled={busy} onClick={onClose}
          className="min-h-12 shrink-0 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-4 text-lg text-[var(--text)]"
        >
          閉じる
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="mx-auto flex max-w-3xl flex-col gap-6">
          {office?<section className="rounded-lg border border-[var(--accent)] bg-[var(--surface)] p-4 text-xl">
            <h3 className="text-2xl font-bold break-words">{office.name}</h3>
            <p>お問い合わせ先　{office.contact}</p>
            <p className="font-bold">保管期間　{office.retention}</p>
          </section>:error?<button type="button" className="min-h-12 underline" onClick={retry}>登録情報を再読み込み</button>:<p role="status">登録情報を確認しています…</p>}
          {office&&consentSections(office).map((section) => (
            <section key={section.title} className="flex flex-col gap-2">
              <h3 className="border-b-2 border-[var(--accent)] pb-1 text-2xl font-bold text-[var(--heading)]">
                {section.title}
              </h3>
              {section.paragraphs?.map((text) => (
                <p key={text} className="text-xl leading-loose text-[var(--text)]">
                  {text}
                </p>
              ))}
              {section.bullets && (
                <ul className="flex list-disc flex-col gap-1 pl-7">
                  {section.bullets.map((text) => (
                    <li key={text} className="text-xl leading-loose text-[var(--text)]">
                      {text}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}

          <section className="flex flex-col gap-5 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] p-5">
            <h3 className="text-2xl font-bold text-[var(--heading)]">同意をお願いすること</h3>
            {[CONSENT_QUESTIONS.aiAnalysis, CONSENT_QUESTIONS.caseUse, CONSENT_QUESTIONS.futureResearch].map((q) => (
              <div key={q.title} className="flex flex-col gap-2">
                <h4 className="text-xl font-bold text-[var(--text)]">{q.title}</h4>
                {q.notes.map((text) => (
                  <p key={text} className="text-xl leading-loose text-[var(--text)]">
                    {text}
                  </p>
                ))}
              </div>
            ))}
            <p className="text-xl leading-loose text-[var(--text)]">
              上の3つに同意いただける場合は、下の「同意する」を押してください。同意いただけない場合は、スタッフにお伝えください。AIを使わずに観察を行います。
            </p>
            {options}
          </section>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--surface)] px-4 py-3 sm:px-6">
        {error?<p role="alert" className="min-w-0 flex-1 text-base text-red-800">{error}</p>:
          <p className="min-w-0 flex-1 text-base text-[var(--dim)]">文面の版：{CONSENT_FORM_VERSION}</p>}
        <button
          type="button"
          disabled={!office || busy || !!individual && !isConsentComplete(individual)}
          onClick={() => onRecord(individual ?? { ...ALL_GRANTED_CONSENT })}
          style={{ ...bigText, fontWeight: 700 }}
          className="min-h-14 shrink-0 rounded-[var(--radius)] bg-[var(--accent)] px-8 text-xl font-bold text-white"
        >
          {busy?"保存中…":individual?"選択内容を保存":"同意する"}
        </button>
      </div>
    </dialog>
  );
}
