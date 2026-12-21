// ログイン状態とスタッフ登録を管理するコンテキスト。
//
// ガードの方針:
// - 未ログイン → ログイン画面だけを出す（アプリ本体は描画しない）。
// - ログイン済みでも staff/{uid} が無い、または active でない場合は
//   「スタッフ登録がありません」の画面だけを出す（アプリ本体は描画しない）。
import { api } from "../api";
import { takeJustLoggedIn } from "./loginFlag";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { auth, db } from "../firebase";
import { setAccess } from "../access";
import type { Staff } from "../types/models";

type AuthState =
  | { status: "loading" }
  | { status: "signedOut" }
  | { status: "noStaffRecord"; user: User }
  | { status: "inactiveStaff"; user: User; staff: Staff }
  | { status: "ready"; user: User; staff: Staff };

const AuthContext = createContext<AuthState>({ status: "loading" });

export function useAuth(): AuthState {
  return useContext(AuthContext);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading" });

  useEffect(() => {
    let stopStaff: (() => void) | undefined;
    let session = 0;
    const reset = () => setAccess({ role: "staff", salonId: null });
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      stopStaff?.();
      const version = ++session;
      reset();
      if (!user) {
        setState({ status: "signedOut" });
        return;
      }
      setState({ status: "loading" });
      // 端末に残った管理権限で画面を開かない。権限変更は再ログインを待たずに反映。
      const deny = () => {
        if (session !== version) return;
        reset();
        setState({ status: "noStaffRecord", user });
      };
      stopStaff = onSnapshot(doc(db, "staff", user.uid), { includeMetadataChanges: true }, (snap) => {
        if (version !== session || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
        if (!snap.exists()) return deny();
        const staff = { ...snap.data(), uid: snap.id } as Staff;
        if (staff.active !== true) {
          reset();
          setState({ status: "inactiveStaff", user, staff });
          return;
        }
        setAccess({ role: staff.role, salonId: staff.salonId ?? null, name: staff.displayName || user.email || "" });
        setState({ status: "ready", user, staff });
        if (takeJustLoggedIn()) void api.logAccess({ action: "auth.login", targetType: "session", targetId: user.uid });
      }, deny);
    });
    return () => { session++; stopStaff?.(); unsubscribe(); };
  }, []);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export async function logout(): Promise<void> {
  await signOut(auth);
}
