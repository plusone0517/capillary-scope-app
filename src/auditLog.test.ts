import { describe, expect, it } from "vitest";
import { AUDIT_CATEGORY, AUDIT_LABEL, auditCsv, auditLabel } from "./auditLog";

describe("操作ログ", () => {
  it("どの操作にも呼び方と分け方がある", () => {
    expect(Object.keys(AUDIT_LABEL).sort()).toEqual(Object.keys(AUDIT_CATEGORY).sort());
    expect(auditLabel("customer.view")).toBe("お客様の画面を開いた");
    expect(auditLabel("unknown.action")).toBe("unknown.action");
  });
  it("CSVにはお客様の名前を入れず、Excelで開ける形にする", () => {
    const csv = auditCsv([
      { id: "1", at: "2026-11-29T15:00:00.000Z", actorUid: "u1", actorName: "佐藤 \"美咲\"", action: "customer.view", targetType: "patient", targetId: "p-1", patientId: "p-1", detail: null },
    ]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain('"佐藤 ""美咲"""');
    expect(csv).toContain('"お客様の画面を開いた"');
    expect(csv).toContain('"p-1"');
  });
});
