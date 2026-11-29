// ログインの操作をした直後かどうか（操作ログの「ログイン」を、画面を開き直すたびに残さないため）。
const KEY = "capillary-app:just-logged-in";

export function markJustLoggedIn(): void {
  try {
    sessionStorage.setItem(KEY, "1");
  } catch {
    // 保存できない環境では、ログインの記録を残さない。
  }
}

export function takeJustLoggedIn(): boolean {
  try {
    const v = sessionStorage.getItem(KEY) === "1";
    sessionStorage.removeItem(KEY);
    return v;
  } catch {
    return false;
  }
}
