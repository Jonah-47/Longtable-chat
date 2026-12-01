import { m, useReducedMotion } from 'motion/react';
import { useRef, useState } from 'react';
import { cardFlipEase, useCollectorTilt } from '../lib/collectorCard';
import type { MasterProfile } from '../types';
import { CollectorAstrolabe, CollectorCardFront } from './CollectorCardArtwork';

interface SeatCardProps {
  master: MasterProfile;
  number?: string;
  flipIndex: number;
  onInspect: (master: MasterProfile, trigger: HTMLElement) => void;
}

export function SeatCard({ master, number, flipIndex, onInspect }: SeatCardProps) {
  const reducedMotion = useReducedMotion();
  // Keep a deal's timing stable if another card is added before this flip ends.
  const [entranceIndex] = useState(flipIndex);
  const animateFlip = entranceIndex >= 0 && !reducedMotion;
  const flipping = useRef(animateFlip);
  const tilt = useCollectorTilt();
  const delay = Math.min(entranceIndex, 4) * 0.068;
  const transition = { duration: 0.56, delay, ease: cardFlipEase };

  return (
    <button
      type="button"
      onClick={(event) => onInspect(master, event.currentTarget)}
      onPointerMove={(event) => { if (!flipping.current) tilt.follow(event); }}
      onPointerLeave={tilt.reset}
      title={`查看 ${master.name} 简介与代表作`}
      aria-label={`查看 ${master.name}（${master.school}）简介与代表作`}
      aria-haspopup="dialog"
      className="relative h-[120px] w-[88px] shrink-0 rounded-xl sm:h-[144px] sm:w-[104px]"
    >
      {/* WebKit flattens preserve-3d when opacity is applied inside the scene. */}
      <m.span
        initial={animateFlip ? { opacity: 0 } : false}
        animate={{ opacity: 1 }}
        transition={animateFlip ? { duration: 0.22, delay, ease: 'easeOut' } : { duration: 0 }}
        className="block h-full w-full"
      >
        <span className="seat-card-scene block h-full w-full">
          <m.span className="seat-card-3d collector-tilt block h-full w-full" style={tilt.style}>
            <m.span
              initial={animateFlip ? { rotateY: 180, y: 16, scale: 0.91 } : false}
              animate={{ rotateY: 0, y: animateFlip ? [16, -8, 0] : 0, scale: animateFlip ? [0.91, 1.03, 1] : 1 }}
              transition={animateFlip ? {
                ...transition,
                y: { ...transition, times: [0, 0.56, 1] },
                scale: { ...transition, times: [0, 0.56, 1] },
              } : { duration: 0 }}
              onAnimationComplete={() => { flipping.current = false; }}
              className="seat-card-3d relative block h-full w-full"
            >
              <span aria-hidden="true" className="seat-card-face seat-card-back">
                <span className="collector-surface collector-archive">
                  <CollectorAstrolabe seal />
                  <span className="collector-foil" />
                </span>
              </span>
              <span aria-hidden="true" className="seat-card-face">
                <span className="collector-surface">
                  <CollectorCardFront
                    master={master}
                    number={number}
                    reflection={tilt.reflection}
                    sweepDelay={animateFlip ? delay + 0.14 : undefined}
                  />
                </span>
              </span>
            </m.span>
          </m.span>
        </span>
      </m.span>
    </button>
  );
}
