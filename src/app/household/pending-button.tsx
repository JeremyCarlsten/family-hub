'use client';

import { useFormStatus } from 'react-dom';

/** A submit button that shows a busy label while its form's action runs. */
export function PendingButton({ children, pending: pendingLabel, className }: { children: React.ReactNode; pending: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button className={className} disabled={pending} aria-busy={pending}>
      {pending ? pendingLabel : children}
    </button>
  );
}
