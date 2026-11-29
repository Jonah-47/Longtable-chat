import { Bookmark, CornerDownRight, Pencil, X } from 'lucide-react';
import { useState } from 'react';
import type { PinnedQuote } from '../types';
import { makeExcerpt } from '../lib/utils';

interface PinnedBarProps {
  pinnedQuotes: PinnedQuote[];
  onJumpToTurn: (turnId: string) => void;
  onContinueQuote: (quote: PinnedQuote) => void;
  onUpdateNote: (pinId: string, note: string) => void;
  onRemovePin: (pinId: string) => void;
}

/**
 * "留在桌上" — tabletop pinned quotes serving simultaneously as a lightweight bookmark,
 * a return-visit re-entry point, and high-priority model context.
 */
export function PinnedBar({
  pinnedQuotes,
  onJumpToTurn,
  onContinueQuote,
  onUpdateNote,
  onRemovePin,
}: PinnedBarProps) {
  const [expanded, setExpanded] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');

  if (pinnedQuotes.length === 0) return null;

  const visiblePins = expanded ? pinnedQuotes : pinnedQuotes.slice(0, 1);

  return (
    <div className="shrink-0 border-b border-[var(--border)] bg-[var(--surface)]/80 backdrop-blur-md">
      <div className="mx-auto max-w-[740px] px-4 py-2 sm:px-6">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--accent)]">
            <Bookmark className="h-3.5 w-3.5 fill-current" strokeWidth={1.7} />
            <span>留在桌上（{pinnedQuotes.length}）</span>
          </div>
          {pinnedQuotes.length > 1 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="text-[11.5px] text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
            >
              {expanded ? '收起' : `展开全部 ${pinnedQuotes.length} 条`}
            </button>
          )}
        </div>

        <div className="mt-1.5 flex flex-col gap-1.5">
          {visiblePins.map((pin) => {
            const isEditing = editingId === pin.id;
            return (
              <div
                key={pin.id}
                className="flex flex-col gap-1 rounded-xl border border-[var(--border)] bg-[var(--canvas)]/75 px-3 py-2 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onJumpToTurn(pin.turnId)}
                    className="min-w-0 flex-1 text-left transition-colors hover:text-[var(--accent)]"
                  >
                    <span className="font-editorial font-semibold text-[var(--ink)]">
                      {pin.speakerName}
                    </span>
                    <span className="mx-1 text-[var(--ink-dim)]">·</span>
                    <span className="text-[var(--ink-muted)]">「{makeExcerpt(pin.content, 68)}」</span>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onContinueQuote(pin)}
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--accent-contrast)]"
                    >
                      <CornerDownRight className="h-3 w-3" />
                      <span>续聊这点</span>
                    </button>
                    <button
                      type="button"
                      aria-label="编辑桌上批注"
                      title="加一行自己的追问或批注"
                      onClick={() => {
                        setEditingId(pin.id);
                        setDraftNote(pin.note || '');
                      }}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--ink-dim)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)]"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      aria-label="从桌上移除"
                      title="从桌上移除"
                      onClick={() => onRemovePin(pin.id)}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--ink-dim)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {isEditing ? (
                  <form
                    className="mt-1 flex items-center gap-1.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      onUpdateNote(pin.id, draftNote.trim());
                      setEditingId(null);
                    }}
                  >
                    <input
                      type="text"
                      value={draftNote}
                      onChange={(e) => setDraftNote(e.target.value)}
                      maxLength={120}
                      placeholder="写一行你想继续追问的话…"
                      autoFocus
                      className="min-w-0 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1 text-xs text-[var(--ink)]"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-contrast)]"
                    >
                      保存
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="rounded-lg px-2 py-1 text-[11px] text-[var(--ink-muted)] hover:bg-[var(--surface-hover)]"
                    >
                      取消
                    </button>
                  </form>
                ) : pin.note ? (
                  <p className="m-0 pl-0.5 text-[11.5px] text-[var(--ink-dim)]">
                    批注：{pin.note}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
