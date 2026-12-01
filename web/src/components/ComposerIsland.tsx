import { ArrowUp, Check, ChevronDown, Lock, Square } from 'lucide-react';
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
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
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
      className="shrink-0 bg-[var(--composer-fade)] px-4 pt-2 pb-[calc(16px+env(safe-area-inset-bottom,0px))] sm:px-6"
    >
      <div className="mx-auto max-w-[680px]">
        {/* Floating PromptInput Island */}
        <div className="relative">
          {/* @ 40-Figure Combobox Popover */}
          {mentionOpen && mentionMatches.length > 0 && (
            <div
              role="listbox"
              aria-label="点名全库 40 位人物"
              className="absolute right-0 bottom-[calc(100%+8px)] left-0 z-30 max-h-[264px] overflow-y-auto rounded-2xl border border-[var(--border-strong)] bg-[var(--popover-bg)] p-2 shadow-[var(--shadow-float)]"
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
                      'flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left transition-colors',
                      selected ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--surface-hover)]',
                    )}
                  >
                    <Avatar src={m.avatar} monogram={m.monogram} name={m.shortName} size="xs" eager decorative className="h-6 w-6" />
                    <span className="text-sm font-medium text-[var(--ink)]">{m.shortName}</span>
                    {isSeated && (
                      <span className="text-xs font-medium text-[var(--accent)]">
                        在席
                      </span>
                    )}
                    <span className="ml-auto truncate text-xs text-[var(--ink-dim)]">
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
            className="glass-panel rounded-2xl p-4 outline outline-[var(--border)] focus-within:outline-[var(--accent)]"
          >
            {/* Collapsible Passcode Drawer */}
            {requiresPasscode && passcodeOpen && (
              <div
                role="region"
                aria-label="访问口令"
                className="mb-2 flex flex-wrap items-center gap-2 border-b border-[var(--border)] pb-2"
              >
                <label
                  htmlFor="passcodeQuickInput"
                  className="inline-flex items-center gap-2 text-xs font-medium text-[var(--accent)]"
                >
                  <Lock className="h-4 w-4" strokeWidth={1.6} absoluteStrokeWidth />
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
                  placeholder="仅暂存于当前页面"
                  className="min-w-[144px] flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] px-2 py-1 text-xs text-[var(--ink)]"
                />
                <button
                  type="button"
                  onClick={() => {
                    onTogglePasscodeOpen(false);
                    inputRef.current?.focus();
                  }}
                  className="rounded-md px-2 py-1 text-xs font-medium hover:bg-[var(--surface-hover)]"
                >
                  完成
                </button>
              </div>
            )}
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
              placeholder="把你的问题摆上桌… 输入 @ 点名"
              className="block max-h-[144px] min-h-8 w-full resize-none border-0 bg-transparent text-base leading-6 text-[var(--ink)] placeholder:text-[var(--ink-dim)] focus:outline-none"
            />

            <div className="mt-2 flex items-center gap-2 border-t border-[var(--border)] pt-2">
              <label className="relative flex h-8 items-center rounded-md text-xs text-[var(--ink-muted)] hover:bg-[var(--surface-hover)]">
                <span className="sr-only">思考深度档位</span>
                <select
                  value={thinkingTier}
                  onChange={(event) => onChangeThinkingTier(event.target.value as ThinkingTier)}
                  className="h-full appearance-none [-webkit-appearance:none] rounded-md bg-transparent pr-6 pl-1"
                >
                  {THINKING_OPTIONS.map((option) => (
                    <option key={option.id} value={option.id} title={option.tip}>{option.label}</option>
                  ))}
                </select>
                <ChevronDown className="h-4 w-4 pointer-events-none absolute right-1" strokeWidth={1.6} absoluteStrokeWidth />
              </label>

              <button
                type="button"
                onClick={() => onChangeMode(mode === 'roundtable' ? 'parallel' : 'roundtable')}
                title={mode === 'roundtable' ? '当前：实时交锋（1 主答 + 1 接招），点击切全员齐答' : '当前：全员齐答，点击切实时交锋'}
                className="h-8 shrink-0 whitespace-nowrap rounded-md px-1 text-xs text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)]"
              >
                {mode === 'roundtable' ? '实时交锋' : '全员齐答'}
              </button>

              {requiresPasscode && (
                <button
                  type="button"
                  aria-expanded={passcodeOpen}
                  aria-controls={passcodeOpen ? 'passcodeQuickInput' : undefined}
                  aria-label={passcodeFilled ? '口令已填写' : '输入口令'}
                  title={passcodeFilled ? '口令已填写' : '输入口令'}
                  onClick={() => onTogglePasscodeOpen(!passcodeOpen)}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)]"
                >
                  {passcodeFilled
                    ? <Check className="h-4 w-4" strokeWidth={1.6} absoluteStrokeWidth />
                    : <Lock className="h-4 w-4" strokeWidth={1.6} absoluteStrokeWidth />}
                </button>
              )}

              <div className="ml-auto flex shrink-0 items-center gap-2">
                {isStreaming && (
                  <button
                    type="button"
                    onClick={onStop}
                    aria-label="停止生成"
                    title="停止生成"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--danger)] hover:bg-[var(--danger-bg)]"
                  >
                    <Square className="h-4 w-4" strokeWidth={1.6} absoluteStrokeWidth />
                  </button>
                )}
                <button
                  type="submit"
                  id="sendBtn"
                  disabled={!value.trim()}
                  aria-label="发送消息"
                  title="发送消息 (Enter)"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--ink)] text-[var(--canvas)] disabled:opacity-40"
                >
                  <ArrowUp className="h-4 w-4" strokeWidth={1.6} absoluteStrokeWidth />
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}
