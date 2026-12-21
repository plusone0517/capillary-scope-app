// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ReportStep } from "./SiteReport";
import { skinItems } from "./examItems";
import { skinSites } from "./skinSites";

describe("肌のレポートの評価の根拠", () => {
  it("評価した項目だけ、根拠を出す", () => {
    const site = skinSites[0]!;
    render(
      <ReportStep
        kind="skin"
        sites={[site] as never}
        images={{ [site.id]: "data:image/png;base64,AA==" }}
        items={skinItems}
        grades={{ [site.id]: { pores: "d", dryness: "c" } }}
        observedAt="2026-12-12T01:00:00.000Z"
      />,
    );
    const lines = screen.getAllByTestId("grade-basis-line").map((el) => el.textContent ?? "");
    expect(lines.map((l) => l.split("：")[0])).toEqual(["毛穴の目立ち", "乾燥のサイン"]);
  });
});
