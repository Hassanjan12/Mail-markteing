"use client";

import { useActionState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Result } from "@/components/ops";

type R = { ok?: string; error?: string; lines?: string[] } | null;

/** A form bound to a server action that returns {ok|error}; shows the result under the button. */
export function ActionForm({ action, children, submit, className, confirmText }: {
  action: (prev: R, form: FormData) => Promise<R>;
  children: ReactNode;
  submit: string;
  className?: string;
  confirmText?: string;
}) {
  const [state, run, pending] = useActionState<R, FormData>(action, null);
  return (
    <form action={run} className={className ?? "space-y-3"} onSubmit={(e) => { if (confirmText && !confirm(confirmText)) e.preventDefault(); }}>
      {children}
      <Button disabled={pending}>{pending ? "Saving…" : submit}</Button>
      <Result state={state} />
    </form>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export const inputCls = "h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm";
export const areaCls = "w-full rounded-md border border-slate-300 bg-white p-3 text-sm";
