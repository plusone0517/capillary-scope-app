import { LogoMark } from "./Logo";
import "./SalonWelcome.css";

type Props = { name?: string; onStart: () => void; onLogout: () => void };

export function SalonWelcome({ name, onStart, onLogout }: Props) {
  return (
    <main className="salon-welcome">
      <header>
        <div><LogoMark size={35} />N-Scope</div>
        <button type="button" onClick={onLogout}>ログアウト</button>
      </header>
      <svg className="salon-waves" aria-hidden="true" viewBox="0 0 1440 650" preserveAspectRatio="none">
        {Array.from({ length: 26 }, (_, i) => (
          <path key={i} d={`M-10 ${110 + i*14} C290 ${185 + i*7} 280 ${630 - i*6} 748 ${568 + i*5} S1190 ${120 + i*18} 1450 ${52 + i*12}`} />
        ))}
      </svg>
      <section>
        <p>{name}</p>
        <h1 id="salon-greeting">ようこそ</h1>
        <div>血管・肌・頭皮の状態を観察します</div>
        <button type="button" onClick={onStart}>
          測定開始
          <svg aria-hidden="true" width="28" height="24" fill="none" stroke="currentColor" strokeWidth="1.7">
            <path d="M1 12h24m-9-9 9 9-9 9"/>
          </svg>
        </button>
      </section>
    </main>
  );
}
