// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setAccess } from "./access";
import type { StaffRole } from "./types/models";
import { makeDemoClient } from "./aiSettingsDemo";
import { AiSettingsPanel } from "./AiSettings";
import { api } from "./api";

vi.mock("./api", () => ({
  api: { getSalonAi: vi.fn(), saveSalonAi: vi.fn(), removeSalonAiKey: vi.fn(), listSalonAiModels: vi.fn() },
  describeFirebaseError: () => "設定エラー",
}));
vi.mock("./ProMode", () => ({
  AI_PROVIDER_LABEL: { openai: "OpenAI", gemini: "Gemini", anthropic: "Claude" },
}));

function mount(role: StaffRole, salonId: string | null = null) {
  setAccess({ role, salonId });
  const client = new QueryClient({defaultOptions: { queries: { retry: false } }});
  return render(<QueryClientProvider client={client}><AiSettingsPanel salons={[]} onRegister={()=>{}} /></QueryClientProvider>);
}
afterEach(() => {
  cleanup();
  setAccess({role:"staff",salonId:null});
  vi.clearAllMocks();
});

it("staff have no key settings", () => {
  const {container}=mount("staff","A");
  expect(container.textContent).toBe("");
  expect(api.getSalonAi).not.toHaveBeenCalled();
});

if (import.meta.env.VITE_APP_STAGE === "dev") {
  it("offers a local demo with separate settings and no real API calls",async()=>{
    mount("admin");
    const click = (name: string) => fireEvent.click(screen.getByRole("button",{name}));
    expect(await screen.findByText("メディプロ専用のAI設定")).toBeTruthy();
    await screen.findByText("見本キーを入れる");
    expect((screen.getByLabelText("キーを貼る") as HTMLInputElement).readOnly).toBe(true);
    click("見本キーを入れる");
    click("キーを確かめて保存する");
    await screen.findByTestId("ai-key-info");
    click("接続テスト");
    await screen.findByText(/見本での接続確認/);
    click("サロン責任者");
    await screen.findByText(/店舗キー未登録/);
    expect(screen.queryByTestId("ai-key-info")).toBeNull();
    click("一般スタッフ");
    expect(screen.queryByText("キーを貼る")).toBeNull();
    click("メディプロ");
    await screen.findByTestId("ai-key-info");
    for (const fn of [api.getSalonAi,api.saveSalonAi,api.listSalonAiModels,api.removeSalonAiKey])
      expect(fn).not.toHaveBeenCalled();
  });
} else {
  it("admin with no salons can enter company settings", async()=>{
    vi.mocked(api.getSalonAi).mockImplementation(makeDemoClient().getSalonAi);
    mount("admin");
    await screen.findByText("キーを貼る");
    expect(api.getSalonAi).toHaveBeenCalledWith({scope:"company"});
    expect(screen.getByRole("button",{name:"サロンを登録する"})).toBeTruthy();
  });
  it("manager can only access the assigned salon",async()=>{
    vi.mocked(api.getSalonAi).mockImplementation(makeDemoClient().getSalonAi);
    mount("manager","A");
    await waitFor(()=>expect(api.getSalonAi).toHaveBeenCalledWith({scope:"salon",salonId:"A"}));
    expect(screen.queryByText("サロンを登録する")).toBeNull();
  });
}
