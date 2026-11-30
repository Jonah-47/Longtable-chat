import { ArrowRight, Sparkles } from 'lucide-react';
import { m } from 'motion/react';
import { useRef } from 'react';
import type { MasterId, MasterProfile, RoomId, RoomProfile, SalonProfile } from '../types';
import { computeSeatedFlipIds } from '../lib/seatFlip';
import { cn } from '../lib/utils';
import { SeatCard } from './SeatCard';
import { Avatar } from './ui/Avatar';

interface WelcomeSalonProps {
  room: RoomProfile;
  seatedMasters: MasterProfile[];
  allMasters: MasterProfile[];
  salons: SalonProfile[];
  onInspectMaster: (master: MasterProfile) => void;
  onStartSalon: (salon: SalonProfile) => void;
  onApplyPreset: (masterIds: string[]) => void;
  onSendStarter: (prompt: string) => void;
}

const ROOM_HEADLINES: Record<string, string> = {
  psychology: '把反复卡住你的事，摆到桌上来谈。',
  philosophy: '把一个真正困惑你的问题摆上桌。',
  literature: '聊一本书、一段记忆，或此刻的心境。',
  crossover: '打破时代与学科，看他们同桌交锋。',
};

export function WelcomeSalon({
  room,
  seatedMasters,
  allMasters,
  salons,
  onInspectMaster,
  onStartSalon,
  onApplyPreset,
  onSendStarter,
}: WelcomeSalonProps) {
  const roomSalons = salons.filter((s) => s.roomId === room.id);
  const featuredSalon = roomSalons.find((s) => s.featured) ?? roomSalons[0];
  const secondarySalons = roomSalons.filter((s) => s.id !== featuredSalon?.id);

  // Track which seated masters should play the 3D flip animation:
  // - Entering or switching rooms deals & flips the whole seated lineup in staggered order
  // - Updating roster/preset inside the same room flips ONLY newly added seats
  // - Unrelated re-renders (typing, theme toggle, cancel modal) keep existing cards calm
  const dealTrackerRef = useRef<{
    roomId: RoomId | null;
    masterIds: MasterId[];
    wave: number;
    stamps: Map<MasterId, number>;
    flipOrder: Map<MasterId, number>;
  }>({
    roomId: null,
    masterIds: [],
    wave: 0,
    stamps: new Map(),
    flipOrder: new Map(),
  });

  const seatedIds = seatedMasters.map((item) => item.id);
  const tracker = dealTrackerRef.current;
  const rosterChanged =
    tracker.roomId !== room.id ||
    tracker.masterIds.length !== seatedIds.length ||
    tracker.masterIds.some((id, idx) => id !== seatedIds[idx]);

  if (rosterChanged) {
    const flipIds = computeSeatedFlipIds({
      prevRoomId: tracker.roomId,
      nextRoomId: room.id,
      prevMasterIds: tracker.masterIds,
      nextMasterIds: seatedIds,
    });
    const nextWave = tracker.wave + 1;
    const nextStamps = new Map<MasterId, number>();
    const nextFlipOrder = new Map<MasterId, number>();

    flipIds.forEach((id, idx) => {
      nextFlipOrder.set(id, idx);
    });
    for (const id of seatedIds) {
      if (nextFlipOrder.has(id)) {
        nextStamps.set(id, nextWave);
      } else {
        nextStamps.set(id, tracker.stamps.get(id) ?? nextWave);
      }
    }

    dealTrackerRef.current = {
      roomId: room.id,
      masterIds: seatedIds,
      wave: nextWave,
      stamps: nextStamps,
      flipOrder: nextFlipOrder,
    };
  }

  const activeTracker = dealTrackerRef.current;

  return (
    <m.section
      key={room.id}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      className="mx-auto max-w-[660px] pt-5 pb-10 sm:pt-9"
    >
      {/* Archival 3D Collector Seat Cards (Hearthstone-inspired float → flip → settle) */}
      <div
        className="mb-7 flex flex-wrap items-start justify-center gap-3 sm:gap-4"
        aria-label="本桌入席人物卡牌"
      >
        {seatedMasters.map((master) => {
          const flipIndex = activeTracker.flipOrder.get(master.id);
          const shouldFlip = flipIndex !== undefined;
          const stamp = activeTracker.stamps.get(master.id) ?? activeTracker.wave;
          return (
            <SeatCard
              key={master.id}
              master={master}
              shouldFlip={shouldFlip}
              staggerIndex={flipIndex ?? 0}
              dealKey={`${room.id}:${master.id}:${stamp}`}
              onInspect={onInspectMaster}
            />
          );
        })}
      </div>

      {/* Editorial Display Title */}
      <div className="text-center">
        <div className="mb-2 text-[11px] font-semibold tracking-[0.2em] text-[var(--accent)] uppercase">
          LONGTABLE · {room.englishName}
        </div>
        <h2 className="font-editorial mx-auto max-w-[560px] text-[28px] font-semibold leading-[1.26] tracking-[-0.02em] text-[var(--ink)] sm:text-[38px]">
          {ROOM_HEADLINES[room.id] || room.name}
        </h2>
        <p className="mx-auto mt-3 max-w-[520px] text-[14.5px] leading-[1.72] text-[var(--ink-muted)]">
          {seatedMasters.map((m) => m.shortName).join('、')} 正在席间。{room.description}
        </p>
      </div>

      {/* Crossover Lineup Presets */}
      {room.presets && room.presets.length > 0 && (
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {room.presets.map((preset) => {
            const isActive =
              preset.masterIds.length === seatedMasters.length &&
              preset.masterIds.every((id) => seatedMasters.some((m) => m.id === id));
            const names = preset.masterIds
              .map((id) => allMasters.find((m) => m.id === id)?.shortName)
              .filter(Boolean)
              .join(' × ');
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onApplyPreset(preset.masterIds)}
                className={cn(
                  'rounded-full border px-3.5 py-1.5 text-xs transition-colors',
                  isActive
                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]',
                )}
              >
                {preset.label} · {names}
              </button>
            );
          })}
        </div>
      )}

      {/* Featured Curated Salon Card */}
      {featuredSalon && (
        <div className="mt-8 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.12em] text-[var(--accent)] uppercase">
              <Sparkles className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>本期策展场次</span>
            </span>
            <div className="flex items-center gap-1.5">
              <div className="flex -space-x-2">
                {featuredSalon.masterIds.map((id) => {
                  const m = allMasters.find((x) => x.id === id);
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
                      className="h-6 w-6 ring-2 ring-[var(--surface)]"
                    />
                  );
                })}
              </div>
              <span className="text-xs text-[var(--ink-muted)]">
                {featuredSalon.masterIds
                  .map((id) => allMasters.find((x) => x.id === id)?.shortName)
                  .filter(Boolean)
                  .join(' × ')}
              </span>
            </div>
          </div>

          <h3 className="font-editorial mt-3 text-[20px] font-semibold leading-snug text-[var(--ink)] sm:text-[22px]">
            {featuredSalon.title}
          </h3>
          {featuredSalon.tensionNote && (
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--ink-muted)]">
              {featuredSalon.tensionNote}
            </p>
          )}
          <blockquote className="mt-3.5 rounded-xl border-l-2 border-[var(--accent)] bg-[var(--quote-bg)] px-3.5 py-2.5 text-[14px] leading-relaxed text-[var(--ink)]">
            「{featuredSalon.openingQuestion}」
          </blockquote>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            {featuredSalon.followUpHint && (
              <span className="text-xs text-[var(--ink-dim)]">{featuredSalon.followUpHint}</span>
            )}
            <button
              type="button"
              onClick={() => onStartSalon(featuredSalon)}
              className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-[var(--ink)] px-4 py-2 text-xs font-medium text-[var(--canvas)] transition-opacity hover:opacity-90"
            >
              <span>入席开谈</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Secondary Curated Salons + Direct Starter Prompts (Hairline Editorial List) */}
      <div className="mt-6 divide-y divide-[var(--border)] border-t border-b border-[var(--border)]">
        {secondarySalons.map((salon) => {
          const names = salon.masterIds
            .map((id) => allMasters.find((x) => x.id === id)?.shortName)
            .filter(Boolean)
            .join(' × ');
          return (
            <button
              key={salon.id}
              type="button"
              onClick={() => onStartSalon(salon)}
              className="group flex w-full items-center justify-between gap-4 py-3.5 text-left transition-colors hover:bg-[var(--surface-hover)] sm:px-2"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--accent)]">
                    沙龙场次
                  </span>
                  <span className="font-editorial text-[15px] font-medium text-[var(--ink)]">
                    {salon.title}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-xs text-[var(--ink-muted)]">
                  {names} · {salon.subtitle}
                </p>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-[var(--ink-dim)] transition-transform group-hover:translate-x-1 group-hover:text-[var(--accent)]" />
            </button>
          );
        })}

        {room.starterPrompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            onClick={() => onSendStarter(prompt)}
            className="group flex w-full items-center justify-between gap-4 py-3.5 text-left transition-colors hover:bg-[var(--surface-hover)] sm:px-2"
          >
            <span className="text-[14.5px] leading-relaxed text-[var(--ink)]">{prompt}</span>
            <ArrowRight className="h-4 w-4 shrink-0 text-[var(--ink-dim)] transition-transform group-hover:translate-x-1 group-hover:text-[var(--accent)]" />
          </button>
        ))}
      </div>
    </m.section>
  );
}
