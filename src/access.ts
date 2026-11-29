// ログイン中のスタッフが、どの記録を見られるか（サロンごとの分け方）。
//
// 役割（2026-11-29、ユーザー決定）:
//   admin   … メディプロ（管理者）。すべてのサロンの記録を見られる。サロンとスタッフを登録する。
//   manager … サロンの責任者。自分のサロンの記録を見られる。自分のサロンのスタッフを登録する。
//   staff   … サロンのスタッフ。自分のサロンの記録を見られる。
// 記録（顧客・観察・レポート）は、見てよいサロンの一覧 salonIds を持つ。
// 同じお客様が別のサロンにも通うときは、お客様の同意を得て、そのサロンを salonIds に足す（Functions が行う）。
// ここでの絞り込みは画面のためのもので、守りの本体は Firestore と Storage のルール。

import type { StaffRole } from "./types/models";

export type Access = { role: StaffRole; salonId: string | null; name?: string };

let current: Access = { role: "staff", salonId: null };

export function setAccess(access: Access): void {
  current = access;
}

export function getAccess(): Access {
  return current;
}

export const isAdminAccess = (a: Access = current): boolean => a.role === "admin";
export const canManageStaff = (a: Access = current): boolean => a.role === "admin" || a.role === "manager";

/** 新しく作る顧客に付ける salonIds（自分のサロン。サロンに入っていない管理者は空）。 */
export function ownSalonIds(a: Access = current): string[] {
  return a.salonId ? [a.salonId] : [];
}

/** 役割の、画面での呼び方。 */
export const ROLE_LABEL: Record<StaffRole, string> = {
  admin: "管理者（メディプロ）",
  manager: "サロンの責任者",
  staff: "スタッフ",
};

/** その役割の人が、登録・変更できる役割。 */
export function assignableRoles(a: Access = current): StaffRole[] {
  if (a.role === "admin") return ["staff", "manager", "admin"];
  if (a.role === "manager") return ["staff"];
  return [];
}
