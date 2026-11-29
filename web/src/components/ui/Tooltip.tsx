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
          sideOffset={6}
          className="z-50 inline-flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--popover-bg)] px-2.5 py-1.5 text-xs text-[var(--ink)] shadow-[var(--shadow-card)] backdrop-blur-lg"
        >
          <span>{label}</span>
          {kbd && (
            <kbd className="rounded border border-[var(--border-strong)] bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-muted)]">
              {kbd}
            </kbd>
          )}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}
