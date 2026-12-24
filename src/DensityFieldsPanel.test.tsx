// @vitest-environment jsdom
// 画像（視野）ごとに数えて平均する欄のテスト（実際に描画して確かめる）。
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { buildMeasurement, type DensityMeasurement } from "./densityCount";
import { DensityFieldsPanel, type FieldImage } from "./DensityFieldsPanel";
import type { FieldCounts } from "./densityFields";

afterEach(cleanup);

function counted(count: number): DensityMeasurement {
  return buildMeasurement({
    points: Array.from({ length: count }, (_, i) => ({ x: 500 + i * 60, y: 300 })),
    line: { start: { x: 433, y: 280 }, end: { x: 1167, y: 280 } },
    umPerPx: 1000 / 734,
    imageWidthPx: 1600,
    imageHeightPx: 900,
  })!;
}

const two: FieldImage[] = [
  { key: "a", url: "blob:a", isPrimary: true },
  { key: "b", url: "blob:b" },
];

function Harness({ images, initial }: { images: FieldImage[]; initial: FieldCounts }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <DensityFieldsPanel images={images} value={value} onChange={setValue} />
      <output data-testid="keys">{Object.keys(value).join(",")}</output>
    </>
  );
}

const summary = () => screen.getByTestId("field-summary").textContent ?? "";

describe("DensityFieldsPanel", () => {
  it("代表写真だけで全ての番号を確認し、不鮮明な血管を割合から外す",()=>{
    const {container}=render(<Harness images={two} initial={{
      a:{status:"counted",measurement:counted(3)}, b:{status:"counted",measurement:counted(3)}}}/>);
    const dialog=container.querySelector("dialog")!;
    dialog.showModal=()=>dialog.setAttribute("open","");
    dialog.close=()=>dialog.removeAttribute("open");
    fireEvent.click(screen.getByRole("button",{name:"血管の形を１本ずつ確認"}));
    const apply=screen.getByRole("button",{name:"所見に反映"}) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    fireEvent.click(screen.getAllByRole("button",{name:"次回も見比べる"})[0]);
    fireEvent.click(screen.getAllByRole("button",{name:"よく見る形"})[1]);
    expect(apply.disabled).toBe(true);
    fireEvent.click(screen.getAllByRole("button",{name:"形が不鮮明"})[2]);
    expect(apply.disabled).toBe(false);
    fireEvent.click(apply);
    expect(screen.getByText(/次回も見比べる形\s*2本中1本（50％）/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"１本ずつの記録を確認"}));
    fireEvent.click(screen.getByRole("button",{name:"１本ずつの記録だけを外す"}));
    expect(screen.getByRole("button",{name:"血管の形を１本ずつ確認"})).toBeTruthy();
  });
  it("画像が無ければ、数えられないことを伝える", () => {
    render(<Harness images={[]} initial={{}} />);
    expect(screen.getByText("画像を入れると数えられます。")).toBeTruthy();
  });

  it("2視野を数えると、平均とそれぞれの値を出す", () => {
    render(
      <Harness
        images={two}
        initial={{
          a: { status: "counted", measurement: counted(7) },
          b: { status: "counted", measurement: counted(8) },
        }}
      />,
    );
    expect(summary()).toContain("7.5 本/mm");
    expect(summary()).toContain("2視野の平均：7、8");
    expect(screen.getAllByTestId("field-row")[0].textContent).toContain("画像1（代表）");
    expect(screen.getAllByTestId("field-row")[1].textContent).toContain("8 本/mm");
  });

  it("1視野だけのときは、もう1枚数えるよう案内する", () => {
    render(<Harness images={two} initial={{ a: { status: "counted", measurement: counted(7) } }} />);
    expect(summary()).toContain("（1視野）");
    expect(summary()).toContain("もう1枚も数えると、2か所の平均になります");
    cleanup();
    render(
      <Harness images={[two[0]]} initial={{ a: { status: "counted", measurement: counted(7) } }} />,
    );
    expect(summary()).toContain("となりをもう1枚撮って数えると");
  });

  it("「評価できない」にした画像は平均に入れず、取り消すと元に戻る", () => {
    render(
      <Harness
        images={two}
        initial={{
          a: { status: "counted", measurement: counted(7) },
          b: { status: "counted", measurement: counted(9) },
        }}
      />,
    );
    expect(summary()).toContain("8 本/mm");
    fireEvent.click(screen.getByRole("button", { name: "画像2を「評価できない」にする" }));
    expect(summary()).toContain("7 本/mm");
    expect(summary()).toContain("（1視野）");
    const row = screen.getAllByTestId("field-row")[1];
    expect(row.textContent).toContain("評価できない（数えない）");
    // 評価できないとした画像には「数える」を出さない（先に取り消す）。
    expect(screen.queryByRole("button", { name: /画像2の本数を/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "画像2の「評価できない」を取り消す" }));
    expect(screen.getAllByTestId("field-row")[1].textContent).toContain("まだ数えていません");
    expect(screen.getByRole("button", { name: "画像2の本数を数える" })).toBeTruthy();
  });

  it("画像を消すと、その画像の記録も外れて、平均が変わる", () => {
    const initial: FieldCounts = {
      a: { status: "counted", measurement: counted(7) },
      b: { status: "counted", measurement: counted(9) },
    };
    const { rerender } = render(<Harness images={two} initial={initial} />);
    expect(summary()).toContain("8 本/mm");
    rerender(<Harness images={[two[0]]} initial={initial} />);
    expect(summary()).toContain("7 本/mm");
    expect(screen.getByTestId("keys").textContent).toBe("a");
  });
});
