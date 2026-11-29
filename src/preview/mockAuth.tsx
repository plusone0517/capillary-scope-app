// 確認用プレビュー専用の認証スタブ。本番ビルドには含まれない
// （vite.preview.config.ts のときだけ auth/AuthGate の代わりに読み込まれる）。
import type { ReactNode } from "react";
import { setAccess } from "../access";
import type { Staff } from "../types/models";

// 確認用：URL に ?role=manager または ?role=staff を付けると、その役割（サンプルサロン 日本橋店）で開く。
const asked = new URLSearchParams(window.location.search).get("role");
const role = asked === "manager" || asked === "staff" ? asked : "admin";
const staff = {
  uid: role === "admin" ? "preview-staff" : role === "manager" ? "staff-m1" : "staff-s1",
  email: "staff@example.com",
  displayName: "確認用スタッフ",
  role,
  salonId: role === "admin" ? null : "salon-1",
  active: true,
} as unknown as Staff;
setAccess({ role, salonId: role === "admin" ? null : "salon-1" });

const state = { status: "ready" as const, user: { uid: "preview-staff" }, staff };

export function useAuth() {
  return state as unknown as ReturnType<typeof import("../auth/AuthGate").useAuth>;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export async function logout(): Promise<void> {}
