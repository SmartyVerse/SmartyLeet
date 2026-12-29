import { cn } from '../../utils/cn';

interface LogoMarkProps {
  className?: string;
}

export function LogoMark({ className }: LogoMarkProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-[28%] bg-gradient-to-br from-indigo-500 via-indigo-600 to-violet-600 text-white shadow-sm ring-1 ring-white/20',
        className ?? 'h-9 w-9',
      )}
    >
      <svg
        viewBox="0 0 32 32"
        className="h-[64%] w-[64%]"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M10 9.5 5 16l5 6.5" />
        <path d="M22 9.5 27 16l-5 6.5" />
        <path d="m18.4 8-4.8 16" />
      </svg>
      <span className="absolute -bottom-0.5 -right-0.5 flex h-[34%] w-[34%] items-center justify-center rounded-full bg-amber-400 ring-2 ring-surface">
        <svg
          viewBox="0 0 12 12"
          className="h-[70%] w-[70%]"
          fill="none"
          stroke="#1e1b4b"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m2.5 6.3 2.3 2.2 4.7-4.9" />
        </svg>
      </span>
    </span>
  );
}

interface LogoProps {
  compact?: boolean;
  subtitle?: boolean;
  className?: string;
}

export function Logo({ compact = false, subtitle = true, className }: LogoProps) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <LogoMark className={compact ? 'h-8 w-8' : 'h-9 w-9'} />
      <div className="min-w-0 leading-tight">
        <div className="flex items-baseline gap-1.5">
          <span className={cn('font-semibold tracking-tight text-ink', compact ? 'text-[15px]' : 'text-lg')}>
            SmartyLeet
          </span>
          {!compact && (
            <span className="rounded-full border border-line bg-surface-2 px-1.5 py-px text-[10px] font-medium uppercase tracking-wider text-muted">
              v1.0
            </span>
          )}
        </div>
        {subtitle && <p className="text-[11px] font-medium text-muted">by SmartyVerse</p>}
      </div>
    </div>
  );
}
