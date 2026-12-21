// 管理の画面：サロンとスタッフ（2026-11-29）。
// 管理者（メディプロ）＝サロンの登録、全サロンのスタッフの登録、サロンに入っていない記録の移行。
// サロンの責任者＝自分のサロンのスタッフの登録と、有効・無効の切り替え。
// パスワードはここでは決めない。登録すると、本人あてに「パスワードを決めるメール」が届く。

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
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

function Salons({ salons }: { salons: SalonRecord[] }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(
    null,
  );
  const save = useMutation({
    mutationFn: (v: Parameters<typeof api.saveSalon>[0]) => api.saveSalon(v),
    onSuccess: () => {
      setName("");
      setEditing(null);
      void queryClient.invalidateQueries({ queryKey: ["salons"] });
    },
  });
  // クレジットの試し（ダミー）。始めると1,000円分のダミーが入り、やめると0に戻る。
  const trial = useMutation({
    mutationFn: (v: { salonId: string; on: boolean }) => api.setSalonCreditTrial(v),
    onSuccess: () => {
      for (const key of ["salons", "credit", "creditLedger", "creditAccounts", "creditConfig"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
  return (
    <section aria-label="サロン" className={`${card} flex flex-col gap-3`}>
      <h2 className="text-xl font-bold text-[var(--heading)]">サロン</h2>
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
            className="flex flex-wrap items-center gap-2 rounded-[var(--radius)] border border-[var(--border)] p-3"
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
                <span className="min-w-0 flex-1 text-lg font-bold text-[var(--text)]">
                  {salon.name}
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
                      クレジットの試し（ダミー）
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  className={plain}
                  disabled={trial.isPending}
                  onClick={() => trial.mutate({ salonId: salon.id, on: !salon.creditTrial })}
                >
                  {salon.creditTrial ? "試しをやめる（残高を0に）" : "クレジットを試す（ダミー1,000円）"}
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
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ name });
        }}
      >
        <label
          className="flex flex-col gap-1 text-base font-medium text-[var(--text)]"
          style={{ flex: "1 1 260px" }}
        >
          新しいサロンの名前
          <input
            className={field}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例：〇〇サロン 日本橋店"
          />
        </label>
        <button
          type="submit"
          className={primary}
          disabled={save.isPending || name.trim() === ""}
        >
          サロンを登録する
        </button>
      </form>
      {save.error && <Alert>{describeFirebaseError(save.error)}</Alert>}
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

function ShopSettings({ salonId }: { salonId: string }) {
  const tabs = [
    { id: "ai", label: "自店AI設定" },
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
  const [tab, setTab] = useState<ManageTab>("customers");
  const salons = useQuery({
    queryKey: ["salons", "admin"],
    queryFn: () => api.listSalons(),
  });
  const staff = useQuery({
    queryKey: ["staff", "admin"],
    queryFn: () => api.listStaff(),
  });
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
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
      {tab === "logs" && <AuditLogPanel onOpenCustomer={onOpenCustomer} />}
      {tab === "agreement" && <AiAgreementPanel />}
      {tab === "credit" && <CreditPanel salons={salons.data?.salons ?? []} />}
      {tab === "ai" && <AiSettingsPanel salons={salons.data?.salons ?? []} onRegister={() => setTab("salons")} />}
      {tab === "customers" && <CustomerLedger onOpen={onOpenCustomer} onRegister={onRegisterCustomer} />}
      {(salons.error || staff.error) && (tab === "staff" || tab === "salons") && (
        <Alert>{describeFirebaseError(salons.error ?? staff.error)}</Alert>
      )}
      {tab === "staff" && salons.data && staff.data && (
        <StaffSection salons={salons.data.salons} staff={staff.data.staff} />
      )}
      {tab === "salons" && salons.data && (
        <>
          <Salons salons={salons.data.salons} />
          <Unassigned salons={salons.data.salons} />
        </>
      )}
    </div>
  );
}
