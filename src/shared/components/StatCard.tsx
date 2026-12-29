import type { LucideIcon } from 'lucide-react';
import { cn } from '../../utils/cn';

type StatTone = 'primary' | 'success' | 'warning' | 'danger' | 'neutral';

const TONES: Record<StatTone, string> = {
  primary: 'bg-primary-soft text-primary',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  neutral: 'bg-surface-2 text-muted',
};

interface StatCardProps {
  label: string;
  value: string | number;
  icon: LucideIcon;
  tone?: StatTone;
  hint?: string;
  compact?: boolean;
}

export function StatCard({
  label,
  value,
  icon: Icon,
  tone = 'primary',
  hint,
  compact = false,
}: StatCardProps) {
  return (
    <div
      className={cn(
        'rounded-2xl border border-line bg-surface shadow-card',
        compact ? 'px-3.5 py-3' : 'px-5 py-4',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[11px] font-medium uppercase tracking-wider text-muted">{label}</p>
          <p
            className={cn(
              'mt-1 font-semibold tracking-tight text-ink tabular-nums',
              compact ? 'text-2xl' : 'text-3xl',
            )}
          >
            {value}
          </p>
        </div>
        <span
          className={cn(
            'flex shrink-0 items-center justify-center rounded-xl',
            TONES[tone],
            compact ? 'h-8 w-8' : 'h-9 w-9',
          )}
        >
          <Icon className={compact ? 'h-4 w-4' : 'h-[18px] w-[18px]'} aria-hidden="true" />
        </span>
      </div>
      {hint && <p className="mt-2 text-xs text-muted">{hint}</p>}
    </div>
  );
}
