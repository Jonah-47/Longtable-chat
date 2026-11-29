import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

interface ModalSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  headerExtra?: ReactNode;
  wide?: boolean;
  children: ReactNode;
  footer?: ReactNode;
}

/**
 * shadcn/ui inspired responsive Radix Dialog (desktop) + Bottom Sheet (mobile).
 * Preserves full keyboard focus trapping, Escape close, and ARIA dialog semantics.
 */
export function ModalSheet({
  open,
  onOpenChange,
  title,
  description,
  headerExtra,
  wide = false,
  children,
  footer,
}: ModalSheetProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[var(--overlay)] backdrop-blur-md" />
        <Dialog.Content
          className={cn(
            'fixed z-50 flex flex-col overflow-hidden border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)] shadow-[var(--shadow-float)] focus:outline-none',
            // Mobile bottom sheet
            'inset-x-0 bottom-0 max-h-[88dvh] rounded-t-2xl',
            // Desktop centered modal
            'sm:inset-auto sm:top-1/2 sm:left-1/2 sm:w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:max-h-[86dvh]',
            wide ? 'sm:max-w-[700px] sm:h-[min(84dvh,740px)]' : 'sm:max-w-[520px]',
          )}
        >
          {/* Mobile sheet grab handle */}
          <div className="flex justify-center pt-2.5 pb-1 sm:hidden" aria-hidden="true">
            <span className="h-1 w-9 rounded-full bg-[var(--border-strong)]" />
          </div>

          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-3.5 sm:py-4">
            <div className="flex min-w-0 items-center gap-3">
              {headerExtra}
              <div className="min-w-0">
                <Dialog.Title className="font-editorial text-[18px] font-semibold leading-snug tracking-tight text-[var(--ink)]">
                  {title}
                </Dialog.Title>
                {description && (
                  <Dialog.Description className="mt-0.5 truncate text-xs text-[var(--ink-muted)]">
                    {description}
                  </Dialog.Description>
                )}
              </div>
            </div>
            <Dialog.Close
              aria-label="关闭窗口"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--ink)]"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </Dialog.Close>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>

          {footer && (
            <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--surface)] px-5 py-3">
              {footer}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
