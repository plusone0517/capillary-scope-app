// @vitest-environment jsdom
// 経過（経時観察）の画面を、確認用のデータで描画して確かめる。
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./api", () => import("./preview/mockApi"));

import { ProgressView } from "./ProgressView";
import type { ObservationListItem } from "./api";

afterEach(cleanup);

const obs = (id: string, observedAt: string, patternCodes: string[], densityPerMm: number | null): ObservationListItem => ({
  id, patientId: "p-1", memberNumber: null, subjectName: "", subjectId: null, observedAt, finger: "left_ring",
  status: "final", hasClinicalFlag: false, patternCount: patternCodes.length, densityPerMm, patternCodes,
  primaryImageUrl: null, hasVideo: false, flowSpeedMmPerSec: null, trialName: null,
});

describe("経過", () => {
  it("血管の形の出方を回ごとに並べ、肌の評価の並びに切り替えられる", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProgressView
          customerId="p-1"
          observations={[obs("o2", "2026-12-01T01:00:00Z", ["normal", "giant"], 8), obs("o1", "2026-11-01T01:00:00Z", ["normal"], 7)]}
          onOpenReport={() => {}}
        />
      </QueryClientProvider>,
    );
    const table = screen.getByTestId("progress-patterns");
    expect(table.textContent).toContain("26/11/1");
    expect(table.textContent).toContain("26/12/1");
    fireEvent.click(await screen.findByRole("tab", { name: "肌" }, { timeout: 3000 }));
    const site = await screen.findByTestId("progress-site");
    expect(site.textContent).toContain("変化");
    expect(site.textContent).toContain("キメ");
  });
});
