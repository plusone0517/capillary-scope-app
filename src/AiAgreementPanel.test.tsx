// @vitest-environment jsdom
// AIの当たり具合の画面を、確認用のデータで描画して確かめる。
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./api", () => import("./preview/mockApi"));

import { AiAgreementPanel } from "./AiAgreementPanel";

afterEach(cleanup);

describe("AIの当たり具合", () => {
  it("版ごとに、新しい版を先に並べる", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AiAgreementPanel />
      </QueryClientProvider>,
    );
    const rows = await screen.findAllByTestId("agreement-capillary", undefined, { timeout: 3000 });
    expect(rows[0]!.textContent).toContain("capillary-2026-12-12a");
    expect(rows.at(-1)!.textContent).toContain("前の版");
    expect(screen.getAllByTestId("agreement-site").length).toBeGreaterThan(0);
  });
});
