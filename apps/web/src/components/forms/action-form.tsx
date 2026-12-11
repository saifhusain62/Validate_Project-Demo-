'use client';
import { useActionState, type ReactNode } from 'react';
import type { ActionResult } from '@/lib/server/api';
import { FormMessage } from '@/components/ui';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Action<T> = (prev: any, f: FormData) => Promise<ActionResult<T>>;

/** Small wrapper: a form bound to a server action, with inline success/error feedback. */
export function ActionForm<T>({ action, children, className, after, resetOnSuccess = true, onResult }: {
  action: Action<T>; children: ReactNode; className?: string; after?: (r: ActionResult<T>) => ReactNode; resetOnSuccess?: boolean;
  /** Lift the result to a parent that outlives this form (e.g. when success hides the form). */
  onResult?: (r: ActionResult<T>) => void;
}) {
  // Report the result as soon as the action resolves: on success the server re-render may remove this form.
  const [state, formAction] = useActionState(async (prev: ActionResult<T> | null, f: FormData) => {
    const r = await action(prev, f);
    onResult?.(r);
    return r;
  }, null);
  return (
    <form action={formAction} className={className} key={resetOnSuccess && state?.ok ? JSON.stringify(state).length : undefined}>
      {children}
      <div className="mt-3 space-y-2"><FormMessage state={state} />{state && after?.(state)}</div>
    </form>
  );
}
