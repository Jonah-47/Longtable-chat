import { Bookmark, Download, Plus, Upload, X } from 'lucide-react';
import { m } from 'motion/react';
import { useRef } from 'react';
import type {
  ChatSession,
  MasterProfile,
  RoomId,
  RoomProfile,
  ThemeChoice,
} from '../types';
import { cn } from '../lib/utils';
import { Avatar } from './ui/Avatar';

interface SidebarProps {
  open: boolean;
  rooms: RoomProfile[];
  currentRoomId: RoomId;
  roomActiveMasterIds: Record<RoomId, string[]>;
  masters: MasterProfile[];
  sessions: ChatSession[];
  currentSessionId: string | null;
  theme: ThemeChoice;
  disclaimer: string;
  onClose: () => void;
  onSwitchRoom: (roomId: RoomId) => void;
  onSelectSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
  onNewSession: () => void;
  onChangeTheme: (theme: ThemeChoice) => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
}

export function Sidebar({
  open,
  rooms,
  currentRoomId,
  roomActiveMasterIds,
  masters,
  sessions,
  currentSessionId,
  theme,
  disclaimer,
  onClose,
  onSwitchRoom,
  onSelectSession,
  onDeleteSession,
  onNewSession,
  onChangeTheme,
  onExportBackup,
  onImportBackup,
}: SidebarProps) {
  const importRef = useRef<HTMLInputElement>(null);
  const currentRoom = rooms.find((r) => r.id === currentRoomId);
  const roomSessions = sessions.filter((s) => s.roomId === currentRoomId);

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-30 bg-[var(--overlay)] backdrop-blur-xs lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="四张主题长桌与会话管理"
        className={cn(
          'flex w-[276px] shrink-0 flex-col overflow-hidden border-r border-[var(--border)] bg-[var(--sidebar)]',
          'fixed inset-y-0 left-0 z-40 transition-transform duration-200 ease-out lg:static lg:translate-x-0',
          open ? 'translate-x-0 shadow-[var(--shadow-float)]' : '-translate-x-full pointer-events-none lg:pointer-events-auto',
        )}
      >
        {/* 4 Tables */}
        <section className="shrink-0 border-b border-[var(--border)] px-3 py-3.5">
          <div className="mb-2 flex items-center justify-between px-2">
            <h2 className="m-0 text-[11px] font-semibold tracking-[0.08em] text-[var(--ink-muted)] uppercase">
              长桌频道
            </h2>
            <span className="text-[11px] text-[var(--ink-dim)]">40 位人物</span>
          </div>

          <div role="tablist" aria-label="选择主题桌" className="flex flex-col gap-1">
            {rooms.map((room) => {
              const isActive = room.id === currentRoomId;
              const previewIds = (roomActiveMasterIds[room.id] || room.defaultMasterIds).slice(0, 3);
              const latest = sessions.find((s) => s.roomId === room.id && s.items.length > 0);
              const domainCount =
                room.domain === 'crossover'
                  ? '自由混搭'
                  : `${masters.filter((m) => m.domain === room.domain).length} 人`;

              return (
                <button
                  key={room.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => onSwitchRoom(room.id)}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-all',
                    isActive
                      ? 'bg-[var(--surface)] shadow-[var(--shadow-card)]'
                      : 'hover:bg-[var(--surface-hover)]',
                  )}
                >
                  <span className="flex w-[50px] shrink-0 items-center -space-x-2" aria-hidden="true">
                    {previewIds.map((id) => {
                      const m = masters.find((x) => x.id === id);
                      if (!m) return null;
                      return (
                        <Avatar
                          key={id}
                          src={m.avatar}
                          monogram={m.monogram}
                          name={m.shortName}
                          size="xs"
                          eager
                          decorative
                          className={cn(
                            'h-6 w-6 ring-2',
                            isActive ? 'ring-[var(--surface)]' : 'ring-[var(--sidebar)]',
                          )}
                        />
                      );
                    })}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-editorial text-[14px] font-semibold text-[var(--ink)]">
                        {room.name}
                      </span>
                      <span className="shrink-0 text-[10.5px] text-[var(--ink-dim)]">{domainCount}</span>
                    </div>
                    <div className="truncate text-[11.5px] text-[var(--ink-muted)]">
                      {latest ? latest.title : room.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Session Archive for Current Table */}
        <section className="min-h-0 flex-1 overflow-y-auto px-3 py-3.5">
          <div className="mb-2 flex items-center justify-between px-2">
            <h2 className="m-0 text-[11px] font-semibold tracking-[0.08em] text-[var(--ink-muted)] uppercase">
              {currentRoom?.name || '本桌'}记录
            </h2>
            <button
              type="button"
              onClick={onNewSession}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)]"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              <span>新对话</span>
            </button>
          </div>

          {roomSessions.length === 0 ? (
            <p className="px-2 text-xs text-[var(--ink-dim)]">暂无本桌记录</p>
          ) : (
            <div className="flex flex-col gap-1">
              {roomSessions.map((session) => {
                const isActive = session.id === currentSessionId;
                return (
                  <div
                    key={session.id}
                    className={cn(
                      'group flex items-center gap-1.5 rounded-xl px-2.5 py-2 transition-all',
                      isActive
                        ? 'bg-[var(--surface)] shadow-[var(--shadow-card)]'
                        : 'hover:bg-[var(--surface-hover)]',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectSession(session.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="block truncate text-[13px] font-medium text-[var(--ink)]">
                        {session.title}
                      </span>
                      <span className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--ink-dim)]">
                        <span>{session.items.length} 条记录</span>
                        {session.pinnedQuotes.length > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-[var(--accent)]">
                            <Bookmark className="h-2.5 w-2.5 fill-current" />
                            {session.pinnedQuotes.length}
                          </span>
                        )}
                      </span>
                    </button>

                    <button
                      type="button"
                      aria-label={`删除会话 ${session.title}`}
                      title="删除此会话"
                      onClick={() => onDeleteSession(session.id)}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--ink-dim)] opacity-60 transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] hover:opacity-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Footer: Archive JSON Backup/Import + Theme Switcher + Disclaimer */}
        <footer className="shrink-0 space-y-3 border-t border-[var(--border)] bg-[var(--sidebar)] px-3.5 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--ink-muted)]">光线</span>
            <div
              role="group"
              aria-label="界面光线主题"
              className="relative inline-flex rounded-full border border-[var(--border)] bg-[var(--surface-muted)] p-0.5"
            >
              {(
                [
                  { id: 'paper', label: '暖纸白昼' },
                  { id: 'vienna', label: '维也纳暗夜' },
                ] as const
              ).map((opt) => {
                const active = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangeTheme(opt.id)}
                    className={cn(
                      'relative z-10 rounded-full px-2.5 py-1 text-[11.5px] transition-colors',
                      active ? 'font-medium text-[var(--ink)]' : 'text-[var(--ink-muted)]',
                    )}
                  >
                    {active && (
                      <m.span
                        layoutId="sidebar-theme-pill"
                        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        className="absolute inset-0 -z-10 rounded-full bg-[var(--surface)] shadow-[var(--shadow-card)]"
                      />
                    )}
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onExportBackup}
              className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-[11.5px] text-[var(--ink-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>导出备份</span>
            </button>
            <button
              type="button"
              onClick={() => importRef.current?.click()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-[11.5px] text-[var(--ink-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
            >
              <Upload className="h-3.5 w-3.5 shrink-0" />
              <span>导入归档</span>
            </button>
            <input
              ref={importRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportBackup(file);
                e.target.value = '';
              }}
            />
          </div>

          <p className="m-0 text-[10.5px] leading-[1.52] text-[var(--ink-dim)]">{disclaimer}</p>
        </footer>
      </aside>
    </>
  );
}
