// 登録しようとした会員番号のお客様が、ほかの店舗に登録されていたときの確認。
// お客様の同意を得たうえで、会員番号と生年月日の両方が合うときだけ、この店舗でも記録を見られるようにする
// （2026-11-29、ユーザー決定「サロン間で共有する」。会員番号だけを鍵にしない）。

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { api, describeFirebaseError, SharedElsewhereError } from "./api";

export function isSharedElsewhere(e: unknown): e is SharedElsewhereError {
  return e instanceof SharedElsewhereError || (e instanceof Error && e.name === "SharedElsewhereError");
}

export function ShareCustomerBox({
  error,
  onShared,
  onCancel,
}: {
  error: SharedElsewhereError;
  /** 共有できたとき（その顧客のID）。 */
  onShared: (customerId: string) => void;
  onCancel: () => void;
}) {
  const [birthDate, setBirthDate] = useState(error.birthDate ?? "");
  const [agreed, setAgreed] = useState(false);
  const share = useMutation({
    mutationFn: () => api.shareCustomer({ memberNumber: error.memberNumber, birthDate, consent: true }),
    onSuccess: (res) => {
      if (res.status === "shared" || res.status === "mine") onShared(res.customerId);
    },
  });
  const result = share.data;
  const message = share.error
    ? describeFirebaseError(share.error)
    : result?.status === "mismatch"
      ? "生年月日が、登録されている内容と合いませんでした。お客様に確かめて、もう一度入力してください。登録に生年月日が無いお客様は、ここからは共有できません。"
      : result?.status === "none" || result?.status === "elsewhere"
        ? "共有できませんでした。会員番号を確かめてください。"
        : null;

  return (
    <section
      aria-label="ほかの店舗の記録の共有"
      data-testid="share-customer"
      className="flex flex-col gap-3 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--accent-bg)] p-4"
    >
      <h3 className="text-lg font-bold text-[var(--heading)]">
        会員番号 {error.memberNumber} のお客様は、ほかの店舗に記録があります
      </h3>
      <p className="text-base leading-relaxed text-[var(--text)]">
        新しく登録するかわりに、これまでの記録を、この店舗でも見られるようにできます。
        お客様ご本人に確かめて、同意をいただけたときだけ進めてください。
      </p>
      <label className="flex flex-col gap-1 text-base font-medium text-[var(--text)]">
        お客様の生年月日（ご本人の確認のため）
        <input
          type="date"
          value={birthDate}
          onChange={(e) => setBirthDate(e.target.value)}
          className="min-h-12 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-lg text-[var(--text)]"
          style={{ maxWidth: 260 }}
        />
      </label>
      <label className="flex items-start gap-3 text-base leading-relaxed text-[var(--text)]">
        <input
          type="checkbox"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          style={{ width: 24, height: 24, minHeight: 24, flex: "none", marginTop: 3 }}
        />
        <span>お客様に説明し、ほかの店舗での記録を、この店舗でも見ることに同意をいただきました。</span>
      </label>
      {message && (
        <p role="alert" className="text-base font-bold" style={{ color: "#C1272D" }}>
          {message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!agreed || !birthDate || share.isPending}
          onClick={() => share.mutate()}
          className="min-h-12 rounded-[var(--radius)] bg-[var(--accent)] px-5 text-base font-bold text-white disabled:opacity-50"
        >
          {share.isPending ? "共有しています…" : "記録を共有して、このお客様を選ぶ"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="min-h-12 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-5 text-base text-[var(--text)]"
        >
          やめる
        </button>
      </div>
      <p className="text-sm text-[var(--dim)]">共有した日時と、操作したスタッフは記録に残ります。</p>
    </section>
  );
}
