import * as RadixTooltip from '@radix-ui/react-tooltip';
import type { ReactNode } from 'react';

export const TooltipProvider = RadixTooltip.Provider;

export function Tooltip({
  label,
  kbd,
  children,
}: {
  label: string;
  kbd?: string;
  children: ReactNode;
}) {
  return (
    <RadixTooltip.Root delayDuration={320}>
      <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          sideOffset={8}
          className="z-50 inline-flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--popover-bg)] px-2 py-2 text-xs text-[var(--ink)] shadow-[var(--shadow-card)]"
        >
          <span>{label}</span>
          {kbd && (
            <kbd className="rounded border border-[var(--border-strong)] bg-[var(--surface-muted)] px-1 py-1 text-xs text-[var(--ink-muted)]">
              {kbd}
            </kbd>
          )}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}
