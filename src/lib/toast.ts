import type { ToastMessage } from "@/types/studio";
import { makeId } from "@/lib/utils";

type Listener = (message: ToastMessage) => void;

const listeners = new Set<Listener>();

export function toast(
  title: string,
  options: { description?: string; variant?: ToastMessage["variant"] } = {},
): string {
  const message: ToastMessage = {
    id: makeId("toast"),
    title,
    description: options.description,
    variant: options.variant ?? "default",
  };
  for (const listener of listeners) listener(message);
  return message.id;
}

export function subscribeToasts(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
