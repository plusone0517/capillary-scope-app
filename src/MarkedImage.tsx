import type React from "react";
import { useEffect, useRef, useState } from "react";
import type { SiteAiFinding } from "./api";

/**
 * 画像に、AIが見つけた場所の印（番号つきの丸）を重ねる。
 * 画像そのものには描き込まない（解析に使う画像をそのまま残すため）。
 */
export function MarkedImage({
  src,
  alt,
  findings,
  maxHeight,
  small,
  className,
  style,
}: {
  src: string;
  alt: string;
  findings: SiteAiFinding[];
  maxHeight?: string;
  /** 小さな画像に重ねるとき（印を小さくする）。 */
  small?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const size = small ? 18 : 26;
  return (
    <div style={{ position: "relative", display: small ? "block" : "inline-block", lineHeight: 0, maxWidth: "100%" }}>
      <img src={src} alt={alt} className={className ?? "rounded"} style={{ display: "block", maxWidth: "100%", maxHeight, width: maxHeight ? undefined : "100%", ...style }} />
      {findings.map((f, i) =>
        f.location ? (
          <span
            key={i}
            data-testid="finding-mark"
            aria-hidden
            style={{
              position: "absolute",
              left: `${f.location.x}%`,
              top: `${f.location.y}%`,
              transform: "translate(-50%, -50%)",
              width: size,
              height: size,
              borderRadius: 9999,
              border: "2px solid #ffffff",
              background: "var(--accent)",
              color: "#ffffff",
              fontSize: small ? 11 : 14,
              fontWeight: 700,
              lineHeight: `${size - 4}px`,
              textAlign: "center",
              boxShadow: "0 1px 3px rgba(11,37,69,0.5)",
            }}
          >
            {i + 1}
          </span>
        ) : null,
      )}
    </div>
  );
}

/**
 * 右の画像の枠。パソコン・iPad の横長の画面（1024px以上）では、枠の高さが決まっているので、
 * その高さを測って画像の最大の高さにする（画像が下の場所の名前の帯にかぶらないように）。
 * それより狭い画面では、画面の高さの7割まで。
 */
export function FittedImage({ children }: { children: (maxHeight: string) => React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [maxHeight, setMaxHeight] = useState("70dvh");
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const wide = window.matchMedia("(min-width: 1024px)");
    const update = () => setMaxHeight(wide.matches && el.clientHeight > 0 ? `${el.clientHeight}px` : "70dvh");
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    wide.addEventListener("change", update);
    return () => {
      observer.disconnect();
      wide.removeEventListener("change", update);
    };
  }, []);
  return (
    <div ref={ref} className="flex min-h-0 flex-1 items-center justify-center overflow-hidden">
      {children(maxHeight)}
    </div>
  );
}
