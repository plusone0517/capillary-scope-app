// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { HomePage } from "./pages/HomePage";

const mocks = vi.hoisted(() => ({ role:"staff", access:vi.fn(), logout:vi.fn() }));
vi.mock("./auth/AuthGate", () => ({
  useAuth: () => ({status:"ready", staff:{role:mocks.role, uid:"u", salonId:"s"}}),
  logout:mocks.logout,
}));
vi.mock("./api", () => ({api:{getMyAccess:mocks.access}}));
vi.mock("./ProMode", () => ({CreditReturnNotice:()=>null}));
vi.mock("./CapillaryApp", () => ({
  CapillaryApp: ({initialView,onHome}:{initialView:string;onHome:()=>void}) =>
    <nav><button onClick={onHome}>{initialView}</button></nav>
}));
afterEach(() => {cleanup();vi.restoreAllMocks();mocks.access.mockReset()});

it.each(["staff","manager"])("welcomes %s before mounting any staff screens",async role=>{
  mocks.role=role;
  mocks.access.mockResolvedValue({role,salonId:"s",salonName:"テスト店"});
  vi.spyOn(window,"scrollTo").mockImplementation(()=>{});
  render(<HomePage/>);
  expect(await screen.findByText("こちらはテスト店専用の測定ソフトです。")).toBeTruthy();
  expect(screen.getByRole("heading").textContent).toBe("テスト店様、こんにちは。");
  expect(screen.queryByRole("navigation")).toBeNull();
  fireEvent.click(screen.getByText("測定開始"));
  expect(screen.queryByRole("heading")).toBeNull();
  fireEvent.click(screen.getByText("new"));
  expect(screen.getByRole("heading").textContent).toBe("テスト店様、こんにちは。");
  expect(screen.queryByRole("navigation")).toBeNull();
});
it("keeps the admin list and ignores any assigned salon",()=>{
  mocks.role="admin";
  render(<HomePage/>);
  expect(screen.getByText("list")).toBeTruthy();
  expect(mocks.access).not.toHaveBeenCalled();
});
it("allows immediate start while the name is pending",()=>{
  mocks.role="staff";
  mocks.access.mockReturnValue(new Promise(()=>{}));
  render(<HomePage/>);
  expect(screen.getByRole("heading").textContent).toBe("こんにちは。");
  fireEvent.click(screen.getByText("測定開始"));
  expect(screen.getByText("new")).toBeTruthy();
});
