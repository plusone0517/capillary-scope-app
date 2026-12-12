// 製品ロゴマーク（2026-12-12、社長が「I 塗りのレンズ」を選択）。
// 塗りつぶした丸いレンズの中に、毛細血管のループ（ヘアピン状に折り返す1本の血管）。
// 左上の細い弧はレンズの光。色はテーマの基調2色と、その明るい青だけ。
// tone="onDark" は濃い帯（上のバー）の上に置くとき：白いレンズにネイビーのループ。
const TONES = {
  light: { lens: "#0B2545", loop: "#FFFFFF", glint: "#8EC1F0" },
  onDark: { lens: "#FFFFFF", loop: "#0B2545", glint: "#1D5FA8" },
} as const;

export function LogoMark({
  size = 40,
  className,
  tone = "light",
}: {
  size?: number;
  className?: string;
  tone?: keyof typeof TONES;
}) {
  const c = TONES[tone];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      className={className}
      aria-hidden="true"
      focusable="false"
      data-tone={tone}
    >
      <circle cx="24" cy="24" r="22" fill={c.lens} />
      <path
        d="M7.5 24 a16.5 16.5 0 0 1 16.5 -16.5"
        stroke={c.glint}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M17.5 36 V22 a6.5 6.5 0 0 1 13 0 V36"
        stroke={c.loop}
        strokeWidth="4.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
