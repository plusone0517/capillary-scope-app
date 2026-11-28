// 説明を画面に出して、お客様にその場で選んでもらう（同意の確認）。
// 文面は consentText.ts、判定は consent.ts。ここは表示と入力だけを受け持つ。
// 3つの項目すべてに答えがそろったときだけ、記録できる。
import { useEffect, useState } from "react";
import {
  CONSENT_FORM_VERSION,
  isConsentComplete,
  normalizeConsent,
  type ConsentAnswer,
  type ConsentState,
} from "./consent";
import { CONSENT_QUESTIONS, CONSENT_TEXT_IS_DRAFT, consentSections } from "./consentText";

// styles.css の `button { font: inherit; … }` はレイヤー外の指定で Tailwind のクラスより強い。
// ボタンの文字の大きさは、インラインスタイルで決める（お客様が読む文字なので大きくする）。
const bigText = { fontSize: "1.25rem", lineHeight: 1.6 } as const;

const choiceClass = (selected: boolean) =>
  `min-h-14 rounded-[var(--radius)] border-2 px-5 py-3 text-left text-xl leading-relaxed ${
    selected
      ? "border-[var(--accent)] bg-[var(--accent)] font-bold text-white"
      : "border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)]"
  }`;

function YesNo({
  label,
  value,
  onChange,
}: {
  label: string;
  value: ConsentAnswer;
  onChange: (next: ConsentAnswer) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-3">
      <button
        type="button"
        aria-pressed={value === "granted"}
        onClick={() => onChange("granted")}
        style={bigText}
        className={choiceClass(value === "granted")}
      >
        同意します
      </button>
      <button
        type="button"
        aria-pressed={value === "declined"}
        onClick={() => onChange("declined")}
        style={bigText}
        className={choiceClass(value === "declined")}
      >
        同意しません
      </button>
    </div>
  );
}

export function ConsentDialog({
  customerName,
  initial,
  onRecord,
  onClose,
}: {
  /** 画面の上に出すお名前（どなたの同意かを確かめるため）。 */
  customerName: string | null;
  initial: ConsentState;
  onRecord: (next: ConsentState) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<ConsentState>(initial);
  const set = (patch: Partial<ConsentState>) => setDraft(normalizeConsent({ ...draft, ...patch }));
  const complete = isConsentComplete(draft);

  // 開いているあいだは、後ろの画面が動かないようにする。
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const caseChoice =
    draft.caseUse === "granted" ? draft.caseScope : draft.caseUse === "declined" ? "declined" : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="説明と同意の確認"
      className="fixed inset-0 z-[70] flex flex-col bg-[var(--bg)]"
    >
      <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-3 sm:px-6">
        <div className="min-w-0">
          <h2 className="text-2xl font-bold text-[var(--heading)]">毛細血管の観察と記録についてのご説明</h2>
          {customerName && <p className="text-lg text-[var(--text)]">{customerName} 様</p>}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-h-12 shrink-0 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-4 text-lg text-[var(--text)]"
        >
          閉じる
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="mx-auto flex max-w-3xl flex-col gap-6">
          {CONSENT_TEXT_IS_DRAFT && (
            <p className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--paper)] px-4 py-3 text-base text-[var(--dim)]">
              スタッフの方へ：この文面は下書きです（事業者名・問い合わせ先・保管期間が未記入）。
            </p>
          )}
          {consentSections().map((section) => (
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

          <section className="flex flex-col gap-6 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] p-5">
            <h3 className="text-2xl font-bold text-[var(--heading)]">同意をお願いすること</h3>

            <div className="flex flex-col gap-3">
              <h4 className="text-xl font-bold text-[var(--text)]">{CONSENT_QUESTIONS.aiAnalysis.title}</h4>
              <YesNo
                label={CONSENT_QUESTIONS.aiAnalysis.title}
                value={draft.aiAnalysis}
                onChange={(aiAnalysis) => set({ aiAnalysis })}
              />
            </div>

            <div className="flex flex-col gap-3">
              <h4 className="text-xl font-bold text-[var(--text)]">{CONSENT_QUESTIONS.caseUse.title}</h4>
              {CONSENT_QUESTIONS.caseUse.notes.map((text) => (
                <p key={text} className="text-xl leading-loose text-[var(--text)]">
                  {text}
                </p>
              ))}
              <div role="group" aria-label={CONSENT_QUESTIONS.caseUse.title} className="flex flex-col gap-3">
                <button
                  type="button"
                  aria-pressed={caseChoice === "internal"}
                  onClick={() => set({ caseUse: "granted", caseScope: "internal" })}
                  style={bigText}
        className={choiceClass(caseChoice === "internal")}
                >
                  {CONSENT_QUESTIONS.caseUse.options.internal}
                </button>
                <button
                  type="button"
                  aria-pressed={caseChoice === "anonymous"}
                  onClick={() => set({ caseUse: "granted", caseScope: "anonymous" })}
                  style={bigText}
        className={choiceClass(caseChoice === "anonymous")}
                >
                  {CONSENT_QUESTIONS.caseUse.options.anonymous}
                </button>
                <button
                  type="button"
                  aria-pressed={caseChoice === "declined"}
                  onClick={() => set({ caseUse: "declined", caseScope: null })}
                  style={bigText}
        className={choiceClass(caseChoice === "declined")}
                >
                  {CONSENT_QUESTIONS.caseUse.options.declined}
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <h4 className="text-xl font-bold text-[var(--text)]">{CONSENT_QUESTIONS.futureResearch.title}</h4>
              {CONSENT_QUESTIONS.futureResearch.notes.map((text) => (
                <p key={text} className="text-xl leading-loose text-[var(--text)]">
                  {text}
                </p>
              ))}
              <YesNo
                label={CONSENT_QUESTIONS.futureResearch.title}
                value={draft.futureResearch}
                onChange={(futureResearch) => set({ futureResearch })}
              />
            </div>
          </section>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--surface)] px-4 py-3 sm:px-6">
        <p aria-live="polite" className="min-w-0 flex-1 text-lg text-[var(--text)]">
          {complete
            ? "3つの項目にお答えいただきました。"
            : "A・B・Cの3つの項目を、それぞれ選んでください。"}
          <span className="ml-2 text-base text-[var(--dim)]">文面の版：{CONSENT_FORM_VERSION}</span>
        </p>
        <button
          type="button"
          disabled={!complete}
          onClick={() => onRecord(normalizeConsent({ ...draft, method: "screen" }))}
          style={{ ...bigText, fontWeight: 700 }}
          className="min-h-14 shrink-0 rounded-[var(--radius)] bg-[var(--accent)] px-7 text-xl font-bold text-white disabled:opacity-40"
        >
          この内容で記録する
        </button>
      </div>
    </div>
  );
}
