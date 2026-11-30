import { Table2 } from 'lucide-react';
import { m, useReducedMotion } from 'motion/react';
import { useState } from 'react';
import type { MasterProfile } from '../types';

interface SeatCardProps {
  master: MasterProfile;
  flipIndex: number;
  onInspect: (master: MasterProfile) => void;
}

export function SeatCard({ master, flipIndex, onInspect }: SeatCardProps) {
  const reducedMotion = useReducedMotion();
  const [imgFailed, setImgFailed] = useState(false);
  // Keep a deal's timing stable if another card is added before this flip ends.
  const [entranceIndex] = useState(flipIndex);
  const animateFlip = entranceIndex >= 0 && !reducedMotion;
  const delay = Math.min(entranceIndex, 4) * 0.068;
  const transition = {
    duration: 0.56,
    delay,
    ease: [0.22, 1, 0.36, 1] as const,
  };

  return (
    <button
      type="button"
      onClick={() => onInspect(master)}
      title={`查看 ${master.name} 简介与代表作`}
      aria-label={`查看 ${master.name}（${master.school}）简介与代表作`}
      className="group relative h-[120px] w-[88px] shrink-0 rounded-xl sm:h-[128px] sm:w-[96px]"
    >
      {/* Opacity belongs outside the perspective scene so WebKit keeps both faces in 3D. */}
      <m.div
        initial={animateFlip ? { opacity: 0 } : false}
        animate={{ opacity: 1 }}
        transition={animateFlip ? { duration: 0.22, delay, ease: 'easeOut' } : { duration: 0 }}
        className="h-full w-full transition-transform group-hover:-translate-y-1"
      >
        <div className="seat-card-scene h-full w-full">
          <m.div
            initial={animateFlip ? { rotateY: 180, y: 16, scale: 0.91 } : false}
            animate={{
              rotateY: 0,
              y: animateFlip ? [16, -8, 0] : 0,
              scale: animateFlip ? [0.91, 1.03, 1] : 1,
            }}
            transition={animateFlip ? {
              ...transition,
              y: { ...transition, times: [0, 0.56, 1] },
              scale: { ...transition, times: [0, 0.56, 1] },
            } : { duration: 0 }}
            className="seat-card-3d relative h-full w-full"
          >
            <div
              aria-hidden="true"
              className="seat-card-face seat-card-back absolute inset-0 flex items-center justify-center rounded-xl border border-[var(--border-strong)] text-[var(--accent)] shadow-[var(--seat-card-shadow)]"
            >
              <Table2 className="h-4 w-4" strokeWidth={1.6} absoluteStrokeWidth />
            </div>
            <div className="seat-card-face glass-panel absolute inset-0 flex flex-col overflow-hidden rounded-xl outline outline-offset-[-1px] outline-[var(--border)]">
              <div className="h-[88px] w-full shrink-0 overflow-hidden bg-[var(--surface-muted)] sm:h-[96px]">
                {master.avatar && !imgFailed ? (
                  <img
                    src={master.avatar}
                    alt=""
                    loading="eager"
                    decoding="async"
                    onError={() => setImgFailed(true)}
                    className="h-full w-full object-cover object-top"
                  />
                ) : (
                  <div className="font-editorial flex h-full items-center justify-center text-base font-medium text-[var(--ink-muted)]">
                    {master.monogram}
                  </div>
                )}
              </div>
              <div className="flex h-8 min-w-0 items-center justify-center px-1">
                <span className="font-editorial truncate text-sm font-medium">{master.shortName}</span>
              </div>
            </div>
          </m.div>
        </div>
      </m.div>
    </button>
  );
}
