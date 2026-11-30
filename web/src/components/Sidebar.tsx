import { Archive, Download, Plus, Settings, Upload, X } from 'lucide-react';
import { useRef } from 'react';
import type { ChatSession, MasterProfile, RoomId, RoomProfile } from '../types';
import { cn } from '../lib/utils';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from './ui/Popover';

interface SidebarProps {
  open: boolean;
  rooms: RoomProfile[];
  currentRoomId: RoomId;
  masters: MasterProfile[];
  sessions: ChatSession[];
  currentSessionId: string | null;
  onClose: () => void;
  onSwitchRoom: (roomId: RoomId) => void;
  onSelectSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
  onNewSession: () => void;
  onOpenSettings: () => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
}

const footerAction = 'flex min-h-8 items-center gap-2 rounded-md px-2 py-1 text-sm text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)]';

export function Sidebar({
  open,
  rooms,
  currentRoomId,
  masters,
  sessions,
  currentSessionId,
  onClose,
  onSwitchRoom,
  onSelectSession,
  onDeleteSession,
  onNewSession,
  onOpenSettings,
  onExportBackup,
  onImportBackup,
}: SidebarProps) {
  const importRef = useRef<HTMLInputElement>(null);
  const roomSessions = sessions.filter((session) => session.roomId === currentRoomId);

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-30 bg-[var(--overlay)] lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="长桌与会话"
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-[240px] shrink-0 flex-col overflow-hidden border-r border-[var(--border)] bg-[var(--sidebar)] transition-transform lg:visible lg:static lg:translate-x-0',
          open ? 'translate-x-0 shadow-[var(--shadow-float)] lg:shadow-none' : 'invisible -translate-x-full',
        )}
      >
        <nav aria-label="选择主题桌" className="border-b border-[var(--border)] p-4">
          {rooms.map((room) => {
            const active = room.id === currentRoomId;
            const count = room.domain === 'crossover'
              ? masters.length
              : masters.filter((master) => master.domain === room.domain).length;

            return (
              <button
                key={room.id}
                type="button"
                aria-current={active ? 'true' : undefined}
                onClick={() => onSwitchRoom(room.id)}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-[var(--surface-hover)]',
                  active ? 'bg-[var(--surface)] font-medium text-[var(--ink)]' : 'text-[var(--ink-muted)]',
                )}
              >
                <span>{room.name}</span>
                <span className="text-xs text-[var(--ink-dim)]" aria-label={`${count} 位可选人物`}>{count}</span>
              </button>
            );
          })}
        </nav>

        <section aria-label="最近对话" className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="mb-2 flex items-center justify-between gap-2 px-2">
            <h2 className="text-xs text-[var(--ink-dim)]">最近对话</h2>
            <button
              type="button"
              onClick={onNewSession}
              className="inline-flex items-center gap-1 rounded-md py-1 text-xs font-medium text-[var(--accent)] hover:underline"
            >
              <Plus className="h-4 w-4" strokeWidth={1.6} absoluteStrokeWidth />
              新对话
            </button>
          </div>

          {roomSessions.length === 0 && (
            <p className="px-2 text-xs text-[var(--ink-dim)]">暂无本桌记录</p>
          )}
          {roomSessions.map((session) => (
            <div
              key={session.id}
              className={cn(
                'group flex min-h-8 items-center gap-2 rounded-md px-2 hover:bg-[var(--surface-hover)]',
                session.id === currentSessionId && 'bg-[var(--surface)]',
              )}
            >
              <button
                type="button"
                aria-current={session.id === currentSessionId ? 'true' : undefined}
                onClick={() => onSelectSession(session.id)}
                title={session.title}
                className="min-w-0 flex-1 truncate py-1 text-left text-sm"
              >
                {session.title}
              </button>
              <button
                type="button"
                aria-label={`删除会话 ${session.title}`}
                title="删除此会话"
                onClick={() => onDeleteSession(session.id)}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--ink-dim)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100"
              >
                <X className="h-4 w-4" strokeWidth={1.6} absoluteStrokeWidth />
              </button>
            </div>
          ))}
        </section>

        <footer className="flex shrink-0 items-center gap-2 border-t border-[var(--border)] p-4">
          <Popover>
            <PopoverTrigger asChild>
              <button type="button" className={footerAction}>
                <Archive className="h-4 w-4" strokeWidth={1.6} absoluteStrokeWidth />
                备份
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-40">
              <PopoverClose asChild>
                <button type="button" onClick={onExportBackup} className={cn(footerAction, 'w-full')}>
                  <Download className="h-4 w-4" strokeWidth={1.6} absoluteStrokeWidth />
                  导出备份
                </button>
              </PopoverClose>
              <PopoverClose asChild>
                <button type="button" onClick={() => importRef.current?.click()} className={cn(footerAction, 'w-full')}>
                  <Upload className="h-4 w-4" strokeWidth={1.6} absoluteStrokeWidth />
                  导入备份
                </button>
              </PopoverClose>
            </PopoverContent>
          </Popover>
          <input
            ref={importRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onImportBackup(file);
              event.target.value = '';
            }}
          />
          <button type="button" onClick={onOpenSettings} className={footerAction}>
            <Settings className="h-4 w-4" strokeWidth={1.6} absoluteStrokeWidth />
            设置
          </button>
          <button type="button" onClick={onClose} aria-label="关闭侧栏" className={cn(footerAction, 'ml-auto lg:hidden')}>
            <X className="h-4 w-4" strokeWidth={1.6} absoluteStrokeWidth />
          </button>
        </footer>
      </aside>
    </>
  );
}
