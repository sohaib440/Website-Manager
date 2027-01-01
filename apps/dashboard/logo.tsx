import { cx } from "@/ui";

/** A pilot's arrow that points up, like a rising rank. The same drawing is the browser icon in app/icon.svg. */
export const LogoMark = ({ className = "size-8" }: { className?: string }) => <svg viewBox="0 0 32 32" aria-hidden className={cx("shrink-0", className)}>
  <defs><linearGradient id="logo-gold" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#ecca58" /><stop offset="1" stopColor="#bd9222" /></linearGradient></defs>
  <rect width="32" height="32" rx="8" fill="url(#logo-gold)" />
  <path d="M16 5.5 7 25l9-4.6z" fill="#17130a" /><path d="M16 5.5 25 25l-9-4.6z" fill="#17130a" fillOpacity=".62" />
</svg>;
export const Logo = ({ large }: { large?: boolean }) => <span className={cx("flex items-center", large ? "gap-3" : "gap-2.5")}>
  <LogoMark className={large ? "size-11" : "size-8"} />
  <span className={cx("font-semibold leading-none tracking-tight", large ? "text-2xl" : "text-[17px]")}>RankPilot</span>
  <span className={cx("rounded-md border border-gold/40 bg-gold/10 font-semibold leading-none text-gold", large ? "px-2 py-1 text-sm" : "px-1.5 py-1 text-[11px]")}>AI</span>
</span>;
