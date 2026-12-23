// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setAccess } from "./access";
import type { StaffRole } from "./types/models";
import { AppNav } from "./CapillaryApp";
import { ManageScreen, SalonSettingsScreen } from "./ManageScreen";
import { api, type StaffRecord } from "./api";
vi.mock("./auth/AuthGate", () => ({ useAuth: () => ({status:"signedOut"}), logout:vi.fn() }));
vi.mock("./api", () => import("./preview/mockApi"));
vi.mock("./CustomerLedger", () => ({CustomerLedger:()=> <p>台帳の見本</p>}));
vi.mock("./AiSettings", () => ({AiSettingsPanel:()=> <p>店舗キー設定</p>}));

afterEach(() => { cleanup(); vi.restoreAllMocks(); setAccess({role:"staff",salonId:null}); });

it.each(["admin","manager","staff"] as const)("navigation is role-specific (%s)", role => {
  const go = vi.fn();
  render(<AppNav role={role} view={{kind:"list"}} mode="simple" target="capillary" wide={false}
    userName="" userEmail="" go={go} onTargetChange={vi.fn()} onModeChange={vi.fn()} />);
  const menu = within(screen.getByRole("navigation", {name: "主要メニュー"}));
  const paths = [["検査履歴", "list"], ["顧客カルテ", "customers"], ["検査をはじめる", "new"]] as const;
  for (const [name, kind] of paths) {
    const button = menu.getByRole("button", {name});
    expect(button.getAttribute("aria-current")).toBe(kind === "list" ? "page" : null);
    fireEvent.click(button);
    expect(go).toHaveBeenLastCalledWith({kind});
  }
  const admin = screen.queryByRole("button",{name:"管理"});
  const shop = screen.queryByRole("button",{name:"自店設定"});
  expect(Boolean(admin)).toBe(role === "admin");
  expect(Boolean(shop)).toBe(role === "manager");
  if (admin || shop) {
    fireEvent.click((admin || shop)!);
    expect(go).toHaveBeenCalledWith({kind: admin ? "manage" : "salonSettings"});
  }
});
function mount(role:StaffRole) {
  setAccess({role,salonId:"A"});
  const salons = vi.spyOn(api,"listSalons").mockResolvedValue({salons:[
    {id:"A",name:"店舗A",active:true}, {id:"B",name:"別の店舗",active:true},
  ]});
  const row = (uid:string,role:StaffRole,salonId:string):StaffRecord=>({uid,role,salonId,active:true,displayName:uid,email:"sample@example.invalid"});
  const staff=vi.spyOn(api,"listStaff").mockResolvedValue({staff:[row("店員A","staff","A"),row("店員B","staff","B"),row("本部","admin","A")]});
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  const {container}=render(<QueryClientProvider client={client}>
    <ManageScreen onOpenCustomer={vi.fn()} onRegisterCustomer={vi.fn()} />
    <SalonSettingsScreen />
  </QueryClientProvider>);
  return {container,salons,staff};
}
it("staff cannot mount either page even if directly requested",()=>{
  const {container,salons,staff}=mount("staff");
  expect(container.textContent).toBe("");
  expect(salons).not.toHaveBeenCalled();
  expect(staff).not.toHaveBeenCalled();
});
it("manager cannot mount company tabs or display other shops and headquarters staff",async()=>{
  const {staff,container}=mount("manager");
  await screen.findByText("店舗キー設定");
  expect(staff).not.toHaveBeenCalled();
  expect(screen.getAllByRole("tab").map(e=>e.textContent)).toEqual(["自店AI設定","レポートの発行元","自店スタッフ","クレジット"]);
  fireEvent.click(screen.getByText("自店スタッフ"));
  await screen.findByText("店員A");
  expect(container.textContent).not.toMatch(/本部|店員B|別の店舗|管理者|自社AI設定|操作ログ|お客様台帳|アカウント発行/);
});
it("saves customer-facing issuer for the manager's own shop", async()=>{
  const {container}=mount("manager");
  const save=vi.spyOn(api,"saveReportIssuer").mockResolvedValue(undefined);
  fireEvent.click(await screen.findByRole("tab",{name:"レポートの発行元"}));
  expect(container.textContent).not.toContain("別の店舗");
  fireEvent.change(screen.getByLabelText("レポートに載せる名前"),{target:{value:"表示用クリニック"}});
  fireEvent.click(screen.getByText("発行元を保存する"));
  await screen.findByText("レポートの発行元を保存しました。");
  expect(save).toHaveBeenCalledWith({salonId:"A",name:"表示用クリニック",phone:"",address:"",logo:""});
});
it("company admin retains the administration page and no shop settings",()=>{
  mount("admin");
  expect(screen.getByRole("heading",{name:"管理"})).toBeTruthy();
  for (const name of ["自社AI設定","サロン","スタッフ","操作ログ"]) expect(screen.getByRole("tab",{name})).toBeTruthy();
  expect(screen.queryByText("自店AI設定")).toBeNull();
});

it.each(["サロン","クレジット"])("admin confirms the amount and the specific store before a grant via %s",async tab=>{
  vi.spyOn(api,"listCreditAccounts").mockResolvedValue({accounts:[{salonId:"A",balance:120}]});
  vi.spyOn(api,"listCreditLedger").mockResolvedValue({entries:[]});
  const grant = vi.spyOn(api,"grantSalonCredit").mockResolvedValue({balance:1120,duplicate:false});
  mount("admin");
  fireEvent.click(screen.getByRole("tab",{name:tab}));
  if (tab === "サロン") fireEvent.click(screen.getByRole("button",{name:"登録済みサロン"}));
  const buttons=await screen.findAllByRole("button",{name:"クレジットを付与"});
  fireEvent.click(buttons[0]);
  const check=screen.getByText("付与内容を確認");
  expect((check as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByText("1,000円"));
  await waitFor(()=>expect((check as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(check);
  expect(screen.getByText("1,120円")).toBeTruthy();
  expect(grant).not.toHaveBeenCalled();
  const go=screen.getByText("1,000円分を付与する");
  fireEvent.click(go);
  fireEvent.click(go);
  await screen.findByText("1,000円分を付与しました。");
  expect(grant).toHaveBeenCalledTimes(1);
  expect(grant.mock.calls[0][0]).toMatchObject({salonId:"A",salonName:"店舗A",amountYen:1000,expectedBalance:120});
});
it("shop manager has no grant controls",async()=>{
  mount("manager");
  await screen.findByText("店舗キー設定");
  fireEvent.click(screen.getByRole("tab",{name:"クレジット"}));
  await screen.findByText("明細（新しい順）");
  expect(screen.queryByText("クレジットを付与")).toBeNull();
});

async function accountForm(rowIndex: number) {
  vi.spyOn(api,"listCreditAccounts").mockResolvedValue({accounts:[]});
  const ctx = mount("admin");
  fireEvent.click(screen.getByRole("tab",{name:"サロン"}));
  fireEvent.click(screen.getByRole("button",{name:"登録済みサロン"}));
  const rows = await screen.findAllByTestId("salon-row");
  fireEvent.click(within(rows[rowIndex]!).getByRole("button",{name:"アカウント発行"}));
  // jsdomのバージョンによってはshowModalが無く、dialogは非表示のまま。
  const form = within(ctx.container.querySelector("dialog")!);
  const fill = () => {
    fireEvent.change(form.getByLabelText("お名前"),{target:{value:"  テスト担当  "}});
    fireEvent.change(form.getByLabelText("ログイン用メールアドレス"),{target:{value:"Salon@Example.invalid"}});
  };
  return {...ctx, form, fill};
}

it("サロン一覧から選んだ店舗の責任者を確認後に一度だけ発行する", async () => {
  const create = vi.spyOn(api,"saveStaff").mockResolvedValue({uid:"new",created:true,mailSent:true});
  const {form,fill,staff} = await accountForm(1);
  expect(form.getByText("別の店舗")).toBeTruthy();
  const role = form.getByLabelText("役割") as HTMLSelectElement;
  expect(role.value).toBe("manager");
  expect(Array.from(role.options, o => o.value)).toEqual(["manager","staff"]);
  const check = form.getByText("発行内容を確認") as HTMLButtonElement;
  expect(check.disabled).toBe(true);
  fill();
  fireEvent.change(form.getByLabelText("ログイン用メールアドレス"),{target:{value:"bad@"}});
  expect(check.disabled).toBe(true);
  fill();
  fireEvent.click(check);
  expect(form.getByText("サロンの責任者")).toBeTruthy();
  expect(form.getByText("テスト担当")).toBeTruthy();
  expect(form.getByText("salon@example.invalid")).toBeTruthy();
  expect(create).not.toHaveBeenCalled();
  const send = form.getByText("発行して設定メールを送る");
  fireEvent.click(send);
  fireEvent.click(send);
  await form.findByText("パスワード設定メールを送りました。");
  expect(create).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledWith({displayName:"テスト担当",email:"salon@example.invalid",active:true,role:"manager",salonId:"B"});
  fireEvent.click(form.getByText("閉じる"));
  expect(screen.queryByText("アカウント発行完了")).toBeNull();
  staff.mockResolvedValue({staff:[{uid:"new",displayName:"テスト担当",email:"salon@example.invalid",role:"manager",salonId:"B",active:true}]});
  fireEvent.click(screen.getByRole("tab",{name:"スタッフ"}));
  expect((await screen.findByTestId("staff-row")).textContent).toContain("テスト担当");
});

it("スタッフを選んで発行し、送信だけ失敗した場合は同じアドレスへメールだけを再送する",async()=>{
  const create = vi.spyOn(api,"saveStaff").mockResolvedValue({uid:"new",created:true,mailSent:false});
  const mail = vi.spyOn(api,"sendStaffSetupMail").mockResolvedValue({mailSent:true});
  const {form,fill} = await accountForm(0);
  fill();
  fireEvent.change(form.getByLabelText("役割"), {target:{value:"staff"}});
  fireEvent.click(form.getByText("発行内容を確認"));
  fireEvent.click(form.getByText("発行して設定メールを送る"));
  const resend = await form.findByText("メールを送り直す");
  expect(form.getByText(/アカウントは発行済み/)).toBeTruthy();
  expect(create).toHaveBeenCalledWith(expect.objectContaining({salonId:"A",role:"staff"}));
  expect(mail).not.toHaveBeenCalled();
  fireEvent.click(resend);
  await form.findByText("パスワード設定メールを送りました。");
  expect(mail).toHaveBeenCalledWith({email:"salon@example.invalid"});
  expect(create).toHaveBeenCalledTimes(1);
  expect(form.queryByText("メールを送り直す")).toBeNull();
});

it("入力を戻してキャンセルし、別の店舗を開いたときに前の内容を引き継がない", async()=>{
  const create = vi.spyOn(api,"saveStaff");
  const {form,fill,container} = await accountForm(1);
  fill();
  fireEvent.click(form.getByText("発行内容を確認"));
  fireEvent.click(form.getByText("戻る"));
  expect((form.getByLabelText("お名前") as HTMLInputElement).value).toContain("テスト担当");
  fireEvent.click(form.getByText("キャンセル"));
  fireEvent.click(within(screen.getAllByTestId("salon-row")[0]!).getByText("アカウント発行"));
  const next = within(container.querySelector("dialog")!);
  expect(next.getByText("店舗A")).toBeTruthy();
  expect((next.getByLabelText("ログイン用メールアドレス") as HTMLInputElement).value).toBe("");
  expect(create).not.toHaveBeenCalled();
});

it("確認中に停止された店舗への発行は中止し、停止中の行に発行ボタンを出さない", async()=>{
  const create = vi.spyOn(api,"saveStaff");
  const {form,fill,salons} = await accountForm(0);
  fill();
  fireEvent.click(form.getByText("発行内容を確認"));
  salons.mockResolvedValue({salons:[{id:"A",name:"店舗A",active:false}]});
  fireEvent.click(form.getByText("発行して設定メールを送る"));
  await form.findByText(/サロンの登録状況が変わりました/);
  expect(create).not.toHaveBeenCalled();
  fireEvent.click(form.getByText("キャンセル"));
  await screen.findByText("（停止中）");
  expect(screen.queryByText("アカウント発行")).toBeNull();
});

it("登録済みのメールはエラーを示し再送しない", async()=>{
  vi.spyOn(api,"saveStaff").mockRejectedValue(new Error("このメールアドレスは、すでにスタッフとして登録されています。"));
  const mail = vi.spyOn(api,"sendStaffSetupMail");
  const {form,fill} = await accountForm(0);
  fill();
  fireEvent.click(form.getByText("発行内容を確認"));
  fireEvent.click(form.getByText("発行して設定メールを送る"));
  await form.findByText(/すでにスタッフとして登録されています/);
  expect(form.queryByText("アカウント発行完了")).toBeNull();
  expect(mail).not.toHaveBeenCalled();
});

function openSalonTab() {
  fireEvent.click(screen.getByRole("tab", {name:"サロン"}));
}
function expectOnlyRegistration() {
  expect(screen.getByRole("button", {name:"新規登録"}).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByLabelText("新しいサロンの名前")).toBeTruthy();
  expect(screen.queryByTestId("salon-row")).toBeNull();
  expect(screen.queryByTestId("unassigned-count")).toBeNull();
  expect(screen.queryByLabelText("入れるサロン")).toBeNull();
  expect(document.body.textContent).not.toMatch(/店舗A|別の店舗|通常残高|サロンに入っていない記録|クレジットを付与/);
}
it("新規登録を開くと店舗・スタッフ・残高・未所属の一覧を取得しない", () => {
  const balances = vi.spyOn(api,"listCreditAccounts");
  const records = vi.spyOn(api,"countUnassigned");
  const {salons, staff} = mount("admin");
  openSalonTab();
  expectOnlyRegistration();
  for (const query of [salons, staff, balances, records]) expect(query).not.toHaveBeenCalled();
});

it("登録済みの一覧や未所属の選択肢を見たあとも新規登録に店舗情報が残らない", async () => {
  const balances = vi.spyOn(api,"listCreditAccounts").mockResolvedValue({accounts:[{salonId:"A",balance:1000}]});
  const records = vi.spyOn(api,"countUnassigned").mockResolvedValue({customers:2,records:10});
  mount("admin");
  openSalonTab();
  fireEvent.click(screen.getByRole("button",{name:"登録済みサロン"}));
  expect(await screen.findAllByTestId("salon-row")).toHaveLength(2);
  await screen.findByText(/通常残高.*1,000円/);
  expect(balances).toHaveBeenCalled();
  expect(records).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("新しいサロンの名前")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"新規登録"}));
  expectOnlyRegistration();
  fireEvent.click(screen.getByRole("button",{name:"未所属の記録"}));
  await screen.findByTestId("unassigned-count");
  expect(screen.getByRole("option",{name:"店舗A"})).toBeTruthy();
  expect(screen.queryByTestId("salon-row")).toBeNull();
  expect(screen.queryByLabelText("新しいサロンの名前")).toBeNull();
  fireEvent.click(screen.getByRole("tab",{name:"お客様台帳"}));
  openSalonTab();
  expectOnlyRegistration();
});

it("新規登録から他店を出さずに今作った店舗だけにアカウントを発行する", async () => {
  const create = vi.spyOn(api,"saveSalon").mockResolvedValue({id:"new-id"});
  const issue = vi.spyOn(api,"saveStaff").mockResolvedValue({uid:"new-user",created:true,mailSent:true});
  const {salons,container} = mount("admin");
  openSalonTab();
  const input = screen.getByLabelText("新しいサロンの名前");
  const submit = screen.getByRole("button",{name:"サロンを登録する"}) as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  fireEvent.change(input,{target:{value:"  新しいお店  "}});
  fireEvent.click(submit);
  fireEvent.click(submit);
  await screen.findByText("サロンを登録しました。");
  expectOnlyRegistration();
  expect(create).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledWith({name:"新しいお店"});
  expect(salons).not.toHaveBeenCalled();
  expect(issue).not.toHaveBeenCalled();
  salons.mockResolvedValue({salons:[{id:"A",name:"店舗A",active:true},{id:"new-id",name:"新しいお店",active:true}]});
  fireEvent.click(screen.getByRole("button",{name:"続けてアカウントを発行"}));
  const form = within(container.querySelector("dialog")!);
  expect(form.getByText("新しいお店")).toBeTruthy();
  fireEvent.change(form.getByLabelText("お名前"),{target:{value:"新店担当"}});
  fireEvent.change(form.getByLabelText("ログイン用メールアドレス"),{target:{value:"welcome@example.invalid"}});
  fireEvent.click(form.getByText("発行内容を確認"));
  fireEvent.click(form.getByText("発行して設定メールを送る"));
  await form.findByText("アカウント発行完了");
  expect(issue).toHaveBeenCalledWith(expect.objectContaining({salonId:"new-id",role:"manager"}));
  fireEvent.click(form.getByText("閉じる"));
  expectOnlyRegistration();
  fireEvent.change(input,{target:{value:"次の店"}});
  expect(screen.queryByText("続けてアカウントを発行")).toBeNull();
  expect(screen.queryByText("新しいお店")).toBeNull();
});

it("登録エラーでも入力内容を残し、別店舗や発行ボタンを出さない", async () => {
  vi.spyOn(api,"saveSalon").mockRejectedValue(new Error("登録できませんでした。"));
  mount("admin");
  openSalonTab();
  const input = screen.getByLabelText("新しいサロンの名前") as HTMLInputElement;
  fireEvent.change(input,{target:{value:"テスト店"}});
  fireEvent.click(screen.getByRole("button",{name:"サロンを登録する"}));
  expect((await screen.findByRole("alert")).textContent).toContain("登録できませんでした。");
  expect(input.value).toBe("テスト店");
  expectOnlyRegistration();
  expect(screen.queryByText("続けてアカウントを発行")).toBeNull();
});
