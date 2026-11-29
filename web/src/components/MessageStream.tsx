import {
  Bookmark,
  Check,
  Copy,
  CornerUpLeft,
  Image as ImageIcon,
  MessageSquarePlus,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';
import type {
  LiveStreamingTurn,
  MasterId,
  MasterProfile,
  PartialRecoveryState,
  PinnedQuote,
  SessionItem,
} from '../types';
import { cn } from '../lib/utils';
import { Avatar } from './ui/Avatar';
import { Popover, PopoverContent, PopoverTrigger } from './ui/Popover';

interface MessageStreamProps {
  items: SessionItem[];
  liveTurns: LiveStreamingTurn[];
  isScheduling: boolean;
  masters: MasterProfile[];
  seatedMasters: MasterProfile[];
  pinnedQuotes: PinnedQuote[];
  highlightedTurnId: string | null;
  transientNotices: string[];
  partialRecovery: PartialRecoveryState | null | undefined;
  isStreaming: boolean;
  onInspectMaster: (master: MasterProfile) => void;
  onJumpToTurn: (turnId: string, fromTurnId?: string) => void;
  onRespondToTurn: (turn: SessionItem, responderId: MasterId) => void;
  onExpandTurn: (turn: SessionItem) => void;
  onTogglePin: (turn: SessionItem) => void;
  onOpenQuoteCard: (turn: SessionItem) => void;
  onRetryMissing: (recovery: PartialRecoveryState) => void;
}

function RichParagraphs({ text }: { text: string }) {
  const paragraphs = String(text ?? '')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  return (
    <div className="space-y-3 text-[16.5px] leading-[1.82] text-[var(--ink)]">
      {paragraphs.map((para, pIdx) => {
        const parts = para.split(/(\*\*[^*]+\*\*)/g);
        return (
          <p key={pIdx} className="m-0 whitespace-pre-wrap break-words">
            {parts.map((part, idx) =>
              part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
                <strong key={idx} className="font-semibold text-[var(--ink)]">
                  {part.slice(2, -2)}
                </strong>
              ) : (
                <span key={idx}>{part}</span>
              ),
            )}
          </p>
        );
      })}
    </div>
  );
}

export function MessageStream({
  items,
  liveTurns,
  isScheduling,
  masters,
  seatedMasters,
  pinnedQuotes,
  highlightedTurnId,
  transientNotices,
  partialRecovery,
  isStreaming,
  onInspectMaster,
  onJumpToTurn,
  onRespondToTurn,
  onExpandTurn,
  onTogglePin,
  onOpenQuoteCard,
  onRetryMissing,
}: MessageStreamProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openResponderFor, setOpenResponderFor] = useState<string | null>(null);

  const handleCopy = async (turnId: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(turnId);
      setTimeout(() => setCopiedId((prev) => (prev === turnId ? null : prev)), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="mx-auto flex max-w-[680px] flex-col gap-7 pt-2 pb-10">
      {items.map((item, idx) => {
        if (item.role === 'user') {
          return (
            <div key={item.id || `u_${idx}`} className="flex justify-end">
              <div className="max-w-[84%] rounded-2xl rounded-br-sm border border-[var(--user-block-border)] bg-[var(--user-block)] px-4 py-2.5 text-[15.5px] leading-[1.68] whitespace-pre-wrap break-words text-[var(--ink)] sm:max-w-[78%]">
                {item.content}
              </div>
            </div>
          );
        }

        if (item.role === 'divider') {
          return (
            <div
              key={item.id || `d_${idx}`}
              className="flex items-center gap-3 text-[11.5px] text-[var(--ink-dim)]"
            >
              <span className="h-px flex-1 bg-[var(--border)]" />
              <span>{item.content}</span>
              <span className="h-px flex-1 bg-[var(--border)]" />
            </div>
          );
        }

        if (item.role === 'crisis' || item.role === 'clarify') {
          const isClarify = item.role === 'clarify';
          return (
            <section
              key={item.id || `s_${idx}`}
              className={cn(
                'rounded-2xl border px-5 py-4',
                isClarify
                  ? 'border-[var(--warn-border)] bg-[var(--warn-bg)]'
                  : 'border-[var(--danger-border)] bg-[var(--danger-bg)]',
              )}
            >
              <h3
                className={cn(
                  'font-editorial m-0 mb-2 text-[16px] font-semibold',
                  isClarify ? 'text-[var(--warn)]' : 'text-[var(--danger)]',
                )}
              >
                {isClarify ? '暂停角色扮演 · 安全确认' : '暂停角色扮演 · 心理危机支持信息'}
              </h3>
              <RichParagraphs text={item.content} />
              {item.resources && item.resources.length > 0 && (
                <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[13.5px] leading-relaxed text-[var(--ink)]">
                  {item.resources.map((res, rIdx) => (
                    <li key={rIdx}>
                      <strong>
                        {res.region}｜{res.label}：
                      </strong>
                      {res.contact}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        }

        // Master editorial unboxed entry
        const master = masters.find((m) => m.id === item.masterId);
        const turnKey = item.turnId || `m_${idx}`;
        const isPinned = Boolean(item.turnId && pinnedQuotes.some((p) => p.turnId === item.turnId));
        const isHighlighted = Boolean(item.turnId && item.turnId === highlightedTurnId);
        const responderCandidates = seatedMasters.filter((m) => m.id !== item.masterId);
        const prevItem = items[idx - 1];
        const isConsecutiveMaster = prevItem?.role === 'master';

        return (
          <article
            key={turnKey}
            data-turn-id={item.turnId}
            className={cn(
              'group rounded-2xl px-1 py-1 transition-colors',
              isConsecutiveMaster && 'border-t border-[var(--border)] pt-5',
              isHighlighted && 'turn-flash',
            )}
          >
            <div className="flex items-start gap-3.5">
              <button
                type="button"
                onClick={() => master && onInspectMaster(master)}
                title={`查看 ${item.shortName || master?.shortName || ''} 资料`}
                aria-label={`查看 ${item.masterName || item.shortName || ''} 资料`}
                className="mt-0.5 shrink-0 rounded-full transition-transform hover:scale-105"
              >
                <Avatar
                  src={item.avatar || master?.avatar}
                  monogram={item.monogram || master?.monogram || '长'}
                  name={item.shortName || master?.shortName}
                  size="md"
                  eager
                  decorative
                />
              </button>

              <div className="min-w-0 flex-1">
                {/* Editorial Signature Header */}
                <div className="mb-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <button
                    type="button"
                    onClick={() => master && onInspectMaster(master)}
                    className="font-editorial text-[16px] font-semibold tracking-tight text-[var(--ink)] hover:text-[var(--accent)]"
                  >
                    {item.shortName || master?.shortName || item.masterName || '嘉宾'}
                  </button>
                  {(item.school || master?.school) && (
                    <span className="text-xs text-[var(--ink-dim)]">{item.school || master?.school}</span>
                  )}
                  {item.stanceLabel && (
                    <span className="rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--accent)]">
                      {item.stanceLabel}
                    </span>
                  )}
                  {(item.livingAuthor || master?.livingAuthor) && (
                    <span className="rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-[10.5px] text-[var(--ink-muted)]">
                      AI 风格模拟
                    </span>
                  )}
                </div>

                {/* 2-Tier Clickable Reply Quote Anchor */}
                {item.replyTo && item.replyTo.excerpt && (
                  <button
                    type="button"
                    disabled={!item.replyTo.turnId}
                    onClick={() => item.replyTo?.turnId && onJumpToTurn(item.replyTo.turnId, item.turnId)}
                    className={cn(
                      'mb-3 flex w-full flex-col gap-0.5 rounded-r-lg border-l-2 border-[var(--accent)] bg-[var(--quote-bg)] px-3 py-2 text-left transition-colors',
                      item.replyTo.turnId ? 'hover:bg-[var(--quote-hover)]' : 'cursor-default',
                    )}
                  >
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)]">
                      <CornerUpLeft className="h-3 w-3" />
                      <span>回应 {item.replyTo.shortName}</span>
                    </span>
                    <span className="line-clamp-2 text-[12.5px] leading-snug text-[var(--ink-muted)]">
                      「{item.replyTo.excerpt}」
                    </span>
                  </button>
                )}

                {/* Unboxed Editorial Prose */}
                <RichParagraphs text={item.content} />

                {item.interrupted && (
                  <div className="mt-2 inline-block rounded-md bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] text-[var(--ink-dim)]">
                    已中断（未计入后续模型上下文）
                  </div>
                )}

                {/* Inline Action Bar (prompt-kit / Vercel AI Elements pattern) */}
                {!item.interrupted && item.turnId && (
                  <div className="mt-3 flex flex-wrap items-center gap-1 opacity-100 transition-opacity sm:opacity-65 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                    {responderCandidates.length > 0 && (
                      <Popover
                        open={openResponderFor === item.turnId}
                        onOpenChange={(open) => setOpenResponderFor(open ? item.turnId ?? null : null)}
                      >
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            disabled={isStreaming}
                            className="inline-flex items-center gap-1 rounded-full border border-transparent px-2.5 py-1 text-[11.5px] text-[var(--ink-muted)] transition-colors hover:border-[var(--border)] hover:bg-[var(--surface)] hover:text-[var(--ink)] disabled:opacity-40"
                          >
                            <MessageSquarePlus className="h-3.5 w-3.5" strokeWidth={1.7} />
                            <span>请另一席回应</span>
                          </button>
                        </PopoverTrigger>
                        <PopoverContent align="start" className="w-52 p-1.5">
                          <div className="px-2 py-1 text-[11px] text-[var(--ink-dim)]">
                            指定谁针对这句接招
                          </div>
                          {responderCandidates.map((cand) => (
                            <button
                              key={cand.id}
                              type="button"
                              onClick={() => {
                                setOpenResponderFor(null);
                                onRespondToTurn(item, cand.id);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-[var(--ink)] transition-colors hover:bg-[var(--accent-soft)]"
                            >
                              <Avatar
                                src={cand.avatar}
                                monogram={cand.monogram}
                                name={cand.shortName}
                                size="xs"
                                decorative
                              />
                              <span className="font-medium">{cand.shortName}</span>
                              <span className="ml-auto truncate text-[10.5px] text-[var(--ink-dim)]">
                                {cand.school}
                              </span>
                            </button>
                          ))}
                        </PopoverContent>
                      </Popover>
                    )}

                    <button
                      type="button"
                      disabled={isStreaming}
                      onClick={() => onExpandTurn(item)}
                      className="inline-flex items-center gap-1 rounded-full border border-transparent px-2.5 py-1 text-[11.5px] text-[var(--ink-muted)] transition-colors hover:border-[var(--border)] hover:bg-[var(--surface)] hover:text-[var(--ink)] disabled:opacity-40"
                    >
                      <Sparkles className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>深入展开</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onTogglePin(item)}
                      aria-pressed={isPinned}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] transition-colors',
                        isPinned
                          ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                          : 'border-transparent text-[var(--ink-muted)] hover:border-[var(--border)] hover:bg-[var(--surface)] hover:text-[var(--ink)]',
                      )}
                    >
                      <Bookmark
                        className={cn('h-3.5 w-3.5', isPinned && 'fill-current')}
                        strokeWidth={1.7}
                      />
                      <span>{isPinned ? '已留在桌上' : '留在桌上'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenQuoteCard(item)}
                      className="inline-flex items-center gap-1 rounded-full border border-transparent px-2.5 py-1 text-[11.5px] text-[var(--ink-muted)] transition-colors hover:border-[var(--border)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                    >
                      <ImageIcon className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>摘录卡</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopy(turnKey, item.content)}
                      className="inline-flex items-center gap-1 rounded-full border border-transparent px-2.5 py-1 text-[11.5px] text-[var(--ink-muted)] transition-colors hover:border-[var(--border)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                    >
                      {copiedId === turnKey ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[var(--live)]" strokeWidth={2} />
                          <span className="text-[var(--live)]">已复制</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" strokeWidth={1.7} />
                          <span>复制</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </article>
        );
      })}

      {/* Live Streaming Turns (stable DOM node — no full-node replacement jitter) */}
      {liveTurns.map((live) => {
        const master = masters.find((m) => m.id === live.masterId);
        return (
          <article
            key={live.turnId}
            className="border-t border-[var(--border)] px-1 pt-5"
          >
            <div className="flex items-start gap-3.5">
              <Avatar
                src={master?.avatar}
                monogram={master?.monogram || '长'}
                name={live.shortName}
                size="md"
                eager
                decorative
                className="mt-0.5 ring-1 ring-[var(--accent)]/40"
              />
              <div className="min-w-0 flex-1">
                <div className="mb-1.5 flex flex-wrap items-baseline gap-2">
                  <span className="font-editorial text-[16px] font-semibold text-[var(--ink)]">
                    {live.shortName}
                  </span>
                  <span className="text-xs text-[var(--accent)]">
                    {live.replyTo ? `正在回应 ${live.replyTo.shortName}…` : '正在思考与落笔…'}
                  </span>
                </div>

                {live.replyTo && live.replyTo.excerpt && (
                  <div className="mb-3 flex flex-col gap-0.5 rounded-r-lg border-l-2 border-[var(--accent)] bg-[var(--quote-bg)] px-3 py-2 text-left">
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)]">
                      <CornerUpLeft className="h-3 w-3" />
                      <span>回应 {live.replyTo.shortName}</span>
                    </span>
                    <span className="line-clamp-2 text-[12.5px] leading-snug text-[var(--ink-muted)]">
                      「{live.replyTo.excerpt}」
                    </span>
                  </div>
                )}

                {live.text.length > 0 ? (
                  <div className="text-[16.5px] leading-[1.82] whitespace-pre-wrap break-words text-[var(--ink)]">
                    {live.text}
                    <span
                      aria-hidden="true"
                      className="ml-0.5 inline-block h-[1.05em] w-[2px] translate-y-[2px] bg-[var(--accent)]"
                    />
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-1.5 py-2" aria-label="正在生成回复">
                    <span className="thinking-dot" />
                    <span className="thinking-dot" />
                    <span className="thinking-dot" />
                  </div>
                )}
              </div>
            </div>
          </article>
        );
      })}

      {/* Initial scheduling indicator before first speaker_start */}
      {isScheduling && liveTurns.length === 0 && (
        <div className="flex items-center gap-2.5 px-1 text-xs text-[var(--ink-muted)]">
          <div className="inline-flex items-center gap-1">
            <span className="thinking-dot" />
            <span className="thinking-dot" />
            <span className="thinking-dot" />
          </div>
          <span>正在安排席间发言…</span>
        </div>
      )}

      {/* Partial Stream Recovery Banner */}
      {!isStreaming && partialRecovery && partialRecovery.missingSpeakers.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--warn-border)] bg-[var(--warn-bg)] px-4 py-3 text-xs text-[var(--warn)]">
          <span>
            上一轮有席位未能说完（
            {partialRecovery.missingSpeakers
              .map((id) => masters.find((m) => m.id === id)?.shortName || id)
              .join('、')}
            ），已完成发言已保留。
          </span>
          <button
            type="button"
            onClick={() => onRetryMissing(partialRecovery)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-border)] bg-[var(--surface)] px-3 py-1 font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--accent-contrast)]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>补发缺失席位</span>
          </button>
        </div>
      )}

      {/* Transient Error / Status Notices */}
      {transientNotices.map((msg, i) => (
        <div
          key={i}
          role="status"
          className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-2.5 text-[13px] text-[var(--danger)]"
        >
          {msg}
        </div>
      ))}
    </div>
  );
}
