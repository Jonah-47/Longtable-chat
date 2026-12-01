import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import type { MasterId, MasterProfile, RoomProfile, SalonProfile } from '../types';
import { getCollectorNumber } from '../lib/collectorCard';
import { computeSeatedFlipIds } from '../lib/seatFlip';
import { cn } from '../lib/utils';
import { SeatCard } from './SeatCard';

interface WelcomeSalonProps {
  room: RoomProfile;
  seatedMasters: MasterProfile[];
  allMasters: MasterProfile[];
  salons: SalonProfile[];
  onInspectMaster: (master: MasterProfile, trigger: HTMLElement) => void;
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
  const roomSalons = salons.filter((salon) => salon.roomId === room.id);
  const featuredSalon = roomSalons.find((salon) => salon.featured) ?? roomSalons[0];
  const prompts = [
    ...[featuredSalon, ...roomSalons.filter((salon) => salon.id !== featuredSalon?.id)]
      .filter((salon): salon is SalonProfile => Boolean(salon))
      .map((salon) => ({
        key: salon.id,
        text: salon.openingQuestion,
        onClick: () => onStartSalon(salon),
      })),
    ...room.starterPrompts.map((prompt) => ({
      key: prompt,
      text: prompt,
      onClick: () => onSendStarter(prompt),
    })),
  ];

  const masterIds = seatedMasters.map((master) => master.id);
  const [deal, setDeal] = useState<{
    roomId: RoomProfile['id'] | null;
    masterIds: MasterId[];
    flipIds: MasterId[];
  }>({ roomId: null, masterIds: [], flipIds: [] });

  // React retries this component with the new roster before committing its children.
  if (deal.roomId !== room.id || deal.masterIds.length !== masterIds.length ||
      deal.masterIds.some((id, index) => id !== masterIds[index])) {
    setDeal({
      roomId: room.id,
      masterIds,
      flipIds: computeSeatedFlipIds({
        prevRoomId: deal.roomId,
        nextRoomId: room.id,
        prevMasterIds: deal.masterIds,
        nextMasterIds: masterIds,
      }),
    });
  }

  const promptRow = (prompt: (typeof prompts)[number]) => (
    <button
      key={prompt.key}
      type="button"
      onClick={prompt.onClick}
      className={cn(
        'flex w-full items-center justify-between gap-4 border-b border-[var(--border)] px-2 py-4 text-left text-sm hover:bg-[var(--surface-hover)]',
        prompt.key === featuredSalon?.id ? 'font-medium text-[var(--ink)]' : 'text-[var(--ink-muted)]',
      )}
    >
      <span>{prompt.text}</span>
      <ArrowRight className="h-4 w-4 shrink-0 text-[var(--ink-dim)]" strokeWidth={1.6} absoluteStrokeWidth />
    </button>
  );

  return (
    <section key={room.id} className="mx-auto flex max-w-[680px] flex-col gap-8 pt-8 pb-8 sm:pt-16">
      <div>
        <div className="flex flex-wrap items-start justify-center gap-2 md:gap-4" aria-label="本桌入席人物">
          {seatedMasters.map((master) => (
            <SeatCard
              key={master.id}
              master={master}
              number={getCollectorNumber(allMasters, master.id)}
              flipIndex={deal.flipIds.indexOf(master.id)}
              onInspect={onInspectMaster}
            />
          ))}
        </div>

        {!!room.presets?.length && (
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            {room.presets.map((preset) => {
              const active = preset.masterIds.length === masterIds.length &&
                preset.masterIds.every((id) => masterIds.includes(id));
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onApplyPreset(preset.masterIds)}
                  className="whitespace-nowrap rounded-md px-2 py-1 text-xs text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] aria-pressed:font-medium aria-pressed:text-[var(--accent)]"
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <h1 className="font-editorial text-center text-[28px] font-semibold leading-tight tracking-tight">
        {ROOM_HEADLINES[room.id] || room.name}
      </h1>

      <div className="border-t border-[var(--border)]">
        {prompts.slice(0, 4).map(promptRow)}
        {prompts.length > 4 && (
          <details className="text-xs text-[var(--ink-dim)]">
            <summary className="cursor-pointer px-2 py-2 hover:text-[var(--ink)]">更多提问</summary>
            {prompts.slice(4).map(promptRow)}
          </details>
        )}
      </div>
    </section>
  );
}
