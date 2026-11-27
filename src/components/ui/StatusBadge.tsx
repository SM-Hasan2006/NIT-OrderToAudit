import React from 'react';

type StatusVariant =
  | 'SUBMITTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'INVOICED'
  | 'PARTIALLY_DISPATCHED'
  | 'DISPATCHED'
  | 'POSTED'
  | 'CANCELLED'
  | 'NORMAL'
  | 'WARNING'
  | 'CRITICAL';

const STYLES: Record<StatusVariant, string> = {
  SUBMITTED:
    'text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/30',
  APPROVED:
    'text-[#6D54E8] dark:text-[#9D8CFF] bg-[#9D8CFF]/12 border-[#9D8CFF]/35',
  REJECTED:
    'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/30',
  INVOICED:
    'text-sky-700 dark:text-sky-300 bg-sky-500/10 border-sky-500/30',
  PARTIALLY_DISPATCHED:
    'text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/30',
  DISPATCHED:
    'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/30',
  POSTED:
    'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/30',
  CANCELLED:
    'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/30',
  NORMAL:
    'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/30',
  WARNING:
    'text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/30',
  CRITICAL:
    'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/30',
};

export function StatusBadge({ status }: { status: string }) {
  const style =
    STYLES[status as StatusVariant] ||
    'text-[#5C4E7A] dark:text-[#B6A9D9] bg-[#9D8CFF]/10 border-[#9D8CFF]/25';
  const label = status.replace(/_/g, ' ');
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold tracking-wide rounded-md border whitespace-nowrap shrink-0 ${style}`}
    >
      {label}
    </span>
  );
}
