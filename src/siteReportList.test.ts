import { describe, expect, it } from "vitest";
import type { SiteExamRecord } from "./api";
import type { CustomerRecord } from "./customer";
import { pickSiteListCustomers, siteReportRows } from "./siteReportList";
import type { CustomerVisitSummary } from "./visits";

const customer = (id: string, displayName: string): CustomerRecord =>
  ({ id, displayName }) as CustomerRecord;

const visits = (
  lastVisit: string,
  counts: Partial<CustomerVisitSummary["counts"]>,
): CustomerVisitSummary => ({
  visitCount: 1,
  firstVisit: lastVisit,
  lastVisit,
  counts: { capillary: 0, skin: 0, scalp: 0, ...counts },
});

const exam = (id: string, customerId: string, observedAt: string): SiteExamRecord =>
  ({ id, customerId, target: "skin", observedAt, sites: [] }) as unknown as SiteExamRecord;

describe("肌・頭皮の一覧で記録を集めるお客様", () => {
  it("その対象の記録がある方だけを、最後の来店が新しい順に返す", () => {
    const customers = [customer("p-1", "山田 花子"), customer("p-2", "佐藤 一郎"), customer("p-3", "鈴木 美咲")];
    const summary = {
      "p-1": visits("2026-10-20", { skin: 2 }),
      "p-2": visits("2026-12-01", { scalp: 1 }),
      "p-3": visits("2026-11-15", { skin: 1 }),
    };
    expect(pickSiteListCustomers(customers, summary, "skin").map((c) => c.id)).toEqual(["p-3", "p-1"]);
    expect(pickSiteListCustomers(customers, summary, "scalp").map((c) => c.id)).toEqual(["p-2"]);
  });

  it("来店のまとめに無い方は出さず、上限で切る", () => {
    const customers = [customer("p-1", "山田 花子"), customer("p-2", "佐藤 一郎"), customer("p-3", "鈴木 美咲")];
    const summary = {
      "p-1": visits("2026-10-20", { skin: 1 }),
      "p-2": visits("2026-12-01", { skin: 1 }),
    };
    expect(pickSiteListCustomers(customers, summary, "skin", 1).map((c) => c.id)).toEqual(["p-2"]);
  });
});

describe("肌・頭皮の一覧の並び", () => {
  it("お客様ごとに集めた記録を、観察日時が新しい順に並べる", () => {
    const a = customer("p-1", "山田 花子");
    const b = customer("p-2", "佐藤 一郎");
    const rows = siteReportRows([
      { customer: a, exams: [exam("s-1", "p-1", "2026-10-20T10:00:00.000Z"), exam("s-2", "p-1", "2026-09-15T10:00:00.000Z")] },
      { customer: b, exams: [exam("s-3", "p-2", "2026-11-01T10:00:00.000Z")] },
    ]);
    expect(rows.map((r) => r.exam.id)).toEqual(["s-3", "s-1", "s-2"]);
    expect(rows[0]?.customer.displayName).toBe("佐藤 一郎");
  });
});
