import { ArrowUp, Check, Lock, Square } from 'lucide-react';
import { m } from 'motion/react';
import { type RefObject, useEffect, useMemo, useState } from 'react';
import type { ChatMode, MasterProfile, ThinkingTier } from '../types';
import { cn, DOMAIN_LABELS } from '../lib/utils';
import { Avatar } from './ui/Avatar';

interface ComposerIslandProps {
  value: string;
  onChange: (val: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  isStreaming: boolean;
  thinkingTier: ThinkingTier;
  onChangeThinkingTier: (tier: ThinkingTier) => void;
  mode: ChatMode;
  onChangeMode: (mode: ChatMode) => void;
  seatedMasters: MasterProfile[];
  allMasters: MasterProfile[];
  requiresPasscode: boolean;
  passcode: string;
  passcodeOpen: boolean;
  onTogglePasscodeOpen: (open: boolean) => void;
  onChangePasscode: (code: string) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  passcodeInputRef: RefObject<HTMLInputElement | null>;
}

const THINKING_OPTIONS: Array<{ id: ThinkingTier; label: string; tip: string }> = [
  { id: 'quick', label: '随谈', tip: '快速轻聊（低思考档位）' },
  { id: 'balanced', label: '深谈', tip: '速度与深度均衡（推荐）' },
  { id: 'deep', label: '研读', tip: '高思考深度推敲（略慢）' },
];

export function ComposerIsland({
  value,
  onChange,
  onSubmit,
  onStop,
  isStreaming,
  thinkingTier,
  onChangeThinkingTier,
  mode,
  onChangeMode,
  seatedMasters,
  allMasters,
  requiresPasscode,
  passcode,
  passcodeOpen,
  onTogglePasscodeOpen,
  onChangePasscode,
  inputRef,
  passcodeInputRef,
}: ComposerIslandProps) {
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');
  const [mentionStart, setMentionStart] = useState(-1);
  const [mentionIdx, setMentionIdx] = useState(0);

  // Auto-resize textarea
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 148)}px`;
  }, [value, inputRef]);

  const mentionMatches = useMemo(() => {
    if (!mentionOpen) return [];
    const q = mentionQuery.toLowerCase();
    const seatedSet = new Set(seatedMasters.map((m) => m.id));
    return allMasters
      .filter((m) => {
        if (!q) return true;
        const hay = [m.shortName, m.name, m.englishName, ...m.aliases, ...m.notableWorks]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        const aS = seatedSet.has(a.id) ? 1 : 0;
        const bS = seatedSet.has(b.id) ? 1 : 0;
        if (bS !== aS) return bS - aS;
        return a.shortName.localeCompare(b.shortName, 'zh-CN');
      })
      .slice(0, 8);
  }, [mentionOpen, mentionQuery, allMasters, seatedMasters]);

  const detectMention = (nextVal: string, cursor: number) => {
    const before = nextVal.slice(0, cursor);
    const match = /(?:^|[\s，。！？、,.;:()（）【】「」"'])@([^\s@]{0,16})$/.exec(before);
    if (!match) {
      setMentionOpen(false);
      setMentionStart(-1);
      return;
    }
    setMentionQuery(match[1] ?? '');
    setMentionStart(cursor - (match[1]?.length ?? 0) - 1);
    setMentionIdx(0);
    setMentionOpen(true);
  };

  const applyMention = (master: MasterProfile) => {
    const el = inputRef.current;
    if (!el || mentionStart < 0) return;
    const cursor = el.selectionStart ?? value.length;
    const before = value.slice(0, mentionStart);
    const after = value.slice(cursor);
    const inserted = `@${master.shortName} `;
    const nextVal = `${before}${inserted}${after}`;
    onChange(nextVal);
    setMentionOpen(false);
    setMentionStart(-1);
    requestAnimationFrame(() => {
      el.focus();
      const pos = before.length + inserted.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const passcodeFilled = Boolean(passcode.trim());

  return (
    <section
      aria-label="发言输入区"
      className="shrink-0 bg-[var(--composer-fade)] px-3 pt-2 pb-[calc(14px+env(safe-area-inset-bottom,0px))] sm:px-6"
    >
      <div className="mx-auto max-w-[680px]">
        {/* Collapsible Passcode Drawer */}
        {requiresPasscode && passcodeOpen && (
          <div
            role="region"
            aria-label="访问口令"
            className="mb-2.5 flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--accent-border)] bg-[var(--surface)] px-3.5 py-2 shadow-[var(--shadow-card)]"
          >
            <label
              htmlFor="passcodeQuickInput"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)]"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>访问口令</span>
            </label>
            <input
              ref={passcodeInputRef}
              id="passcodeQuickInput"
              type="password"
              autoComplete="off"
              value={passcode}
              onChange={(e) => onChangePasscode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  onTogglePasscodeOpen(false);
                  inputRef.current?.focus();
                }
              }}
              placeholder="输入访问口令（仅暂存当前页面内存）"
              className="min-w-[150px] flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] px-2.5 py-1 text-xs text-[var(--ink)]"
            />
            <span className="text-[11px] text-[var(--ink-dim)]">
              {passcodeFilled ? '已填写（仅存内存）' : '未填写'}
            </span>
            <button
              type="button"
              onClick={() => {
                onTogglePasscodeOpen(false);
                inputRef.current?.focus();
              }}
              className="rounded-full bg-[var(--ink)] px-3 py-1 text-xs font-medium text-[var(--canvas)]"
            >
              完成
            </button>
          </div>
        )}

        {/* Floating PromptInput Island */}
        <div className="relative">
          {/* @ 40-Figure Combobox Popover */}
          {mentionOpen && mentionMatches.length > 0 && (
            <div
              role="listbox"
              aria-label="点名全库 40 位人物"
              className="absolute right-0 bottom-[calc(100%+8px)] left-0 z-30 max-h-[264px] overflow-y-auto rounded-2xl border border-[var(--border-strong)] bg-[var(--popover-bg)] p-1.5 shadow-[var(--shadow-float)] backdrop-blur-xl"
            >
              {mentionMatches.map((m, idx) => {
                const isSeated = seatedMasters.some((s) => s.id === m.id);
                const selected = idx === mentionIdx;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applyMention(m);
                    }}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition-colors',
                      selected ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--surface-hover)]',
                    )}
                  >
                    <Avatar src={m.avatar} monogram={m.monogram} name={m.shortName} size="xs" eager decorative className="h-6 w-6" />
                    <span className="text-[13.5px] font-medium text-[var(--ink)]">{m.shortName}</span>
                    {isSeated && (
                      <span className="rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                        在席
                      </span>
                    )}
                    <span className="ml-auto truncate text-[11px] text-[var(--ink-dim)]">
                      {DOMAIN_LABELS[m.domain]} · {m.school}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit();
            }}
            className="rounded-3xl border border-[var(--border-strong)] bg-[var(--surface)] px-4 pt-3 pb-2.5 shadow-[var(--shadow-float)] transition-shadow focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent-soft)]"
          >
            <textarea
              ref={inputRef}
              id="messageInput"
              rows={1}
              maxLength={4000}
              value={value}
              onChange={(e) => {
                onChange(e.target.value);
                detectMention(e.target.value, e.target.selectionStart ?? e.target.value.length);
              }}
              onBlur={() => setTimeout(() => setMentionOpen(false), 120)}
              onKeyDown={(e) => {
                if (mentionOpen && mentionMatches.length > 0) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setMentionIdx((i) => (i + 1) % mentionMatches.length);
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setMentionIdx((i) => (i - 1 + mentionMatches.length) % mentionMatches.length);
                    return;
                  }
                  if ((e.key === 'Enter' || e.key === 'Tab') && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    const picked = mentionMatches[mentionIdx];
                    if (picked) applyMention(picked);
                    return;
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setMentionOpen(false);
                    return;
                  }
                }
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  onSubmit();
                }
              }}
              placeholder="把你的问题摆上桌…（输入 @ 可点名全库 40 位人物，Enter 发送）"
              className="block max-h-[148px] min-h-[28px] w-full resize-none border-0 bg-transparent text-[15.5px] leading-[1.55] text-[var(--ink)] placeholder:text-[var(--ink-dim)] focus:outline-none"
            />

            {/* Bottom Control Strip inside the Island */}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2">
              <div className="flex flex-wrap items-center gap-2">
                {/* Thinking Tier Segmented Pill (Motion Primitives Animated Background) */}
                <div
                  role="group"
                  aria-label="思考深度档位"
                  className="relative inline-flex rounded-full border border-[var(--border)] bg-[var(--surface-muted)] p-0.5"
                >
                  {THINKING_OPTIONS.map((opt) => {
                    const active = thinkingTier === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        title={opt.tip}
                        onClick={() => onChangeThinkingTier(opt.id)}
                        className={cn(
                          'relative z-10 rounded-full px-2.5 py-0.5 text-[11.5px] transition-colors',
                          active ? 'font-medium text-[var(--ink)]' : 'text-[var(--ink-muted)] hover:text-[var(--ink)]',
                        )}
                      >
                        {active && (
                          <m.span
                            layoutId="composer-thinking-pill"
                            transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                            className="absolute inset-0 -z-10 rounded-full bg-[var(--surface)] shadow-[var(--shadow-card)]"
                          />
                        )}
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {/* Roundtable / Parallel compact toggle */}
                <button
                  type="button"
                  onClick={() => onChangeMode(mode === 'roundtable' ? 'parallel' : 'roundtable')}
                  title={mode === 'roundtable' ? '当前：实时交锋（1 主答 + 1 接招），点击切全员齐答' : '当前：全员齐答，点击切实时交锋'}
                  className="rounded-full border border-[var(--border)] bg-[var(--canvas)] px-2.5 py-0.5 text-[11.5px] text-[var(--ink-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
                >
                  {mode === 'roundtable' ? '实时交锋' : '全员齐答'}
                </button>

                {/* Collapsible Passcode Pill */}
                {requiresPasscode && (
                  <button
                    type="button"
                    id="passcodePillBtn"
                    aria-expanded={passcodeOpen}
                    onClick={() => onTogglePasscodeOpen(!passcodeOpen)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium transition-colors',
                      passcodeFilled
                        ? 'border-[var(--live)]/35 bg-[var(--live-soft)] text-[var(--live)]'
                        : 'border-[var(--border)] bg-[var(--canvas)] text-[var(--ink-muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]',
                    )}
                  >
                    {passcodeFilled ? <Check className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                    <span>{passcodeFilled ? '口令已填' : '输入口令'}</span>
                  </button>
                )}
              </div>

              {/* Send / Stop Controls */}
              <div className="ml-auto flex items-center gap-1.5">
                {isStreaming && (
                  <button
                    type="button"
                    onClick={onStop}
                    aria-label="停止生成"
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 py-1 text-xs font-medium text-[var(--danger)]"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    <span>停止</span>
                  </button>
                )}
                <button
                  type="submit"
                  id="sendBtn"
                  disabled={!value.trim()}
                  aria-label="发送消息"
                  title="发送消息 (Enter)"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--ink)] text-[var(--canvas)] transition-transform hover:scale-105 active:scale-95 disabled:opacity-35 disabled:hover:scale-100"
                >
                  <ArrowUp className="h-4 w-4" strokeWidth={2.2} />
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}
