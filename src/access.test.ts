// サロンごとの分け方（役割）のテスト。
import { describe, expect, it } from "vitest";
import { assignableRoles, canManageStaff, isAdminAccess, ownSalonIds } from "./access";

describe("役割とサロン", () => {
  it("管理者だけが全サロンを見る。スタッフを登録できるのは管理者と責任者", () => {
    expect(isAdminAccess({ role: "admin", salonId: null })).toBe(true);
    expect(isAdminAccess({ role: "manager", salonId: "s1" })).toBe(false);
    expect(canManageStaff({ role: "manager", salonId: "s1" })).toBe(true);
    expect(canManageStaff({ role: "staff", salonId: "s1" })).toBe(false);
  });

  it("責任者が登録できるのは「スタッフ」だけ。スタッフは誰も登録できない", () => {
    expect(assignableRoles({ role: "admin", salonId: null })).toEqual(["staff", "manager", "admin"]);
    expect(assignableRoles({ role: "manager", salonId: "s1" })).toEqual(["staff"]);
    expect(assignableRoles({ role: "staff", salonId: "s1" })).toEqual([]);
  });

  it("新しい顧客は、自分のサロンに入る。サロンに入っていない管理者が作ると、どのサロンにも入らない", () => {
    expect(ownSalonIds({ role: "staff", salonId: "s1" })).toEqual(["s1"]);
    expect(ownSalonIds({ role: "admin", salonId: null })).toEqual([]);
  });
});
