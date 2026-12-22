// 操作ログ（だれが・いつ・何をしたか）の、画面での呼び方と分け方（2026-11-29、ユーザーの指示「管理ログのこせる？」）。
// 見られるのは管理者（全部）とサロンの責任者（自分のサロンのログだけ）。

import type { AuditAction, AuditTargetType } from "./types/models";

export interface AuditLogRecord {
  id: string;
  at: string;
  actorUid: string;
  actorName: string | null;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  patientId: string | null;
  detail: unknown;
}

export type AuditCategory = "view" | "change" | "delete" | "login" | "admin";

export const AUDIT_LABEL: Record<AuditAction, string> = {
  "auth.login": "ログイン",
  "customer.view": "お客様の画面を開いた",
  "customer.create": "お客様を登録した",
  "customer.update": "お客様の情報を変えた",
  "customer.consent": "お客様の同意を記録した",
  "customer.memoAdd": "メモを残した",
  "customer.memoDelete": "メモを消した",
  "report.deliver": "レポートのお渡しを記録した",
  "report.deliveryDelete": "お渡しの記録を消した",
  "report.view": "血管のレポートを開いた",
  "siteExam.view": "肌・頭皮のレポートを開いた",
  "observation.create": "血管の観察を保存した",
  "observation.update": "血管の観察を変えた",
  "observation.finalize": "血管の観察を確定した",
  "observation.delete": "血管の観察を削除した",
  "report.finalize": "レポートを確定した",
  "siteExam.create": "肌・頭皮の記録を保存した",
  "export.csv": "研究用のCSVを書き出した",
  "staff.create": "スタッフを登録した",
  "staff.update": "スタッフの登録を変えた",
  "customer.share": "ほかのサロンと共有した",
  "salon.assignUnassigned": "記録をサロンに入れた",
  "salon.creditGrant": "クレジットを付与した",
  "salon.aiKey": "AIのキーを登録した",
  "salon.aiSettings": "AIの設定を変えた",
  "salon.aiKeyRemove": "AIのキーを消した",
  "claim.issue": "受け取りQRを発行した",
  "claim.revoke": "受け取りQRを取り消した",
  "claim.consume": "受け取りQRが使われた",
};

export const AUDIT_CATEGORY: Record<AuditAction, AuditCategory> = {
  "auth.login": "login",
  "customer.view": "view",
  "report.view": "view",
  "siteExam.view": "view",
  "customer.create": "change",
  "customer.update": "change",
  "customer.consent": "change",
  "customer.memoAdd": "change",
  "observation.create": "change",
  "observation.update": "change",
  "observation.finalize": "change",
  "report.finalize": "change",
  "siteExam.create": "change",
  "customer.memoDelete": "delete",
  "report.deliveryDelete": "delete",
  "report.deliver": "change",
  "observation.delete": "delete",
  "export.csv": "admin",
  "staff.create": "admin",
  "staff.update": "admin",
  "customer.share": "admin",
  "salon.assignUnassigned": "admin",
  "salon.creditGrant": "admin",
  "salon.aiKey": "admin",
  "salon.aiSettings": "admin",
  "salon.aiKeyRemove": "admin",
  "claim.issue": "change",
  "claim.revoke": "change",
  "claim.consume": "change",
};

export const CATEGORY_LABEL: Record<AuditCategory, string> = {
  view: "見た",
  change: "登録・変更",
  delete: "削除",
  login: "ログイン",
  admin: "管理・書き出し",
};

/** 知らない操作名（新しい版のログなど）も、そのまま出す。 */
export function auditLabel(action: string): string {
  return (AUDIT_LABEL as Record<string, string>)[action] ?? action;
}

export function auditCategory(action: string): AuditCategory {
  return (AUDIT_CATEGORY as Record<string, AuditCategory>)[action] ?? "change";
}

/** CSVの1行（Excelで開けるよう、ダブルクォートで囲む）。 */
function cell(v: string): string {
  return `"${v.replace(/"/g, '""')}"`;
}

/** 操作ログをCSVにする。お客様の名前は入れない（顧客IDだけ）。 */
export function auditCsv(logs: AuditLogRecord[]): string {
  const head = ["日時", "スタッフ", "スタッフID", "操作", "対象の種類", "対象ID", "お客様ID"];
  const rows = logs.map((l) => [
    l.at ? new Date(l.at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" }) : "",
    l.actorName ?? "",
    l.actorUid,
    auditLabel(l.action),
    l.targetType,
    l.targetId,
    l.patientId ?? "",
  ]);
  return "﻿" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}
