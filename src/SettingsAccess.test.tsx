// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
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
  expect(screen.getAllByRole("tab").map(e=>e.textContent)).toEqual(["自店AI設定","自店スタッフ","クレジット"]);
  fireEvent.click(screen.getByText("自店スタッフ"));
  await screen.findByText("店員A");
  expect(container.textContent).not.toMatch(/本部|店員B|別の店舗|管理者|自社AI設定|操作ログ|お客様台帳/);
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
