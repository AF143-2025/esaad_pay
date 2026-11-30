"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { useI18n } from "@/lib/i18n/client";

/** Modal confirmation built on the native <dialog> element (focus trapping and Esc handled by the browser). */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  tone = "primary",
  reasonLabel,
  reasonRequired,
  pending,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: ReactNode;
  body?: ReactNode;
  confirmLabel: string;
  tone?: ButtonVariant;
  reasonLabel?: string;
  reasonRequired?: boolean;
  pending?: boolean;
  onConfirm: (reason?: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const reasonId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) setReason("");
  }, [open]);

  const tooShort = reasonRequired && reason.trim().length < 5;
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={onClose}
      className="m-auto w-[min(92vw,440px)] rounded-2xl border border-white/10 bg-ink-700 p-0 text-mist-100 shadow-lift backdrop:bg-black/70"
    >
      {/* Not a <form>: the dialog is often rendered inside another form, and nested forms are invalid HTML. */}
      <div className="space-y-4 p-6">
        <h2 className="text-lg font-semibold text-white">{title}</h2>
        {body && <div className="text-sm leading-relaxed text-mist-300">{body}</div>}
        {reasonLabel && (
          <div className="space-y-1.5">
            <label htmlFor={reasonId} className="text-sm font-medium text-mist-100">
              {reasonLabel}
            </label>
            <Textarea id={reasonId} value={reason} onChange={(e) => setReason(e.target.value)} required={reasonRequired} minLength={reasonRequired ? 5 : undefined} maxLength={1000} />
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button type="button" variant={tone} loading={pending} disabled={tooShort} onClick={() => !tooShort && onConfirm(reasonLabel ? reason.trim() : undefined)}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
