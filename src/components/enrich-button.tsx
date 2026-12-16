"use client";

import { useActionState } from "react";
import { enrichNow, type EnrichState } from "@/app/(app)/leads/actions";
import { Button } from "@/components/ui/button";

export function EnrichButton({ waiting }: { waiting: number }) {
  const [state, action, pending] = useActionState<EnrichState>(enrichNow, null);
  return (
    <form action={action} className="space-y-1">
      <Button disabled={pending || waiting === 0}>
        {pending ? "Checking websites… (up to 1 min)" : `Check websites & find emails (next 8 of ${waiting})`}
      </Button>
      {state?.ok && <p className="text-sm text-green-700">{state.ok}</p>}
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
    </form>
  );
}
