import { forwardRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

const control =
  "w-full rounded-xl border border-white/[0.08] bg-ink-800 px-3.5 text-[0.95rem] text-white placeholder:text-mist-500 transition-colors focus:border-gold/60 focus:outline-none focus:ring-2 focus:ring-gold/20 disabled:opacity-60 aria-[invalid=true]:border-negative/60";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...props }, ref) {
  return <input ref={ref} {...props} className={cn(control, "h-11", className)} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...props }, ref) {
  return (
    <div className="relative">
      <select ref={ref} {...props} className={cn(control, "h-11 appearance-none pe-9", className)}>
        {children}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-400" />
    </div>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} {...props} className={cn(control, "min-h-[110px] py-3 leading-relaxed", className)} />;
});

export function Field({
  label,
  htmlFor,
  hint,
  error,
  optionalLabel,
  children,
  className,
}: {
  label: ReactNode;
  htmlFor: string;
  hint?: ReactNode;
  error?: string | null;
  optionalLabel?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="flex items-baseline justify-between gap-2 text-sm font-medium text-mist-100">
        <span>{label}</span>
        {optionalLabel && <span className="text-xs font-normal text-mist-500">{optionalLabel}</span>}
      </label>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} role="alert" className="text-[0.8rem] text-negative">
          {error}
        </p>
      ) : hint ? (
        <p id={`${htmlFor}-hint`} className="text-[0.8rem] text-mist-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function Checkbox({ id, label, error, ...props }: InputHTMLAttributes<HTMLInputElement> & { id: string; label: ReactNode; error?: string | null }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="flex cursor-pointer items-start gap-3 text-sm text-mist-100">
        <input
          id={id}
          type="checkbox"
          {...props}
          className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer appearance-none rounded-md border border-white/20 bg-ink-800 checked:border-gold checked:bg-gold checked:bg-[url('data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20viewBox=%220%200%2016%2016%22%3E%3Cpath%20d=%22M3.5%208.5l3%203%206-7%22%20fill=%22none%22%20stroke=%22%23090B10%22%20stroke-width=%222%22/%3E%3C/svg%3E')] focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/40"
        />
        <span>{label}</span>
      </label>
      {error && <p className="ps-8 text-[0.8rem] text-negative">{error}</p>}
    </div>
  );
}

/** Accessible on/off switch built on a checkbox (no JS required to render). */
export function Switch({ id, label, description, ...props }: InputHTMLAttributes<HTMLInputElement> & { id: string; label: ReactNode; description?: ReactNode }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center justify-between gap-4 py-3">
      <span>
        <span className="block text-[0.95rem] text-white">{label}</span>
        {description && <span className="block text-[0.8rem] text-mist-400">{description}</span>}
      </span>
      <span className="relative inline-flex shrink-0">
        <input id={id} type="checkbox" role="switch" {...props} className="peer sr-only" />
        <span className="h-7 w-12 rounded-full bg-ink-400 transition-colors peer-checked:bg-gold peer-focus-visible:ring-2 peer-focus-visible:ring-gold/50 peer-disabled:opacity-50" />
        <span className="absolute start-1 top-1 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5 rtl:peer-checked:-translate-x-5" />
      </span>
    </label>
  );
}
