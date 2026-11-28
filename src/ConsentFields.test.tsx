// @vitest-environment jsdom
// 同意の記録欄の動作テスト（実際に描画して操作する）。
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { ConsentFields } from "./ConsentFields";
import { UNCONFIRMED_CONSENT, type ConsentState } from "./consent";

afterEach(cleanup);

function Harness({ onState }: { onState: (s: ConsentState) => void }) {
  const [value, setValue] = useState<ConsentState>(UNCONFIRMED_CONSENT);
  return (
    <ConsentFields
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

describe("説明を画面に出して確認する", () => {
  const open = () => fireEvent.click(screen.getByRole("button", { name: "説明を画面に出して、同意を確認する" }));
  const inDialog = () => within(screen.getByRole("dialog", { name: "説明と同意の確認" }));
  const choose = (groupName: RegExp, label: string | RegExp) => {
    const g = inDialog().getByRole("group", { name: groupName });
    const b = Array.from(g.querySelectorAll("button")).find((x) =>
      typeof label === "string" ? x.textContent === label : label.test(x.textContent ?? ""),
    );
    if (!b) throw new Error(`choice not found: ${label}`);
    fireEvent.click(b);
  };

  it("説明の本文と、3つの項目が出る", () => {
    render(<Harness onState={() => {}} />);
    open();
    const dialog = screen.getByRole("dialog", { name: "説明と同意の確認" });
    expect(dialog.textContent).toContain("病気の診断や治療を行うものではありません");
    expect(dialog.textContent).toContain("お名前、生年月日、会員番号は送りません");
    expect(dialog.textContent).toContain("同意されなくても、観察とレポートは同じように受けられます");
    // 未記入の欄を示す記号（【　】）を、お客様に見せる文面に残さない。
    expect(dialog.textContent).not.toMatch(/【|】/);
    expect(inDialog().getByRole("group", { name: /^A\. / })).toBeTruthy();
    expect(inDialog().getByRole("group", { name: /^B\. / })).toBeTruthy();
    expect(inDialog().getByRole("group", { name: /^C\. / })).toBeTruthy();
  });

  it("3つすべてを選ぶまで記録できない。選ぶと「画面で確認済み」として記録される", () => {
    let last: ConsentState = UNCONFIRMED_CONSENT;
    render(<Harness onState={(s) => (last = s)} />);
    open();
    const record = () => screen.getByRole("button", { name: "この内容で記録する" }) as HTMLButtonElement;
    expect(record().disabled).toBe(true);
    choose(/^A\. /, "同意します");
    choose(/^B\. /, /^お名前など個人が分かる情報を外して/);
    expect(record().disabled).toBe(true);
    choose(/^C\. /, "同意しません");
    expect(record().disabled).toBe(false);
    fireEvent.click(record());
    expect(last).toEqual({
      aiAnalysis: "granted",
      method: "screen",
      caseUse: "granted",
      caseScope: "anonymous",
      futureResearch: "declined",
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("画面で確認済み");
  });

  it("記録せずに閉じると、何も変わらない", () => {
    let calls = 0;
    render(<Harness onState={() => calls++} />);
    open();
    choose(/^A\. /, "同意します");
    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    expect(calls).toBe(0);
    expect(screen.getByRole("status").textContent).toBe("まだ確認していません");
  });

  it("画面で確認したあとにスタッフが直すと、「スタッフが入力」の記録になる", () => {
    let last: ConsentState = UNCONFIRMED_CONSENT;
    render(<Harness onState={(s) => (last = s)} />);
    open();
    choose(/^A\. /, "同意します");
    choose(/^B\. /, "同意しません");
    choose(/^C\. /, "同意します");
    fireEvent.click(screen.getByRole("button", { name: "この内容で記録する" }));
    expect(last.method).toBe("screen");
    pick(AI, "同意なし");
    expect(last).toMatchObject({ aiAnalysis: "declined", method: "staff" });
  });
});
