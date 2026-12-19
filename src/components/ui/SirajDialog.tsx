"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CircleCheck, CircleAlert, TriangleAlert, Info } from "lucide-react";
import { useLang } from "@/lib/lang-context";

export type SirajDialogType = "success" | "error" | "warning" | "info";

export type SirajDialogProps = {
  open: boolean;
  type?: SirajDialogType;
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmVariant?: "primary" | "danger";
  /** When provided the dialog asks for confirmation (Cancel + Confirm). */
  onConfirm?: () => void;
  onClose: () => void;
};

const TYPE_META: Record<
  SirajDialogType,
  { icon: typeof CircleCheck; iconClass: string; titleAr: string; titleEn: string }
> = {
  success: {
    icon: CircleCheck,
    iconClass: "bg-emerald-100 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400",
    titleAr: "تمت العملية بنجاح",
    titleEn: "Successful",
  },
  error: {
    icon: CircleAlert,
    iconClass: "bg-red-100 text-red-600 dark:bg-red-950/50 dark:text-red-400",
    titleAr: "حدث خطأ",
    titleEn: "Error",
  },
  warning: {
    icon: TriangleAlert,
    iconClass: "bg-amber-100 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400",
    titleAr: "تنبيه",
    titleEn: "Warning",
  },
  info: {
    icon: Info,
    iconClass: "bg-sky-100 text-sky-600 dark:bg-sky-950/50 dark:text-sky-400",
    titleAr: "معلومة",
    titleEn: "Info",
  },
};

export default function SirajDialog({
  open,
  type = "success",
  title,
  message,
  confirmLabel,
  cancelLabel,
  confirmVariant = "primary",
  onConfirm,
  onClose,
}: SirajDialogProps) {
  const { t } = useLang();
  const meta = TYPE_META[type];
  const Icon = meta.icon;
  const confirmRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    confirmRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      onKeyDown={(event) => {
        if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) {
          event.preventDefault();
          (onConfirm ?? onClose)();
        }
      }}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 cursor-default bg-gray-900/50 backdrop-blur-[2px] dark:bg-black/70"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="siraj-dialog-title"
        aria-describedby="siraj-dialog-message"
        className="relative z-10 w-full max-w-[420px] rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl dark:border-gray-700 dark:bg-gray-900"
      >
        <div className="flex flex-col items-center gap-3 text-center">
          <span className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full ${meta.iconClass}`}>
            <Icon size={28} />
          </span>
          <div className="w-full">
            <h3 id="siraj-dialog-title" className="text-lg font-bold text-gray-900 dark:text-white">
              {title ?? t(meta.titleAr, meta.titleEn)}
            </h3>
            <p id="siraj-dialog-message" className="mt-1 break-words text-sm leading-relaxed text-gray-500 dark:text-gray-400">
              {message}
            </p>
          </div>
          <div className="mt-2 flex w-full gap-2">
            {onConfirm && (
              <button
                type="button"
                onClick={onClose}
                className="flex-1 inline-flex items-center justify-center rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-600 outline-none transition-colors hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-gray-400 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
              >
                {cancelLabel ?? t("إلغاء", "Cancel")}
              </button>
            )}
            <button
              ref={confirmRef}
              type="button"
              onClick={onConfirm ?? onClose}
              className={
                onConfirm && confirmVariant === "danger"
                  ? "flex-1 inline-flex items-center justify-center rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white outline-none transition-colors hover:bg-red-700 focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900"
                  : "flex-1 inline-flex items-center justify-center rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white outline-none transition-colors hover:bg-emerald-800 focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900"
              }
            >
              {confirmLabel ?? t("حسنًا", "OK")}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

export function useSirajMessage() {
  const [state, setState] = useState<{
    open: boolean;
    type: SirajDialogType;
    title?: string;
    message: string;
  }>({ open: false, type: "info", message: "" });

  const notify = useCallback(
    (message: string, type: SirajDialogType = "success", title?: string) => {
      setState({ open: true, type, message, title });
    },
    []
  );

  const close = useCallback(() => {
    setState((current) => ({ ...current, open: false }));
  }, []);

  const dialog: SirajDialogProps = {
    open: state.open,
    type: state.type,
    title: state.title,
    message: state.message,
    onClose: close,
  };

  return { dialog, notify };
}

export function useSirajConfirm() {
  const [state, setState] = useState<{
    open: boolean;
    type: SirajDialogType;
    title?: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    confirmVariant?: "primary" | "danger";
  }>({ open: false, type: "warning", message: "" });
  const resolveRef = useRef<((value: boolean) => void) | null>(null);

  const confirm = useCallback(
    (
      message: string,
      options?: {
        type?: SirajDialogType;
        title?: string;
        confirmLabel?: string;
        cancelLabel?: string;
        confirmVariant?: "primary" | "danger";
      }
    ) =>
      new Promise<boolean>((resolve) => {
        resolveRef.current = resolve;
        setState({
          open: true,
          type: options?.type ?? "warning",
          title: options?.title,
          message,
          confirmLabel: options?.confirmLabel,
          cancelLabel: options?.cancelLabel,
          confirmVariant: options?.confirmVariant,
        });
      }),
    []
  );

  const settle = useCallback((value: boolean) => {
    const resolve = resolveRef.current;
    resolveRef.current = null;
    resolve?.(value);
    setState((current) => ({ ...current, open: false }));
  }, []);

  const dialog: SirajDialogProps = {
    open: state.open,
    type: state.type,
    title: state.title,
    message: state.message,
    confirmLabel: state.confirmLabel,
    cancelLabel: state.cancelLabel,
    confirmVariant: state.confirmVariant,
    onConfirm: () => settle(true),
    onClose: () => settle(false),
  };

  return { dialog, confirm };
}