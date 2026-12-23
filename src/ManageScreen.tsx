// 管理の画面：サロンとスタッフ（2026-11-29）。
// 管理者（メディプロ）＝サロンの登録、全サロンのスタッフの登録、サロンに入っていない記録の移行。
// サロンの責任者＝自分のサロンのスタッフの登録と、有効・無効の切り替え。
// パスワードはここでは決めない。登録すると、本人あてに「パスワードを決めるメール」が届く。

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useRef, useEffect } from "react";
import { CHARGE_MAX_YEN, CHARGE_PRESETS, yen } from "./credit";
import { CustomerLedger } from "./CustomerLedger";
import { AuditLogPanel } from "./AuditLogPanel";
import { AiAgreementPanel } from "./AiAgreementPanel";
import { AiSettingsPanel } from "./AiSettings";
import { CreditPanel } from "./ProMode";
import { assignableRoles, getAccess, ROLE_LABEL, setAccess } from "./access";
import {
  api,
  describeFirebaseError,
  type SalonRecord,
  type StaffRecord,
} from "./api";
import type { StaffRole } from "./types/models";

const card =
  "rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3";
const field =
  "min-h-12 w-full rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-lg text-[var(--text)]";
const primary =
  "min-h-12 rounded-[var(--radius)] bg-[var(--accent)] px-5 text-base font-bold text-white disabled:opacity-50";
const plain =
  "min-h-11 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-4 text-base text-[var(--text)] disabled:opacity-50";

function Alert({ children }: { children: React.ReactNode }) {
  return (
    <p
      role="alert"
      className="text-base font-bold"
      style={{ color: "#C1272D" }}
    >
      {children}
    </p>
  );
}

type Grant = Parameters<typeof api.grantSalonCredit>[0];

function GrantDialog({salon, close}: { salon:SalonRecord; close:()=>void }) {
  const client = useQueryClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const busy = useRef(false);
  const [input, setInput] = useState("");
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState<Grant | null>(null);
  const amount = Number(input);
  const valid = /^[0-9]+$/.test(input) && amount > 0 && amount <= CHARGE_MAX_YEN;
  const accounts = useQuery({queryKey:["creditAccounts"],queryFn:()=>api.listCreditAccounts(),refetchOnMount:"always"});
  const before = accounts.data?.accounts.find(a=>a.salonId===salon.id)?.balance ?? 0;
  const grant = useMutation({
    mutationFn: (args: Grant) => api.grantSalonCredit(args),
    retry: false,
    onSettled: () => {
      busy.current = false;
      for (const key of ["creditAccounts","credit","creditLedger","creditConfig","auditLogs","salons"])
        void client.invalidateQueries({queryKey:[key]});
    },
  });
  useEffect(() => {
    const node=dialog.current;
    node?.showModal?.();
    return () => node?.close?.();
  },[]);
  const cancel=()=>{if(!busy.current)close();};
  return (
    <dialog ref={dialog} aria-labelledby="grant-title"
      className="m-auto w-[min(92vw,32rem)] rounded-xl bg-[var(--surface)] p-0 text-[var(--text)] shadow-xl backdrop:bg-black/40"
      onCancel={e=>{e.preventDefault();cancel();}}>
      <section className="flex flex-col gap-4 p-5 text-base">
        <h2 id="grant-title" className="text-xl font-bold text-[var(--heading)]">クレジットを付与</h2>
        <strong className="break-words text-lg">{confirm?.salonName ?? salon.name}</strong>
        {grant.data && confirm ? <>
          <p role="status">{grant.data.duplicate ? "付与済みです。重複して加算していません。" : yen(confirm.amountYen)+"分を付与しました。"}</p>
          <p>付与直後の残高　<strong>{yen(grant.data.balance)}</strong></p>
          <button type="button" className={primary} onClick={cancel}>閉じる</button>
        </> : confirm ? <>
          <dl className="grid grid-cols-2 gap-2 rounded-lg bg-[var(--paper)] p-4 tabular-nums">
            <dt>現在の残高</dt><dd className="text-right">{yen(confirm.expectedBalance)}</dd>
            <dt>付与額</dt><dd className="text-right font-bold text-[var(--accent)]">＋{yen(confirm.amountYen)}</dd>
            <dt className="border-t pt-2 font-bold">付与後の残高</dt>
            <dd className="border-t pt-2 text-right text-xl font-bold">{yen(confirm.expectedBalance+confirm.amountYen)}</dd>
          </dl>
          {confirm.note && <p className="break-words">明細に表示　{confirm.note}</p>}
          <p>カード決済は行いません。通常残高に加算され、サロンで利用できます。</p>
          {grant.error && <Alert>{describeFirebaseError(grant.error)} 明細を確認してください。同じ内容で再送しても二重には加算されません。</Alert>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={plain} disabled={grant.isPending} onClick={cancel}>閉じる</button>
            <button type="button" className={plain} disabled={grant.isPending} onClick={()=>{grant.reset();setConfirm(null);}}>戻る</button>
            <button type="button" className={primary} disabled={grant.isPending}
              onClick={()=>{if(!busy.current){busy.current=true;grant.mutate(confirm);}}}>
              {grant.isPending ? "付与しています…" : grant.error ? "同じ内容で再送" : yen(confirm.amountYen)+"分を付与する"}
            </button>
          </div>
        </> : <>
          <p>現在の残高　<strong>{accounts.isFetching || !accounts.data ? "確認中…" : yen(before)}</strong></p>
          {accounts.error && <Alert>{describeFirebaseError(accounts.error)}</Alert>}
          <label className="font-bold">付与額（円）
            <input className={field+" mt-1"} inputMode="numeric" value={input} placeholder="1〜100,000"
              onChange={e=>setInput(e.target.value.normalize("NFKC").replace(/[,， ]/g,""))} />
          </label>
          <div className="flex flex-wrap gap-2">
            {CHARGE_PRESETS.map(n=><button type="button" key={n} className={plain+" grow !px-2"} onClick={()=>setInput(String(n))}>{yen(n)}</button>)}
          </div>
          {input && !valid && <Alert>1〜100,000円の範囲で整数を入力してください。</Alert>}
          <label>メモ（任意・サロンの明細にも表示）
            <input className={field+" mt-1"} maxLength={100} value={note} placeholder="例　導入特典" onChange={e=>setNote(e.target.value)} />
          </label>
          <p className="text-sm text-[var(--dim)]">1クレジット＝1円。自店のAPIキーを利用中は残高を消費しません。</p>
          <div className="flex justify-end gap-2">
            <button type="button" className={plain} onClick={cancel}>キャンセル</button>
            <button type="button" className={primary} disabled={!valid || !accounts.data || accounts.isFetching || !!accounts.error}
              onClick={()=>setConfirm({salonId:salon.id,salonName:salon.name,amountYen:amount,expectedBalance:before,requestId:crypto.randomUUID(),note:note.trim()})}>
              付与内容を確認
            </button>
          </div>
        </>}
      </section>
    </dialog>
  );
}

type SalonAccount = { displayName: string; email: string; role: "manager" | "staff" };

function SalonAccountDialog({ salon, close }: { salon: SalonRecord; close: () => void }) {
  const client = useQueryClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const busy = useRef(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<SalonAccount["role"]>("manager");
  const [review, setReview] = useState<SalonAccount | null>(null);
  const valid = !!name.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const cancel = () => { if (!busy.current) close(); };

  useEffect(() => {
    const node = dialog.current;
    node?.showModal?.();
    return () => node?.close?.();
  }, []);

  const create = useMutation({
    retry: false,
    mutationFn: async (account: SalonAccount) => {
      // 確認中に別の端末で停止・改名された場合は、そのまま発行しない。
      const current = await client.fetchQuery({
        queryKey: ["salons", "admin"], queryFn: () => api.listSalons(), staleTime: 0,
      });
      if (getAccess().role !== "admin" ||
          !current.salons.some(s => s.id === salon.id && s.active && s.name === salon.name)) {
        throw new Error("サロンの登録状況が変わりました。閉じて一覧を確認してください。");
      }
      return api.saveStaff({ ...account, salonId: salon.id, active: true });
    },
    onSettled: () => {
      busy.current = false;
      void client.invalidateQueries({ queryKey: ["staff"] });
      void client.invalidateQueries({ queryKey: ["auditLogs"] });
    },
  });
  const resend = useMutation({
    retry: false,
    mutationFn: (address: string) => api.sendStaffSetupMail({ email: address }),
    onSettled: () => { busy.current = false; },
  });
  const sent = create.data?.mailSent || resend.data?.mailSent;
  return (
    <dialog ref={dialog} aria-labelledby="account-title" aria-describedby="account-salon"
      className="m-auto w-[min(92vw,32rem)] max-h-[90dvh] overflow-y-auto rounded-xl bg-[var(--surface)] p-0 text-[var(--text)] shadow-xl backdrop:bg-black/40"
      onCancel={e => { e.preventDefault(); cancel(); }}>
      <section className="flex flex-col gap-4 p-5 text-base">
        <h2 id="account-title" className="text-xl font-bold text-[var(--heading)]">
          {create.data ? "アカウント発行完了" : review ? "発行内容の確認" : "アカウント発行"}
        </h2>
        <p id="account-salon" className="break-words text-lg font-bold">{salon.name}</p>
        {!review ? (
          <form className="flex flex-col gap-3" onSubmit={e => {
            e.preventDefault();
            if (valid) setReview({ displayName: name.trim(), email: email.trim().toLowerCase(), role });
          }}>
            <label className="flex flex-col gap-1">お名前
              <input className={field} required maxLength={60} value={name} autoComplete="off"
                onChange={e => setName(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1">ログイン用メールアドレス
              <input type="email" className={field} required maxLength={200} value={email}
                autoCapitalize="none" autoComplete="off" spellCheck={false}
                onChange={e => setEmail(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1">役割
              <select className={field} value={role}
                onChange={e => setRole(e.target.value === "manager" ? "manager" : "staff")}>
                <option value="manager">{ROLE_LABEL.manager}</option>
                <option value="staff">{ROLE_LABEL.staff}</option>
              </select>
            </label>
            <div className="mt-1 flex flex-wrap justify-end gap-2">
              <button type="button" className={plain} onClick={cancel}>キャンセル</button>
              <button type="submit" className={primary} disabled={!valid}>発行内容を確認</button>
            </div>
          </form>
        ) : (
          <>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-[var(--radius)] bg-[var(--paper)] p-3">
              <dt>お名前</dt><dd className="break-words font-bold">{review.displayName}</dd>
              <dt>役割</dt><dd>{ROLE_LABEL[review.role]}</dd>
              <dt>送信先</dt><dd className="break-all font-bold">{review.email}</dd>
            </dl>
            {create.data ? (
              <>
                {sent ? <p role="status">パスワード設定メールを送りました。</p> :
                  <Alert>アカウントは発行済みです。パスワード設定メールを送れませんでした。</Alert>}
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" className={sent ? primary : plain} disabled={resend.isPending} onClick={cancel}>閉じる</button>
                  {!sent && <button type="button" className={primary} disabled={resend.isPending}
                    onClick={() => {
                      if (busy.current) return;
                      busy.current = true;
                      resend.mutate(review.email);
                    }}>{resend.isPending ? "送信中…" : "メールを送り直す"}</button>}
                </div>
              </>
            ) : (
              <>
                {create.error && <Alert>{describeFirebaseError(create.error)}</Alert>}
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" className={plain} disabled={create.isPending} onClick={cancel}>キャンセル</button>
                  <button type="button" className={plain} disabled={create.isPending}
                    onClick={() => { create.reset(); setReview(null); }}>戻る</button>
                  <button type="button" className={primary} disabled={create.isPending}
                    onClick={() => {
                      if (busy.current) return;
                      busy.current = true;
                      create.mutate(review);
                    }}>{create.isPending ? "発行中…" : "発行して設定メールを送る"}</button>
                </div>
              </>
            )}
          </>
        )}
      </section>
    </dialog>
  );
}

const salonViews = [
  { id: "new", label: "新規登録" },
  { id: "list", label: "登録済みサロン" },
  { id: "unassigned", label: "未所属の記録" },
] as const;
type SalonView = (typeof salonViews)[number]["id"];

// 登録画面には既存のサロン一覧を渡さない。登録直後の発行先は保存結果のIDで固定する。
function NewSalon() {
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [issuing, setIssuing] = useState(false);
  const submitting = useRef(false);
  const create = useMutation({
    retry: false,
    mutationFn: async (salonName: string) => {
      const { id } = await api.saveSalon({ name: salonName });
      return { id, name: salonName, active: true };
    },
    onSuccess: () => {
      setName("");
      void client.invalidateQueries({ queryKey: ["salons"] });
    },
    onSettled: () => { submitting.current = false; },
  });
  return (
    <section aria-label="新しいサロンの登録" className={card + " flex flex-col gap-3"}>
      <h2 className="text-xl font-bold text-[var(--heading)]">新しいサロンの登録</h2>
      <form className="flex flex-wrap items-end gap-2" autoComplete="off"
        onSubmit={e => {
          e.preventDefault();
          if (submitting.current || !name.trim()) return;
          submitting.current = true;
          create.mutate(name.trim());
        }}>
        <label className="flex min-w-0 flex-[1_1_260px] flex-col gap-1 text-base font-medium text-[var(--text)]">
          新しいサロンの名前
          <input className={field} required autoComplete="off" disabled={create.isPending}
            value={name} placeholder="例：〇〇サロン 日本橋店"
            onChange={e => {
              if (create.data || create.error) create.reset();
              setName(e.target.value);
            }} />
        </label>
        <button type="submit" className={primary} disabled={create.isPending || !name.trim()}>
          {create.isPending ? "登録中…" : "サロンを登録する"}
        </button>
      </form>
      {create.error && <Alert>{describeFirebaseError(create.error)}</Alert>}
      {create.data && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="status" className="font-bold text-[var(--heading)]">サロンを登録しました。</p>
          <button type="button" className={primary} aria-haspopup="dialog"
            onClick={() => setIssuing(true)}>続けてアカウントを発行</button>
          {issuing && <SalonAccountDialog salon={create.data} close={() => setIssuing(false)} />}
        </div>
      )}
    </section>
  );
}

function RegisteredSalons({ salons, onGrant }: { salons: SalonRecord[]; onGrant:(id:string)=>void }) {
  const accounts = useQuery({queryKey:["creditAccounts"],queryFn:()=>api.listCreditAccounts()});
  const queryClient = useQueryClient();
  const [accountSalon, setAccountSalon] = useState<SalonRecord | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(
    null,
  );
  const save = useMutation({
    mutationFn: (v: Parameters<typeof api.saveSalon>[0]) => api.saveSalon(v),
    onSuccess: () => {
      setEditing(null);
      void queryClient.invalidateQueries({ queryKey: ["salons"] });
    },
  });
  // お試しの開始と終了は通常残高への付与とは別に確認する。
  const trial = useMutation({
    mutationFn: (v: { salonId: string; on: boolean }) => api.setSalonCreditTrial(v),
    onSuccess: () => {
      for (const key of ["salons", "credit", "creditLedger", "creditAccounts", "creditConfig"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
  return (
    <section aria-label="登録済みサロン" className={`${card} flex flex-col gap-3`}>
      <h2 className="text-xl font-bold text-[var(--heading)]">登録済みサロン</h2>
      {accountSalon && <SalonAccountDialog salon={accountSalon} close={() => setAccountSalon(null)} />}
      {salons.length === 0 && (
        <p className="text-base text-[var(--dim)]">
          まだサロンが登録されていません。
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {salons.map((salon) => (
          <li
            key={salon.id}
            data-testid="salon-row"
            className="flex flex-wrap items-center gap-2 rounded-[var(--radius)] border border-[var(--border)] p-3 [&>button]:min-h-12"
          >
            {editing?.id === salon.id ? (
              <>
                <input
                  aria-label="サロンの名前"
                  className={field}
                  style={{ flex: "1 1 220px", width: "auto" }}
                  value={editing.name}
                  onChange={(e) =>
                    setEditing({ id: salon.id, name: e.target.value })
                  }
                />
                <button
                  type="button"
                  className={primary}
                  disabled={save.isPending}
                  onClick={() =>
                    save.mutate({
                      id: salon.id,
                      name: editing.name,
                      active: salon.active,
                    })
                  }
                >
                  保存
                </button>
                <button
                  type="button"
                  className={plain}
                  onClick={() => setEditing(null)}
                >
                  やめる
                </button>
              </>
            ) : (
              <>
                <span className="min-w-0 flex-[1_1_13rem] break-words text-lg font-bold text-[var(--text)]">
                  {salon.name}
                  {!salon.creditTrial && accounts.data && <span className="mt-1 block text-base font-normal text-[var(--dim)]">通常残高　{yen(accounts.data.accounts.find(a=>a.salonId===salon.id)?.balance ?? 0)}</span>}
                  {!salon.active && (
                    <span className="ml-2 text-base font-normal text-[var(--dim)]">
                      （停止中）
                    </span>
                  )}
                  {salon.creditTrial && (
                    <span
                      data-testid="salon-trial"
                      className="ml-2 rounded-full px-2 py-0.5 text-sm font-bold"
                      style={{ background: "#FFFBEB", color: "#92400E", border: "1px solid #B45309" }}
                    >
                      お試し中
                    </span>
                  )}
                </span>
                {salon.active && (
                  <button type="button" aria-haspopup="dialog" className={primary} disabled={save.isPending}
                    onClick={() => setAccountSalon(salon)}>アカウント発行</button>
                )}
                {salon.active && !salon.creditTrial && <button type="button"
                  className="rounded-[var(--radius)] border border-[var(--accent)] bg-[var(--surface)] px-4 text-base font-bold text-[var(--accent-strong)] disabled:opacity-50" disabled={trial.isPending}
                  onClick={()=>onGrant(salon.id)}>クレジットを付与</button>}
                <button
                  type="button"
                  className={plain}
                  disabled={trial.isPending || (!salon.active && !salon.creditTrial)}
                  onClick={() => {
                    const message = salon.creditTrial ? "お試しを終了しますか？ お試し残高は失効し、通常残高に戻ります。"
                      : "お試しを開始しますか？ 決済なしで1,000円分の試用残高を用意します。試用中は追加チャージも無料ですが、AIの利用料は発生します。";
                    if (window.confirm(salon.name+"\n"+message)) trial.mutate({salonId:salon.id,on:!salon.creditTrial});
                  }}
                >
                  {salon.creditTrial ? "お試しを終了" : "お試し（1,000円分）"}
                </button>
                <button
                  type="button"
                  className={plain}
                  onClick={() => setEditing({ id: salon.id, name: salon.name })}
                >
                  名前を変える
                </button>
                <button
                  type="button"
                  className={plain}
                  disabled={save.isPending}
                  onClick={() =>
                    save.mutate({
                      id: salon.id,
                      name: salon.name,
                      active: !salon.active,
                    })
                  }
                >
                  {salon.active ? "停止する" : "再開する"}
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      {save.error && <Alert>{describeFirebaseError(save.error)}</Alert>}
      {accounts.error && <Alert>{describeFirebaseError(accounts.error)}</Alert>}
      {salons.some(s=>s.creditTrial) && <p>通常残高への付与は、お試しを終了してから行えます。</p>}
      {trial.error && <Alert>{describeFirebaseError(trial.error)}</Alert>}
    </section>
  );
}

function StaffSection({
  salons,
  staff,
}: {
  salons: SalonRecord[];
  staff: StaffRecord[];
}) {
  const queryClient = useQueryClient();
  const access = getAccess();
  const roles = assignableRoles(access);
  const admin = access.role === "admin";
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [role, setRole] = useState<StaffRole>("staff");
  const [salonId, setSalonId] = useState<string>(
    admin ? "" : (access.salonId ?? ""),
  );
  const [notice, setNotice] = useState<string | null>(null);
  const salonName = (id: string | null) =>
    salons.find((s) => s.id === id)?.name ?? (id ? "（不明なサロン）" : "―");
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: ["staff"] });

  const create = useMutation({
    mutationFn: () =>
      api.saveStaff({
        email,
        displayName,
        role,
        salonId: salonId || null,
        active: true,
      }),
    onSuccess: (res) => {
      setNotice(
        res.mailSent
          ? `${displayName} さんを登録しました。${email} あてに、パスワードを決めるメールを送りました。`
          : `${displayName} さんを登録しました。メールは送れませんでした。一覧の「メールを送り直す」を押してください。`,
      );
      setEmail("");
      setDisplayName("");
      refresh();
    },
  });
  const update = useMutation({
    mutationFn: (v: StaffRecord) =>
      api.saveStaff({
        uid: v.uid,
        displayName: v.displayName,
        role: v.role,
        salonId: v.salonId,
        active: v.active,
      }),
    onSuccess: (_res, v) => {
      // 自分のサロンを変えたときは、新しく作る記録の入れ先もすぐに変える。
      if (v.uid === selfUid()) setAccess({ ...getAccess(), role: v.role, salonId: v.salonId });
      refresh();
    },
  });
  const mail = useMutation({
    mutationFn: (v: StaffRecord) => api.sendStaffSetupMail({ email: v.email }),
    onSuccess: (res, v) =>
      setNotice(
        res.mailSent
          ? `${v.email} あてに、メールを送りました。`
          : "メールを送れませんでした。メールアドレスを確かめてください。",
      ),
  });
  // 責任者が変えられるのは、自分のサロンの「スタッフ」だけ。自分自身は変えない。
  const editable = (s: StaffRecord) =>
    s.uid !== selfUid() && (admin || s.role === "staff");

  return (
    <section aria-label="スタッフ" className={`${card} flex flex-col gap-3`}>
      <h2 className="text-xl font-bold text-[var(--heading)]">スタッフ</h2>
      {admin && !access.salonId && (
        <p className="text-base text-[var(--dim)]">新しく登録するお客様のサロン：未選択</p>
      )}
      <ul className="flex flex-col gap-2">
        {staff.map((s) => (
          <li
            key={s.uid}
            data-testid="staff-row"
            className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--radius)] border border-[var(--border)] p-3"
          >
            <div
              className="flex min-w-0 flex-col"
              style={{ flex: "1 1 240px" }}
            >
              <span className="text-lg font-bold text-[var(--text)]">
                {s.displayName || "（お名前なし）"}
                {!s.active && (
                  <span className="ml-2 text-base font-normal text-[var(--dim)]">
                    （無効）
                  </span>
                )}
              </span>
              <span className="break-all text-base text-[var(--dim)]">
                {s.email}
              </span>
              <span className="text-base text-[var(--dim)]">
                {ROLE_LABEL[s.role]}／
                {s.role === "admin" && !s.salonId
                  ? "すべてのサロン"
                  : salonName(s.salonId)}
              </span>
            </div>
            {(editable(s) || (admin && s.uid === selfUid())) && (
              <div className="flex flex-wrap gap-2">
                {admin && (
                  <>
                    {editable(s) && (
                      <select
                        aria-label={`${s.displayName} の役割`}
                        className={plain}
                        style={{ width: "auto" }}
                        value={s.role}
                        disabled={update.isPending}
                        onChange={(e) =>
                          update.mutate({
                            ...s,
                            role: e.target.value as StaffRole,
                          })
                        }
                      >
                        {roles.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABEL[r]}
                          </option>
                        ))}
                      </select>
                    )}
                    <select
                      aria-label={`${s.displayName} のサロン`}
                      className={plain}
                      style={{ width: "auto" }}
                      value={s.salonId ?? ""}
                      disabled={update.isPending}
                      onChange={(e) =>
                        update.mutate({ ...s, salonId: e.target.value || null })
                      }
                    >
                      <option value="">（サロンなし）</option>
                      {salons.map((salon) => (
                        <option key={salon.id} value={salon.id}>
                          {salon.name}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                {editable(s) && (
                  <>
                    <button
                      type="button"
                      className={plain}
                      disabled={mail.isPending}
                      onClick={() => mail.mutate(s)}
                    >
                      メールを送り直す
                    </button>
                    <button
                      type="button"
                      className={plain}
                      disabled={update.isPending}
                      onClick={() => update.mutate({ ...s, active: !s.active })}
                    >
                      {s.active ? "無効にする" : "有効にする"}
                    </button>
                  </>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {update.error && <Alert>{describeFirebaseError(update.error)}</Alert>}

      <form
        aria-label="スタッフの登録"
        className="flex flex-col gap-3 border-t border-[var(--border)] pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          setNotice(null);
          create.mutate();
        }}
      >
        <h3 className="text-lg font-bold text-[var(--text)]">
          スタッフを登録する
        </h3>
        <div
          className={`grid grid-cols-1 items-end gap-3 sm:grid-cols-2 ${
            admin
              ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.65fr)_224px_minmax(0,1.3fr)_7.5rem]"
              : "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.65fr)_7.5rem]"
          }`}
        >
          <label className="flex min-w-0 flex-col gap-1 text-base font-medium text-[var(--text)]">
            お名前
            <input
              className={field}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-base font-medium text-[var(--text)]">
            ログイン用メールアドレス
            <input
              className={field}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          {admin && (
            <>
              <label className="flex min-w-0 flex-col gap-1 text-base font-medium text-[var(--text)]">
                役割
                <select
                  className={field}
                  value={role}
                  onChange={(e) => setRole(e.target.value as StaffRole)}
                >
                  {roles.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex min-w-0 flex-col gap-1 text-base font-medium text-[var(--text)]">
                サロン
                <select
                  className={field}
                  value={salonId}
                  onChange={(e) => setSalonId(e.target.value)}
                >
                  <option value="">
                    {role === "admin" ? "（サロンなし）" : "選んでください"}
                  </option>
                  {salons
                    .filter((salon) => salon.active)
                    .map((salon) => (
                      <option key={salon.id} value={salon.id}>
                        {salon.name}
                      </option>
                    ))}
                </select>
              </label>
            </>
          )}
          <button
            type="submit"
            className={`${primary} w-full sm:col-span-2 sm:w-40 sm:justify-self-end lg:col-span-1 lg:w-full`}
            disabled={
              create.isPending ||
              !displayName.trim() ||
              !email.trim() ||
              (role !== "admin" && !salonId)
            }
          >
            {create.isPending ? "登録中…" : "登録する"}
          </button>
        </div>
        {create.error && <Alert>{describeFirebaseError(create.error)}</Alert>}
        {(notice || mail.error) && (
          <p
            role="status"
            data-testid="staff-notice"
            className="text-base font-bold text-[var(--heading)]"
          >
            {mail.error ? describeFirebaseError(mail.error) : notice}
          </p>
        )}
      </form>
    </section>
  );
}

let selfUidValue = "";
/** ログイン中のスタッフのID（自分自身の行を変えないため）。 */
export function setSelfUid(uid: string): void {
  selfUidValue = uid;
}
function selfUid(): string {
  return selfUidValue;
}

function Unassigned({ salons }: { salons: SalonRecord[] }) {
  const queryClient = useQueryClient();
  const [salonId, setSalonId] = useState("");
  const [sure, setSure] = useState(false);
  const count = useQuery({
    queryKey: ["unassigned"],
    queryFn: () => api.countUnassigned(),
  });
  const assign = useMutation({
    mutationFn: () => api.assignUnassigned({ salonId }),
    onSuccess: () => {
      setSure(false);
      void queryClient.invalidateQueries();
    },
  });
  const total = count.data ? count.data.customers + count.data.records : 0;
  return (
    <section
      aria-label="サロンに入っていない記録"
      className={`${card} flex flex-col gap-3`}
    >
      <h2 className="text-xl font-bold text-[var(--heading)]">
        サロンに入っていない記録
      </h2>
      {count.isLoading && (
        <p className="text-base text-[var(--dim)]">数えています…</p>
      )}
      {count.error && <Alert>{describeFirebaseError(count.error)}</Alert>}
      {count.data && (
        <p
          data-testid="unassigned-count"
          className="text-lg font-bold text-[var(--text)]"
        >
          {total === 0
            ? "サロンに入っていない記録は、ありません。"
            : `お客様 ${count.data.customers}人、観察・レポート ${count.data.records}件`}
        </p>
      )}
      {assign.data && (
        <p role="status" className="text-base font-bold text-[var(--heading)]">
          お客様 {assign.data.customers}人、観察・レポート {assign.data.records}
          件を、サロンに入れました。
        </p>
      )}
      {count.data && total > 0 && (
        <>
          <label
            className="flex flex-col gap-1 text-base font-medium text-[var(--text)]"
            style={{ maxWidth: 420 }}
          >
            入れるサロン
            <select
              className={field}
              value={salonId}
              onChange={(e) => setSalonId(e.target.value)}
            >
              <option value="">選んでください</option>
              {salons.map((salon) => (
                <option key={salon.id} value={salon.id}>
                  {salon.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-start gap-3 text-base leading-relaxed text-[var(--text)]">
            <input
              type="checkbox"
              checked={sure}
              onChange={(e) => setSure(e.target.checked)}
              style={{
                width: 24,
                height: 24,
                minHeight: 24,
                flex: "none",
                marginTop: 3,
              }}
            />
            <span>
              このサロンのスタッフが、これらの記録を見られるようになることを確かめました。
            </span>
          </label>
          <div>
            <button
              type="button"
              className={primary}
              disabled={!salonId || !sure || assign.isPending}
              onClick={() => assign.mutate()}
            >
              {assign.isPending ? "入れています…" : "このサロンに入れる"}
            </button>
          </div>
          {assign.error && <Alert>{describeFirebaseError(assign.error)}</Alert>}
        </>
      )}
    </section>
  );
}

type ManageTab = "customers" | "ai" | "agreement" | "credit" | "staff" | "salons" | "logs";

/** 自店設定は管理者画面から独立させ、所属店の情報だけを取得する。 */
export function SalonSettingsScreen() {
  const access = getAccess();
  if (access.role !== "manager") return null;
  if (!access.salonId) return <Alert>所属サロンが設定されていません。メディプロにお問い合わせください。</Alert>;
  return <ShopSettings key={access.salonId} salonId={access.salonId} />;
}

async function makeLogo(file:File) {
  if(!["image/jpeg","image/png"].includes(file.type) || file.size>5000000)throw Error();
  const img=await createImageBitmap(file);
  try{
    const ratio=Math.min(1,320/img.width,150/img.height);
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(img.width*ratio));
    canvas.height=Math.max(1,Math.round(img.height*ratio));
    const ctx=canvas.getContext("2d");
    if(!ctx)throw Error();
    ctx.fillStyle="white";
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    const jpeg=canvas.toDataURL("image/jpeg",.85);
    if(jpeg.length>55000 || !jpeg.startsWith("data:image/jpeg;base64,"))throw Error();
    return jpeg;
  }finally{img.close();}
}

function IssuerSettings({shop}:{shop:SalonRecord}){
  const client=useQueryClient();
  const [form,setForm]=useState(shop.reportIssuer??{name:"",phone:"",address:"",logo:""});
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState(false);
  const save=useMutation({mutationFn:()=>api.saveReportIssuer({...form,salonId:shop.id}),
    onSuccess:async()=>{await client.invalidateQueries();}});
  return <form className={card} onSubmit={e=>{e.preventDefault();if(!loading && !error && !save.isPending)save.mutate();}}>
    <h2 className="text-xl font-bold">レポートの発行元</h2>
    <p>未入力の場合、発行元は「{shop.name}」です。ここで変更しても登録したサロン名は変わりません。</p>
    <p className="my-2">印刷とQRでお客様に表示する情報だけを入力してください。保存すると、過去の記録の再表示や発行済みの有効なQRにも反映されます。</p>
    <fieldset disabled={save.isPending||loading} className="flex flex-col gap-3">
      {(["name","address","phone"] as const).map(k=><label key={k}>
        {{name:"レポートに載せる名前",address:"所在地（任意）",phone:"電話番号（任意）"}[k]}
        <input className={field} value={form[k]} maxLength={{name:60,address:90,phone:30}[k]} placeholder={k==="name"?shop.name:""}
          onChange={e=>{setForm({...form,[k]:e.target.value});save.reset();}}/>
      </label>)}
      <label>ロゴ（任意、JPEG・PNG、5MBまで）
        <input type="file" className="block w-full" accept="image/png,image/jpeg" onChange={async e=>{
          const file=e.target.files?.[0];
          if(!file)return;
          e.target.value="";
          save.reset();setLoading(true);setError(false);
          try{const logo=await makeLogo(file);setForm(v=>({...v,logo}));}
          catch{setError(true);}finally{setLoading(false);}
        }}/>
      </label>
      {error && <Alert>画像を読み込めませんでした。小さな画像を選び直すか、ロゴを外してください。</Alert>}
      {(form.logo || error) && <button type="button" className={plain} onClick={()=>{setForm({...form,logo:""});setError(false);save.reset();}}>ロゴを外す</button>}
      <div className="border-t pt-3 text-right" style={{overflowWrap:"anywhere"}}>
        {form.logo && <img className="ml-auto max-h-14" src={form.logo} alt="ロゴの見本"/>}
        <strong>{form.name.trim()||shop.name}</strong><p>{form.address}</p><p>{form.phone}</p>
      </div>
      <button disabled={error} className={primary}>{save.isPending?"保存しています…":"発行元を保存する"}</button>
    </fieldset>
    {save.error && <Alert>{describeFirebaseError(save.error)}</Alert>}
    {save.isSuccess && <p role="status">レポートの発行元を保存しました。</p>}
  </form>;
}

function ShopSettings({ salonId }: { salonId: string }) {
  const tabs = [
    { id: "ai", label: "自店AI設定" },
    { id: "issuer", label: "レポートの発行元" },
    { id: "staff", label: "自店スタッフ" },
    { id: "credit", label: "クレジット" },
  ] as const;
  const [tab, setTab] = useState<(typeof tabs)[number]["id"]>("ai");
  const salon = useQuery({
    queryKey: ["salons", "shop", salonId],
    queryFn: async () => (await api.listSalons()).salons.find(s => s.id === salonId && s.active) ?? null,
  });
  const staff = useQuery({
    queryKey: ["staff", "shop", salonId],
    queryFn: async () => (await api.listStaff()).staff.filter(s => s.salonId === salonId && s.role !== "admin"),
    enabled: tab === "staff" && Boolean(salon.data),
  });
  if (salon.error) return <Alert>{describeFirebaseError(salon.error)}</Alert>;
  if (salon.isPending) return <p role="status">店舗情報を確認しています…</p>;
  if (!salon.data) return <Alert>所属サロンを確認できません。メディプロにお問い合わせください。</Alert>;
  const mine = [salon.data];
  return (
    <section aria-label="自店設定" className="flex flex-col gap-3">
      <h1 className="text-xl font-bold text-[var(--heading)]">自店設定　{salon.data.name}</h1>
      <div className="nav-group flex-wrap" role="tablist" aria-label="自店の設定項目">
        {tabs.map(t => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id}
            data-on={tab === t.id} data-tone="navy" className="nav-btn" onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === "ai" && <AiSettingsPanel salons={mine} />}
      {tab==="issuer" && <IssuerSettings shop={salon.data}/>}
      {tab === "staff" && (staff.error ? <Alert>{describeFirebaseError(staff.error)}</Alert>
        : staff.data ? <StaffSection salons={mine} staff={staff.data} /> : <p role="status">読み込み中…</p>)}
      {tab === "credit" && <CreditPanel salons={mine} />}
    </section>
  );
}

type AdminProps = {
  onOpenCustomer: (customerId: string) => void;
  onRegisterCustomer: () => void;
};

export function ManageScreen(props: AdminProps) {
  if (getAccess().role !== "admin") return null;
  return <AdminSettings {...props} />;
}

function AdminSettings({ onOpenCustomer, onRegisterCustomer }: AdminProps) {
  const access = getAccess();
  const [grantId,setGrantId]=useState<string | null>(null);
  const [tab, setTab] = useState<ManageTab>("customers");
  const [salonView, setSalonView] = useState<SalonView>("new");
  const openTab = (next: ManageTab) => {
    setGrantId(null);
    setSalonView("new");
    setTab(next);
  };
  const needsSalons = tab === "staff" || tab === "credit" || tab === "ai" ||
    (tab === "salons" && salonView !== "new");
  const salons = useQuery({
    queryKey: ["salons", "admin"],
    queryFn: () => api.listSalons(),
    enabled: needsSalons,
  });
  const staff = useQuery({
    queryKey: ["staff", "admin"],
    queryFn: () => api.listStaff(),
    enabled: tab === "staff",
  });
  const grantSalon=salons.data?.salons.find(s=>s.id===grantId && s.active && !s.creditTrial);
  const tabs: { id: ManageTab; label: string }[] = [
    { id: "customers", label: "お客様台帳" },
    { id: "ai" as const, label: "自社AI設定" },
    { id: "agreement" as const, label: "AIの当たり具合" },
    { id: "credit", label: "クレジット" },
    { id: "staff" as const, label: "スタッフ" },
    { id: "salons" as const, label: "サロン" },
    { id: "logs" as const, label: "操作ログ" },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="text-xl font-bold text-[var(--heading)]">管理</h1>
        <p data-testid="manage-role" className="text-base text-[var(--dim)]">
          {ROLE_LABEL[access.role]}
        </p>
      </div>
      {tabs.length > 1 && (
        <div role="tablist" aria-label="管理の項目" className="nav-group" style={{ flexWrap: "wrap" }}>
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              data-on={tab === t.id}
              data-tone="navy"
              className="nav-btn"
              onClick={() => openTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
      {grantSalon && <GrantDialog key={grantSalon.id} salon={grantSalon} close={()=>setGrantId(null)} />}
      {tab === "logs" && <AuditLogPanel onOpenCustomer={onOpenCustomer} />}
      {tab === "agreement" && <AiAgreementPanel />}
      {tab === "credit" && <CreditPanel salons={salons.data?.salons ?? []} onGrant={setGrantId} />}
      {tab === "ai" && <AiSettingsPanel salons={salons.data?.salons ?? []} onRegister={() => openTab("salons")} />}
      {tab === "customers" && <CustomerLedger onOpen={onOpenCustomer} onRegister={onRegisterCustomer} />}
      {tab === "staff" && (salons.error || staff.error) && (
        <Alert>{describeFirebaseError(salons.error ?? staff.error)}</Alert>
      )}
      {tab === "staff" && salons.data && staff.data && (
        <StaffSection salons={salons.data.salons} staff={staff.data.staff} />
      )}
      {tab === "salons" && (
        <>
          <div role="group" aria-label="サロンの操作" className="flex flex-wrap gap-2">
            {salonViews.map(view => (
              <button key={view.id} type="button" aria-pressed={salonView === view.id}
                className={salonView === view.id
                  ? "min-h-12 rounded-[var(--radius)] bg-[var(--heading)] px-4 text-base font-bold text-white"
                  : plain + " min-h-12"}
                onClick={() => { setGrantId(null); setSalonView(view.id); }}>
                {view.label}
              </button>
            ))}
          </div>
          {salonView === "new" ? <NewSalon /> : salons.error ? (
            <Alert>{describeFirebaseError(salons.error)}</Alert>
          ) : !salons.data ? (
            <p role="status">サロンを読み込んでいます…</p>
          ) : salonView === "list" ? (
            <RegisteredSalons salons={salons.data.salons} onGrant={setGrantId} />
          ) : (
            <Unassigned salons={salons.data.salons} />
          )}
        </>
      )}
    </div>
  );
}
