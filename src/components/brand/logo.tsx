import { cn } from "@/lib/utils";

/**
 * ESAAD PAY mark: three cuneiform wedges whose heads stack into an "E".
 * Cuneiform began as bookkeeping on clay tablets in southern Iraq — the mark ties the brand to
 * the oldest ledgers we know of. Brand marks never mirror in RTL.
 */
function wedge(y: number, end: number): string {
  return `M14 ${y - 6} L26 ${y - 1.25} L${end} ${y - 0.75} L${end} ${y + 0.75} L26 ${y + 1.25} L14 ${y + 6} Z`;
}

export function LogoMark({ size = 32, tile = false, className, title }: { size?: number; tile?: boolean; className?: string; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      className={cn("shrink-0", className)}
    >
      {tile && <rect x="0.5" y="0.5" width="63" height="63" rx="15" fill="#090B10" stroke="rgba(214,177,94,0.35)" />}
      <path d={wedge(19, 50)} fill="#D6B15E" />
      <path d={wedge(32, 43)} fill="#D6B15E" />
      <path d={wedge(45, 50)} fill="#D6B15E" />
      <path d={`M14 13 L26 17.75 L14 19 Z`} fill="#F3E1AC" opacity="0.55" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span dir="ltr" className={cn("font-display text-[1.05rem] font-semibold tracking-[0.08em] text-white", className)}>
      ESAAD PAY
    </span>
  );
}

export function Logo({ className, size = 30 }: { className?: string; size?: number }) {
  return (
    <span dir="ltr" className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark size={size} title="ESAAD PAY" />
      <Wordmark />
    </span>
  );
}
