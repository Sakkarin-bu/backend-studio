"use client";

import * as React from "react";
import { CheckCircle2, Info, X, XCircle } from "@/components/ui/icons";
import { subscribeToasts } from "@/lib/toast";
import type { ToastMessage } from "@/types/studio";
import { cn } from "@/lib/utils";

const TOAST_TTL = 5200;

export function Toaster() {
  const [messages, setMessages] = React.useState<ToastMessage[]>([]);

  React.useEffect(() => {
    const timers = new Map<string, number>();
    const unsubscribe = subscribeToasts((message) => {
      setMessages((current) => [...current.slice(-3), message]);
      const timer = window.setTimeout(() => {
        setMessages((current) => current.filter((candidate) => candidate.id !== message.id));
        timers.delete(message.id);
      }, TOAST_TTL);
      timers.set(message.id, timer);
    });
    return () => {
      unsubscribe();
      for (const timer of timers.values()) window.clearTimeout(timer);
    };
  }, []);

  function dismiss(id: string) {
    setMessages((current) => current.filter((message) => message.id !== id));
  }

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[120] flex flex-col items-center gap-2 p-4 pb-[calc(4.5rem+env(safe-area-inset-bottom))] sm:items-end sm:pb-4"
    >
      {messages.map((message) => {
        const Icon =
          message.variant === "success" ? CheckCircle2 : message.variant === "error" ? XCircle : Info;
        return (
          <div
            key={message.id}
            role="status"
            className={cn(
              "pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg border border-border bg-popover/95 p-3 pr-2 text-popover-foreground shadow-[0_18px_50px_-20px_rgba(0,0,0,0.45)] backdrop-blur animate-toast-in",
            )}
          >
            <Icon
              className={cn(
                "mt-0.5 size-4 shrink-0",
                message.variant === "success"
                  ? "text-success"
                  : message.variant === "error"
                    ? "text-danger"
                    : "text-info",
              )}
            />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium leading-5">{message.title}</p>
              {message.description ? (
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
                  {message.description}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => dismiss(message.id)}
              aria-label="Dismiss notification"
              className="focus-ring flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
