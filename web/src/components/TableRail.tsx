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
  onInspectMaster: (master: MasterProfile) => void;
  onOpenRoster: () => void;
}

/**
 * Persistent hairline Table Rail anchoring "who is seated & who is responding to whom"
 * throughout the conversation, reusing Motion Primitives shared layoutId underline.
 */
export function TableRail({
  seatedMasters,
  liveTurns,
  isScheduling,
  onMentionMaster,
  onInspectMaster,
  onOpenRoster,
}: TableRailProps) {
  const activeLive = liveTurns[liveTurns.length - 1];
  const activeSpeakerId = activeLive?.masterId;

  const statusText = activeLive
    ? activeLive.replyTo
      ? `${activeLive.shortName} 正在回应 ${activeLive.replyTo.shortName}`
      : `${activeLive.shortName} 正在发言…`
    : isScheduling
      ? '正在安排发言…'
      : '点击席位快捷 @点名';

  return (
    <div className="shrink-0 border-b border-[var(--border)] bg-[var(--topbar-bg)] backdrop-blur-lg">
      <div className="mx-auto flex max-w-[740px] items-center justify-between gap-2 px-3.5 py-2 sm:px-6">
        <div className="rail-fade-mask flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {seatedMasters.map((master) => {
            const isSpeaking = master.id === activeSpeakerId;
            return (
              <m.div
                key={master.id}
                initial={{ opacity: 0, scale: 0.92, y: -3 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="relative flex shrink-0 items-center"
              >
                <button
                  type="button"
                  onClick={() => onMentionMaster(master)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onInspectMaster(master);
                  }}
                  title={`点击 @${master.shortName}（右键查看简介）`}
                  className={cn(
                    'group relative inline-flex items-center gap-2 rounded-full px-2 py-1 text-xs transition-colors',
                    isSpeaking
                      ? 'bg-[var(--accent-soft)] text-[var(--ink)]'
                      : 'text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)]',
                  )}
                >
                  <Avatar
                    src={master.avatar}
                    monogram={master.monogram}
                    name={master.shortName}
                    size="xs"
                    eager
                    decorative
                    className={cn(
                      'h-6 w-6 transition-transform group-hover:scale-105',
                      isSpeaking && 'ring-1 ring-[var(--accent)]',
                    )}
                  />
                  <span className={cn('whitespace-nowrap', isSpeaking && 'font-medium text-[var(--ink)]')}>
                    {master.shortName}
                  </span>
                  {isSpeaking && (
                    <m.span
                      layoutId="table-rail-active-underline"
                      transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                      className="absolute right-2.5 bottom-0 left-2.5 h-[2px] rounded-full bg-[var(--accent)]"
                    />
                  )}
                </button>
              </m.div>
            );
          })}

          <button
            type="button"
            onClick={onOpenRoster}
            aria-label="调整本桌入席人物"
            title="调整本桌席位（全库 40 位可自由组合）"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-dashed border-[var(--border-strong)] text-[var(--ink-muted)] transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.8} />
          </button>
        </div>

        <span className="hidden shrink-0 items-center gap-1.5 text-[11.5px] text-[var(--ink-dim)] sm:inline-flex">
          {(activeLive || isScheduling) && (
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" aria-hidden="true" />
          )}
          <span className="max-w-[190px] truncate">{statusText}</span>
        </span>
      </div>
    </div>
  );
}
