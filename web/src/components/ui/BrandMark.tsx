import { cn } from '../../lib/utils';

export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-[var(--border-strong)] bg-[var(--ink)] text-[var(--canvas)] shadow-xs',
        className,
      )}
    >
      <svg width="20" height="20" viewBox="0 0 32 32" fill="none">
        <rect x="6" y="13" width="20" height="6" rx="3" fill="currentColor" />
        <circle cx="10.5" cy="8.5" r="2" fill="currentColor" fillOpacity="0.86" />
        <circle cx="16" cy="7.5" r="2.2" fill="var(--accent)" />
        <circle cx="21.5" cy="8.5" r="2" fill="currentColor" fillOpacity="0.86" />
        <circle cx="12.2" cy="23.5" r="1.9" fill="currentColor" fillOpacity="0.58" />
        <circle cx="19.8" cy="23.5" r="1.9" fill="currentColor" fillOpacity="0.58" />
      </svg>
    </span>
  );
}
