import { Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { MasterProfile, SessionItem, ThemeChoice } from '../types';
import { cn } from '../lib/utils';
import { ModalSheet } from './ui/ModalSheet';

interface QuoteCardModalProps {
  turn: SessionItem | null;
  master: MasterProfile | null;
  roomName: string;
  initialTheme: ThemeChoice;
  initialNote?: string;
  onClose: () => void;
}

export function QuoteCardModal({
  turn,
  master,
  roomName,
  initialTheme,
  initialNote,
  onClose,
}: QuoteCardModalProps) {
  const [cardTheme, setCardTheme] = useState<ThemeChoice>(initialTheme);
  const [note, setNote] = useState(initialNote || '');
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);

  useEffect(() => {
    if (turn) {
      setCardTheme(initialTheme);
      setNote(initialNote || '');
    }
  }, [turn, initialTheme, initialNote]);

  useEffect(() => {
    if (!turn) return;
    let cancelled = false;
    setRendering(true);
    import('../lib/quoteCard')
      .then(({ renderQuoteCardDataUrl }) =>
        renderQuoteCardDataUrl({
          speakerName: turn.shortName || master?.shortName || turn.masterName || '嘉宾',
          school: turn.school || master?.school || '',
          avatar: turn.avatar || master?.avatar,
          monogram: turn.monogram || master?.monogram || '长',
          content: turn.content,
          replyTo: turn.replyTo
            ? { shortName: turn.replyTo.shortName, excerpt: turn.replyTo.excerpt }
            : undefined,
          userNote: note.trim() || undefined,
          roomName,
          theme: cardTheme,
        }),
      )
      .then((url) => {
        if (!cancelled) {
          setDataUrl(url);
          setRendering(false);
        }
      })
      .catch(() => {
        if (!cancelled) setRendering(false);
      });

    return () => {
      cancelled = true;
    };
  }, [turn, master, roomName, cardTheme, note]);

  const handleDownload = () => {
    if (!dataUrl || !turn) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `longtable-quote-${turn.shortName || 'card'}.png`;
    a.click();
  };

  return (
    <ModalSheet
      open={Boolean(turn)}
      onOpenChange={(open) => !open && onClose()}
      title="长桌摘录卡"
      description="1080×1350 超清书页竖卡 · 仅包含你选中的片段与 AI 沙龙摘录标识"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface-muted)] p-1 text-xs">
            {(
              [
                { id: 'paper', label: '暖纸版' },
                { id: 'vienna', label: '暗夜版' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setCardTheme(opt.id)}
                className={cn(
                  'whitespace-nowrap rounded-full px-2 py-1 transition-colors',
                  cardTheme === opt.id
                    ? 'bg-[var(--surface)] font-medium text-[var(--ink)] shadow-xs'
                    : 'text-[var(--ink-muted)]',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={!dataUrl || rendering}
            onClick={handleDownload}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-[var(--ink)] px-2 py-2 sm:px-4 text-xs font-medium text-[var(--canvas)] disabled:opacity-40"
          >
            <Download className="h-4 w-4" strokeWidth={1.6} absoluteStrokeWidth />
            <span>导出超清 PNG</span>
          </button>
        </div>
      }
    >
      <div className="space-y-4 p-4">
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={38}
          placeholder="可选：在卡片底部加一行自己的批注…"
          className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--canvas)] px-4 py-2 text-xs text-[var(--ink)]"
        />

        <div className="flex justify-center overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-4">
          {dataUrl ? (
            <img
              src={dataUrl}
              alt="长桌摘录卡预览"
              className="max-h-[420px] w-auto rounded-lg shadow-[var(--shadow-card)]"
            />
          ) : (
            <div className="flex h-[320px] items-center justify-center text-xs text-[var(--ink-dim)]">
              正在排版超清书页卡…
            </div>
          )}
        </div>
      </div>
    </ModalSheet>
  );
}
