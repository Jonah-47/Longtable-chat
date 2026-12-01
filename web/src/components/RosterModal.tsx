import { Check, Info, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { DomainId, MasterId, MasterProfile, RoomProfile } from '../types';
import { cn, DOMAIN_LABELS } from '../lib/utils';
import { Avatar } from './ui/Avatar';
import { ModalSheet } from './ui/ModalSheet';

interface RosterModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  room: RoomProfile | null;
  crossoverRoom: RoomProfile | null;
  masters: MasterProfile[];
  activeMasterIds: MasterId[];
  onChangeActiveIds: (ids: MasterId[]) => void;
  onInspectMaster: (master: MasterProfile, trigger: HTMLElement) => void;
}

const MAX_SEATS = 5;

export function RosterModal({
  open,
  onOpenChange,
  room,
  crossoverRoom,
  masters,
  activeMasterIds,
  onChangeActiveIds,
  onInspectMaster,
}: RosterModalProps) {
  const [domain, setDomain] = useState<'all' | DomainId>('all');
  const [query, setQuery] = useState('');
  const [limitNotice, setLimitNotice] = useState('');

  useEffect(() => {
    if (open) {
      setDomain(room && room.domain !== 'crossover' ? room.domain : 'all');
      setQuery('');
      setLimitNotice('');
    }
  }, [open, room]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return masters.filter((m) => {
      if (domain !== 'all' && m.domain !== domain) return false;
      if (!q) return true;
      const hay = [m.name, m.shortName, m.englishName, m.school, ...m.aliases, ...m.notableWorks]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [masters, domain, query]);

  const toggleMaster = (id: MasterId) => {
    setLimitNotice('');
    if (activeMasterIds.includes(id)) {
      if (activeMasterIds.length <= 1) {
        setLimitNotice('每桌至少保留 1 位在席人物');
        return;
      }
      onChangeActiveIds(activeMasterIds.filter((x) => x !== id));
    } else {
      if (activeMasterIds.length >= MAX_SEATS) {
        setLimitNotice(`最多同时入席 ${MAX_SEATS} 位，请先取消一位`);
        return;
      }
      onChangeActiveIds([...activeMasterIds, id]);
    }
  };

  return (
    <ModalSheet
      open={open}
      onOpenChange={onOpenChange}
      wide
      title={`调整「${room?.name || '长桌'}」席位`}
      description="全库 40 位跨领域人物自由组合 · 每桌最多同时入席 5 位"
      footer={
        <>
          <button
            type="button"
            onClick={() => {
              setLimitNotice('');
              if (room) onChangeActiveIds([...room.defaultMasterIds]);
            }}
            className="rounded-full border border-[var(--border-strong)] bg-[var(--canvas)] px-4 py-2 text-xs font-medium text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
          >
            恢复本桌默认
          </button>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-full bg-[var(--ink)] px-4 py-2 text-xs font-medium text-[var(--canvas)]"
          >
            完成
          </button>
        </>
      }
    >
      {/* Toolbar: Domain Tabs + Search Combobox + Presets */}
      <div className="sticky top-0 z-10 space-y-2 border-b border-[var(--border)] bg-[var(--popover-bg)] px-4 py-4">
        <div role="tablist" aria-label="按领域筛选" className="flex flex-wrap gap-2">
          {(
            [
              { id: 'all', label: `全部 ${masters.length}` },
              {
                id: 'psychology',
                label: `心理学 ${masters.filter((m) => m.domain === 'psychology').length}`,
              },
              {
                id: 'philosophy',
                label: `哲学 ${masters.filter((m) => m.domain === 'philosophy').length}`,
              },
              {
                id: 'literature',
                label: `文学 ${masters.filter((m) => m.domain === 'literature').length}`,
              },
            ] as const
          ).map((tab) => {
            const active = domain === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setDomain(tab.id)}
                className={cn(
                  'rounded-full border px-4 py-1 text-xs transition-colors',
                  active
                    ? 'border-[var(--ink)] bg-[var(--ink)] font-medium text-[var(--canvas)]'
                    : 'border-[var(--border)] bg-[var(--canvas)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative flex items-center">
          <Search className="h-4 w-4 pointer-events-none absolute left-2 text-[var(--ink-dim)]" strokeWidth={1.6} absoluteStrokeWidth />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索姓名、英文名、学派或代表作（如 加缪、雪国、村上）…"
            aria-label="搜索人物"
            className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--canvas)] py-2 pr-4 pl-8 text-sm text-[var(--ink)] placeholder:text-[var(--ink-dim)]"
          />
        </div>

        {crossoverRoom?.presets && (room?.id === 'crossover' || domain === 'all') && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[var(--ink-dim)]">精选组合：</span>
            {crossoverRoom.presets.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setLimitNotice('');
                  onChangeActiveIds([...p.masterIds]);
                }}
                className="rounded-full border border-[var(--border)] bg-[var(--canvas)] px-2 py-1 text-xs text-[var(--ink-muted)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)]"
              >
                {p.label}
              </button>
            ))}
          </div>
        )}

        {/* Live Seated Pills */}
        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-[var(--ink-muted)]">
          <span>
            已入席 {activeMasterIds.length}/{MAX_SEATS}：
          </span>
          {activeMasterIds.map((id) => {
            const m = masters.find((x) => x.id === id);
            if (!m) return null;
            return (
              <span
                key={id}
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--canvas)] py-1 pr-2 pl-1 text-xs text-[var(--ink)]"
              >
                <Avatar src={m.avatar} monogram={m.monogram} name={m.shortName} size="xs" decorative />
                <span>{m.shortName}</span>
              </span>
            );
          })}
          {limitNotice && (
            <span role="alert" className="ml-auto text-xs font-medium text-[var(--danger)]">
              {limitNotice}
            </span>
          )}
        </div>
      </div>

      {/* Roster Grid */}
      <div className="grid grid-cols-1 gap-2 p-4 sm:grid-cols-2 sm:px-4">
        {filtered.length === 0 ? (
          <p className="col-span-full py-6 text-center text-sm text-[var(--ink-dim)]">
            没有找到匹配的人物，试试换个姓名或作品名。
          </p>
        ) : (
          filtered.map((master) => {
            const isActive = activeMasterIds.includes(master.id);
            return (
              <div
                key={master.id}
                className={cn(
                  'flex items-center gap-2 rounded-xl border p-2 transition-colors',
                  isActive
                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                    : 'border-transparent hover:border-[var(--border)] hover:bg-[var(--surface-hover)]',
                )}
              >
                <button
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => toggleMaster(master.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <Avatar
                    src={master.avatar}
                    monogram={master.monogram}
                    name={master.shortName}
                    size="sm"
                    eager={isActive}
                    decorative
                    className="h-9 w-9"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-editorial text-sm font-medium text-[var(--ink)]">
                        {master.shortName}
                      </span>
                      <span className="text-xs text-[var(--ink-dim)]">
                        {DOMAIN_LABELS[master.domain]}
                      </span>
                    </div>
                    <div className="truncate text-xs text-[var(--ink-muted)]">
                      {master.notableWorks[0] ? `${master.school} · ${master.notableWorks[0]}` : master.school}
                    </div>
                  </div>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                      isActive
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-contrast)]'
                        : 'border-[var(--border-strong)]',
                    )}
                  >
                    {isActive && <Check className="h-4 w-4" strokeWidth={1.6} absoluteStrokeWidth />}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={(event) => onInspectMaster(master, event.currentTarget)}
                  aria-label={`查看 ${master.name} 介绍`}
                  title={`查看 ${master.shortName} 简介`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--ink-dim)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                >
                  <Info className="h-4 w-4" strokeWidth={1.6} absoluteStrokeWidth />
                </button>
              </div>
            );
          })
        )}
      </div>
    </ModalSheet>
  );
}
