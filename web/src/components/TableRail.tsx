import { Plus } from 'lucide-react';
import { m } from 'motion/react';
import type { LiveStreamingTurn, MasterProfile } from '../types';
import { cn } from '../lib/utils';
import { Avatar } from './ui/Avatar';

interface TableRailProps {
  seatedMasters: MasterProfile[];
  liveTurns: LiveStreamingTurn[];
  isScheduling: boolean;
  onMentionMaster: (master: MasterProfile) => void;
  onInspectMaster: (master: MasterProfile, trigger: HTMLElement) => void;
  onOpenRoster: () => void;
}

export function TableRail({
  seatedMasters,
  liveTurns,
  isScheduling,
  onMentionMaster,
  onInspectMaster,
  onOpenRoster,
}: TableRailProps) {
  const activeLive = liveTurns[liveTurns.length - 1];
  const statusText = activeLive
    ? activeLive.replyTo
      ? `${activeLive.shortName} 正在回应 ${activeLive.replyTo.shortName}`
      : `${activeLive.shortName} 正在发言…`
    : isScheduling ? '正在安排发言…' : '';

  return (
    <div className="h-12 shrink-0 border-b border-[var(--border)]">
      <div className="mx-auto flex h-full max-w-[728px] items-center gap-2 px-4 sm:px-6">
        <div aria-label="本桌席位" className="flex h-full min-w-0 flex-1 items-center gap-2 overflow-x-auto [scrollbar-width:none]">
          {seatedMasters.map((master) => {
            const speaking = master.id === activeLive?.masterId;
            return (
              <button
                key={master.id}
                type="button"
                onClick={() => onMentionMaster(master)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  onInspectMaster(master, event.currentTarget);
                }}
                title={`点击 @${master.shortName}（右键查看简介）`}
                className={cn(
                  'relative inline-flex h-full shrink-0 items-center gap-2 px-2 text-sm hover:bg-[var(--surface-hover)] focus-visible:outline-offset-[-2px]',
                  speaking ? 'font-medium text-[var(--ink)]' : 'text-[var(--ink-muted)]',
                )}
              >
                <Avatar src={master.avatar} monogram={master.monogram} name={master.shortName} size="xs" eager decorative />
                {master.shortName}
                {speaking && (
                  <m.span
                    layoutId="table-rail-active-underline"
                    className="absolute inset-x-2 bottom-0 h-0.5 bg-[var(--accent)]"
                  />
                )}
              </button>
            );
          })}
        </div>

        {statusText && <span className="sr-only" role="status">{statusText}</span>}
        <button
          type="button"
          onClick={onOpenRoster}
          aria-label="调整本桌席位"
          title="调整本桌席位"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)]"
        >
          <Plus className="h-4 w-4" strokeWidth={1.6} absoluteStrokeWidth />
        </button>
      </div>
    </div>
  );
}
