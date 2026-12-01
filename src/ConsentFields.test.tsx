// @vitest-environment jsdom
// 同意の記録欄の動作テスト（実際に描画して操作する）。
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConsentFields } from "./ConsentFields";
import { ALL_GRANTED_CONSENT, UNCONFIRMED_CONSENT, type ConsentState } from "./consent";
import type { CustomerRecord } from "./customer";

const saveCustomerConsent = vi.fn(async () => ({}));
vi.mock("./api", () => ({
  api: { saveCustomerConsent: (...a: unknown[]) => saveCustomerConsent(...(a as [])) },
  describeFirebaseError: (e: unknown) => String(e),
}));

afterEach(() => {
  cleanup();
  saveCustomerConsent.mockClear();
});

function Harness({
  onState,
  customer = null,
  initial = UNCONFIRMED_CONSENT,
}: {
  onState: (s: ConsentState) => void;
  customer?: CustomerRecord | null;
  initial?: ConsentState;
}) {
  const [value, setValue] = useState<ConsentState>(initial);
  return (
    <ConsentFields
      customer={customer}
      value={value}
      onChange={(next) => {
        setValue(next);
        onState(next);
      }}
    />
  );
}

function group(legend: string): HTMLElement {
  const el = screen.getByText(legend).closest("fieldset");
  if (!el) throw new Error(`fieldset not found: ${legend}`);
  return el as HTMLElement;
}

function pick(legend: string, label: string) {
  const radios = Array.from(group(legend).querySelectorAll("label"));
  const target = radios.find((l) => l.textContent?.trim() === label);
  if (!target) throw new Error(`option not found: ${label}`);
  fireEvent.click(target.querySelector("input") as HTMLInputElement);
}

const AI = "A. AIによる解析のために、画像と所見を送ることへの同意";
const CASE = "B. 事例として紹介することへの同意";
const RESEARCH = "C. 将来、研究に利用することへの同意";

describe("ConsentFields", () => {
  it("最初はどれも未確認で、範囲の欄は出ない", () => {
    render(<Harness onState={() => {}} />);
    const checked = (legend: string) =>
      (group(legend).querySelector("input:checked")?.closest("label")?.textContent ?? "").trim();
    expect(checked(AI)).toBe("未確認");
    expect(checked(CASE)).toBe("未確認");
    expect(checked(RESEARCH)).toBe("未確認");
    expect(screen.getByRole("status").textContent).toBe("まだ確認していません");
    expect(screen.queryByText("紹介してよい範囲")).toBeNull();
  });

  it("事例に同意ありを選ぶと範囲の欄が出て、既定は施設内のみ", () => {
    let last: ConsentState = UNCONFIRMED_CONSENT;
    render(<Harness onState={(s) => (last = s)} />);
    pick(CASE, "同意あり");
    expect(screen.getByText("紹介してよい範囲")).toBeTruthy();
    expect(last).toEqual({
      aiAnalysis: "unconfirmed",
      method: "staff",
      caseUse: "granted",
      caseScope: "internal",
      futureResearch: "unconfirmed",
    });
    pick("紹介してよい範囲", "お名前を外して施設外でも紹介可");
    expect(last.caseScope).toBe("anonymous");
  });

  it("同意なしに戻すと範囲は消え、保存値も null になる", () => {
    let last: ConsentState = UNCONFIRMED_CONSENT;
    render(<Harness onState={(s) => (last = s)} />);
    pick(CASE, "同意あり");
    pick("紹介してよい範囲", "お名前を外して施設外でも紹介可");
    pick(CASE, "同意なし");
    expect(screen.queryByText("紹介してよい範囲")).toBeNull();
    expect(last).toMatchObject({ caseUse: "declined", caseScope: null, futureResearch: "unconfirmed" });
  });

  it("研究利用の同意は事例の同意と独立して記録される", () => {
    let last: ConsentState = UNCONFIRMED_CONSENT;
    render(<Harness onState={(s) => (last = s)} />);
    pick(RESEARCH, "同意あり");
    expect(last).toMatchObject({ caseUse: "unconfirmed", caseScope: null, futureResearch: "granted" });
  });

  it("AIによる解析への同意は、ほかの2つと独立して記録される", () => {
    let last: ConsentState = UNCONFIRMED_CONSENT;
    render(<Harness onState={(s) => (last = s)} />);
    pick(AI, "同意あり");
    expect(last).toMatchObject({ aiAnalysis: "granted", caseUse: "unconfirmed", futureResearch: "unconfirmed" });
  });
});

describe("説明を画面に出して同意をもらう（ボタン1つ）", () => {
  const open = () => fireEvent.click(screen.getByRole("button", { name: "説明を画面に出して、同意をもらう" }));
  const agree = () => fireEvent.click(screen.getByRole("button", { name: "同意する" }));

  it("説明の本文と、3つの項目の説明が出る", () => {
    render(<Harness onState={() => {}} />);
    open();
    const dialog = screen.getByRole("dialog", { name: "説明と同意の確認" });
    expect(dialog.textContent).toContain("病気の診断や治療を行うものではありません");
    expect(dialog.textContent).toContain("お名前、生年月日、会員番号は送りません");
    expect(dialog.textContent).toContain("同意されなくても、観察とレポートは同じように受けられます");
    expect(dialog.textContent).toContain("A. AIによる解析のために、画像と所見を送ること");
    expect(dialog.textContent).toContain("B. 事例として紹介すること");
    expect(dialog.textContent).toContain("C. 将来の研究に使うこと");
    // 未記入の欄を示す記号（【　】）を、お客様に見せる文面に残さない。
    expect(dialog.textContent).not.toMatch(/【|】/);
    // 項目ごとの選択肢は出さない（ボタン1つ）。
    expect(within(dialog).queryByRole("button", { name: "同意しません" })).toBeNull();
  });

  it("「同意する」1回で、3つすべてに同意（事例は施設の中だけ）として記録される", () => {
    let last: ConsentState = UNCONFIRMED_CONSENT;
    render(<Harness onState={(s) => (last = s)} />);
    open();
    agree();
    expect(last).toEqual(ALL_GRANTED_CONSENT);
    expect(last).toEqual({
      aiAnalysis: "granted",
      method: "screen",
      caseUse: "granted",
      caseScope: "internal",
      futureResearch: "granted",
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("同意をいただきました（画面で確認）");
  });

  it("記録せずに閉じると、何も変わらない", () => {
    let calls = 0;
    render(<Harness onState={() => calls++} />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    expect(calls).toBe(0);
    expect(screen.getByRole("status").textContent).toBe("まだ確認していません");
  });

  it("同意のあとにスタッフが項目を直すと、「スタッフが入力」の記録になる", () => {
    let last: ConsentState = UNCONFIRMED_CONSENT;
    render(<Harness onState={(s) => (last = s)} />);
    open();
    agree();
    pick(AI, "同意なし");
    expect(last).toMatchObject({ aiAnalysis: "declined", method: "staff" });
  });
});

describe("同じお客様には、2回目から同意の画面を出さない", () => {
  const base: CustomerRecord = {
    id: "p-9",
    displayName: "試し 花子",
    nameKana: null,
    birthDate: "1980-01-01",
    sex: null,
    memberNumber: null,
    localCode: null,
    note: null,
    phone: null,
    email: null,
    postalCode: null,
    address: null,
    memos: [],
    deliveries: [],
  };

  it("前にいただいた同意があるお客様は、その同意をそのまま使う", () => {
    let last: ConsentState = UNCONFIRMED_CONSENT;
    const customer = {
      ...base,
      consent: { state: ALL_GRANTED_CONSENT, at: "2026-11-30T03:00:00.000Z", version: "draft-2026-12-01b", byName: "佐藤" },
    };
    render(<Harness customer={customer} onState={(s) => (last = s)} />);
    expect(last).toEqual(ALL_GRANTED_CONSENT);
    expect(screen.getByRole("status").textContent).toBe("前回（2026/11/30）いただいた同意を使います");
    expect(screen.queryByRole("button", { name: "説明を画面に出して、同意をもらう" })).toBeNull();
    expect(saveCustomerConsent).not.toHaveBeenCalled();
  });

  it("はじめてのお客様は、同意をいただくとお客様の記録にも残す", () => {
    render(<Harness customer={base} onState={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "説明を画面に出して、同意をもらう" }));
    fireEvent.click(screen.getByRole("button", { name: "同意する" }));
    expect(saveCustomerConsent).toHaveBeenCalledWith({ customerId: "p-9", consent: ALL_GRANTED_CONSENT });
  });

  it("保存済みの観察を開いたときは、その回の同意を顧客の最新で上書きしない", () => {
    let calls = 0;
    const older: ConsentState = { ...ALL_GRANTED_CONSENT, futureResearch: "declined" };
    const customer = { ...base, consent: { state: ALL_GRANTED_CONSENT, at: null, version: null, byName: null } };
    render(<Harness customer={customer} initial={older} onState={() => calls++} />);
    expect(calls).toBe(0);
    expect(screen.getByRole("status").textContent).toContain("同意いただけなかった項目があります");
  });
});
