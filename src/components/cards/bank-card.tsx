import { LogoMark } from "@/components/brand/logo";
import { WedgeField } from "@/components/brand/wedge-field";
import { cn } from "@/lib/utils";

/**
 * Premium black-and-gold card visual (ID-1 proportions). Shows ONLY the last four digits.
 * Network names are plain text, not the networks' logos — official brand marks must be supplied
 * by the issuer and placed according to the networks' brand guidelines before launch.
 * The card face is always LTR (card data reads left to right in every locale).
 */
export interface BankCardVisualProps {
  network: "VISA" | "MASTERCARD";
  form: "VIRTUAL" | "PHYSICAL";
  productType: "DEBIT" | "PREPAID";
  status: string;
  last4?: string | null;
  nameOnCard: string;
  isSandbox?: boolean;
  expiryMonth?: number | null;
  expiryYear?: number | null;
  labels: { form: string; product: string; status: string; validThru: string; sandbox: string; frozen: string };
  className?: string;
  seed?: number;
}

const INACTIVE = new Set(["BLOCKED", "CANCELLED", "EXPIRED"]);
const WAITING = new Set(["REQUESTED", "PENDING_APPROVAL", "AWAITING_ACTIVATION"]);

export function BankCardVisual(props: BankCardVisualProps) {
  const { network, form, status, last4, nameOnCard, isSandbox, expiryMonth, expiryYear, labels } = props;
  const masked = last4 ? `•••• •••• •••• ${last4}` : "•••• •••• •••• ••••";
  const expiry = expiryMonth && expiryYear ? `${String(expiryMonth).padStart(2, "0")}/${String(expiryYear).slice(-2)}` : null;
  return (
    <div
      dir="ltr"
      className={cn(
        "relative isolate aspect-[1.586] w-full overflow-hidden rounded-[18px] border border-gold/25 bg-[#0B0E14] text-white shadow-lift",
        INACTIVE.has(status) && "opacity-55 grayscale",
        props.className,
      )}
      aria-label={`${network} ${form} •••• ${last4 ?? ""} — ${labels.status}`}
      role="img"
    >
      <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(120%_90%_at_0%_0%,#1E2430_0%,#0B0E14_55%)]" />
      <WedgeField width={260} height={170} seed={props.seed ?? (last4 ? Number(last4) : 7)} className="absolute -bottom-3 -right-6 -z-10" opacity={0.2} />
      <div aria-hidden className="absolute inset-x-6 top-0 h-px bg-gold-line opacity-60" />

      <div className="flex h-full flex-col justify-between p-[6%]">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2">
            <LogoMark size={26} />
            <span className="font-display text-[0.8rem] font-semibold tracking-[0.1em]">ESAAD PAY</span>
          </div>
          <span className="flex items-center gap-2 text-[0.7rem] text-mist-300">
            <span>{labels.form}</span>
            <span aria-hidden className="h-3 w-px bg-gold/40" />
            <span>{labels.product}</span>
          </span>
        </div>

        <div>
          <svg width="40" height="30" viewBox="0 0 40 30" aria-hidden className="mb-3">
            <rect x="0.5" y="0.5" width="39" height="29" rx="6" fill="#C9A24F" stroke="#F1DCA0" strokeOpacity="0.5" />
            <path d="M0 10 H13 M0 20 H13 M27 10 H40 M27 20 H40 M13 0 V30 M27 0 V30 M13 15 H27" stroke="#8A6A28" strokeWidth="1" />
          </svg>
          <p className="num text-[clamp(0.95rem,3.6vw,1.25rem)] tracking-[0.14em] text-white/95">{masked}</p>
        </div>

        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-[0.72rem] uppercase tracking-[0.12em] text-mist-100">{nameOnCard}</p>
            <p className="text-[0.62rem] text-mist-400">
              {isSandbox ? labels.sandbox : expiry ? `${labels.validThru} ${expiry}` : " "}
            </p>
          </div>
          <span className="text-[0.95rem] font-semibold text-white">{network === "VISA" ? "Visa" : "Mastercard"}</span>
        </div>
      </div>

      {status === "FROZEN" && (
        <div className="absolute inset-0 grid place-items-center bg-ink/55 backdrop-blur-[2px]">
          <span className="rounded-full border border-informative/40 bg-ink/80 px-4 py-1.5 text-sm font-medium text-informative">{labels.frozen}</span>
        </div>
      )}
      {WAITING.has(status) && (
        <div className="absolute inset-2 rounded-[14px] border border-dashed border-gold/35">
          <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-ink/85 px-3 py-1 text-[0.7rem] text-gold-200">{labels.status}</span>
        </div>
      )}
    </div>
  );
}
