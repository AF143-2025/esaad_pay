"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button, type ButtonSize, type ButtonVariant } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";
import { apiRequest, errorText } from "./api";
import { ConfirmDialog } from "./dialog";
import { toast } from "./toast";

/** Runs one API action, optionally behind a confirmation dialog that can collect a reason. */
export function ActionButton({
  endpoint,
  method = "POST",
  body,
  label,
  icon,
  variant = "secondary",
  size = "sm",
  confirm,
  reason,
  successMessage,
  redirectTo,
  className,
  disabled,
}: {
  endpoint: string;
  method?: "POST" | "PATCH" | "DELETE";
  body?: Record<string, unknown>;
  label: string;
  icon?: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  confirm?: { title: string; body?: ReactNode; confirmLabel?: string; tone?: ButtonVariant };
  reason?: { field: string; label: string; required?: boolean };
  successMessage?: string;
  redirectTo?: string;
  className?: string;
  disabled?: boolean;
}) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  async function run(reasonText?: string) {
    setPending(true);
    try {
      await apiRequest(endpoint, { method, body: reason ? { ...body, [reason.field]: reasonText } : (body ?? {}) });
      setOpen(false);
      if (successMessage) toast(successMessage);
      if (redirectTo) router.push(redirectTo);
      router.refresh();
    } catch (error) {
      toast(errorText(t, locale, error), "error");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant={variant}
        size={size}
        className={className}
        loading={pending && !open}
        disabled={disabled}
        onClick={() => (confirm || reason ? setOpen(true) : run())}
      >
        {icon}
        {label}
      </Button>
      {(confirm || reason) && (
        <ConfirmDialog
          open={open}
          title={confirm?.title ?? label}
          body={confirm?.body}
          confirmLabel={confirm?.confirmLabel ?? label}
          tone={confirm?.tone ?? (variant === "danger" ? "danger" : "primary")}
          reasonLabel={reason?.label}
          reasonRequired={reason?.required}
          pending={pending}
          onConfirm={run}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
