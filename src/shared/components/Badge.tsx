import type { ReactNode } from 'react';
import { CheckCircle2, Clock3, RotateCw, XCircle } from 'lucide-react';
import type { ProblemDifficulty, SyncRecord } from '../../types';
import { cn } from '../../utils/cn';

export type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'accent';

const TONES: Record<BadgeTone, string> = {
  neutral: 'border-line bg-surface-2 text-muted',
  primary: 'border-primary/20 bg-primary-soft text-primary',
  success: 'border-success/20 bg-success-soft text-success',
  warning: 'border-warning/20 bg-warning-soft text-warning',
  danger: 'border-danger/20 bg-danger-soft text-danger',
  info: 'border-info/20 bg-info-soft text-info',
  accent: 'border-accent/20 bg-accent-soft text-accent',
};

interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
  icon?: ReactNode;
}

export function Badge({ tone = 'neutral', children, className, icon }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4',
        TONES[tone],
        className,
      )}
    >
      {icon}
      {children}
    </span>
  );
}

const DIFFICULTY_TONE: Record<ProblemDifficulty, BadgeTone> = {
  Easy: 'success',
  Medium: 'warning',
  Hard: 'danger',
  Unknown: 'neutral',
};

export function DifficultyBadge({ difficulty }: { difficulty: ProblemDifficulty }) {
  return <Badge tone={DIFFICULTY_TONE[difficulty] ?? 'neutral'}>{difficulty}</Badge>;
}

interface UploadStatusBadgeProps {
  record: Pick<SyncRecord, 'status' | 'error'>;
}

export function UploadStatusBadge({ record }: UploadStatusBadgeProps) {
  if (record.status === 'synced') {
    return (
      <Badge tone="success" icon={<CheckCircle2 className="h-3 w-3" aria-hidden="true" />}>
        Synced
      </Badge>
    );
  }
  if (record.status === 'failed') {
    return (
      <Badge tone="danger" icon={<XCircle className="h-3 w-3" aria-hidden="true" />}>
        Failed
      </Badge>
    );
  }
  if (record.error) {
    return (
      <Badge tone="warning" icon={<RotateCw className="h-3 w-3" aria-hidden="true" />}>
        Retrying
      </Badge>
    );
  }
  return (
    <Badge tone="info" icon={<Clock3 className="h-3 w-3" aria-hidden="true" />}>
      Queued
    </Badge>
  );
}
