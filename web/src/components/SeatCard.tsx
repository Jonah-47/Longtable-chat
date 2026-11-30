import { m, useReducedMotion } from 'motion/react';
import { useState } from 'react';
import type { MasterProfile } from '../types';
import { cn } from '../lib/utils';

interface SeatCardProps {
  master: MasterProfile;
  /** Whether this mount should perform the Hearthstone-style 3D flip & settle animation. */
  shouldFlip: boolean;
  /** Position within the flipping wave (0-based) for staggered dealing. */
  staggerIndex: number;
  /** Monotonic key bump whenever a specific seat is newly dealt so Motion runs cleanly once. */
  dealKey: string;
  onInspect: (master: MasterProfile) => void;
}

/**
 * Vertical collector seat card with a restrained Hearthstone-inspired
 * "float → 3D flip → fleeting copper/gold sheen → soft seat settle" entrance.
 * GPU-only (transform + opacity) and respects prefers-reduced-motion.
 */
export function SeatCard({
  master,
  shouldFlip,
  staggerIndex,
  dealKey,
  onInspect,
}: SeatCardProps) {
  const reducedMotion = useReducedMotion();
  const [imgFailed, setImgFailed] = useState(false);

  const animateFlip = shouldFlip && !reducedMotion;
  const delay = Math.min(staggerIndex, 4) * 0.068;
  const flipDuration = 0.56;

  return (
    <button
      type="button"
      onClick={() => onInspect(master)}
      title={`查看 ${master.name} 简介与代表作`}
      aria-label={`查看 ${master.name}（${master.school}）简介与代表作`}
      className="seat-card-scene group relative h-[126px] w-[88px] shrink-0 rounded-[14px] text-left focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[var(--accent)] sm:h-[140px] sm:w-[100px]"
    >
      <m.div
        key={dealKey}
        initial={
          animateFlip
            ? {
                rotateY: 180,
                y: 18,
                scale: 0.91,
                opacity: 0,
              }
            : false
        }
        animate={{
          rotateY: 0,
          y: animateFlip ? [18, -6, 0] : 0,
          scale: animateFlip ? [0.91, 1.03, 1] : 1,
          opacity: 1,
        }}
        transition={
          animateFlip
            ? {
                duration: flipDuration,
                delay,
                ease: [0.22, 1, 0.36, 1],
                y: {
                  duration: flipDuration,
                  delay,
                  times: [0, 0.56, 1],
                  ease: [0.22, 1, 0.36, 1],
                },
                scale: {
                  duration: flipDuration,
                  delay,
                  times: [0, 0.56, 1],
                  ease: [0.22, 1, 0.36, 1],
                },
                opacity: {
                  duration: 0.22,
                  delay,
                  ease: 'easeOut',
                },
              }
            : { duration: 0.18, ease: 'easeOut' }
        }
        className={cn(
          'seat-card-3d relative h-full w-full rounded-[14px] transition-transform duration-200 ease-out group-hover:-translate-y-1',
        )}
      >
        {/* One-shot settling aura halo right as the card lands on the table */}
        {animateFlip && (
          <m.span
            aria-hidden="true"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: [0, 0.85, 0], scale: [0.96, 1.02, 1.04] }}
            transition={{
              duration: 0.42,
              delay: delay + flipDuration * 0.58,
              ease: 'easeOut',
            }}
            style={{ boxShadow: 'var(--seat-card-halo)' }}
            className="pointer-events-none absolute inset-0 rounded-[14px]"
          />
        )}

        {/* BACK FACE — Archival Longtable Ex-Libris Card Back */}
        <div
          aria-hidden="true"
          className="seat-card-face seat-card-back absolute inset-0 flex flex-col items-center justify-center overflow-hidden rounded-[14px] border border-[var(--seat-card-back-frame)] shadow-[var(--seat-card-shadow)]"
        >
          <div className="pointer-events-none absolute inset-[5px] rounded-[9px] border border-[var(--seat-card-back-frame)] opacity-80" />
          <div className="pointer-events-none absolute inset-[9px] rounded-[6px] border border-[var(--seat-card-back-frame)] opacity-35" />

          {/* Fine-line Longtable emblem */}
          <svg
            width="34"
            height="34"
            viewBox="0 0 32 32"
            fill="none"
            className="relative z-10 text-[var(--accent)] opacity-90"
          >
            <rect x="6" y="13.5" width="20" height="5" rx="2.5" stroke="currentColor" strokeWidth="1.4" />
            <circle cx="10.5" cy="8.5" r="1.7" fill="currentColor" fillOpacity="0.82" />
            <circle cx="16" cy="7.5" r="2.1" fill="currentColor" />
            <circle cx="21.5" cy="8.5" r="1.7" fill="currentColor" fillOpacity="0.82" />
            <circle cx="12.2" cy="23.5" r="1.5" fill="currentColor" fillOpacity="0.65" />
            <circle cx="19.8" cy="23.5" r="1.5" fill="currentColor" fillOpacity="0.65" />
          </svg>
          <span className="font-editorial relative z-10 mt-1.5 text-[8.5px] tracking-[0.26em] text-[var(--accent)] uppercase opacity-75">
            LONGTABLE
          </span>
        </div>

        {/* FRONT FACE — High-DPI Collector Portrait Card */}
        <div className="seat-card-face absolute inset-0 flex flex-col overflow-hidden rounded-[14px] border border-[var(--border-strong)] bg-[var(--surface)] shadow-[var(--seat-card-shadow)] transition-colors duration-200 group-hover:border-[var(--accent-border)]">
          {/* Portrait frame */}
          <div className="relative h-[86px] w-full overflow-hidden bg-[var(--surface-muted)] sm:h-[96px]">
            {master.avatar && !imgFailed ? (
              <img
                src={master.avatar}
                alt=""
                aria-hidden="true"
                loading="eager"
                decoding="async"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover object-top transition-transform duration-300 ease-out group-hover:scale-[1.04]"
              />
            ) : (
              <div className="font-editorial flex h-full w-full items-center justify-center text-xl font-semibold text-[var(--ink-muted)]">
                {master.monogram}
              </div>
            )}
            {/* Soft archival vignette at bottom edge of portrait */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-[var(--surface)]/75 via-[var(--surface)]/18 to-transparent"
            />
            {/* Delicate inner hairline frame */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-[3px] rounded-[10px] border border-white/12"
            />
          </div>

          {/* Editorial nameplate */}
          <div className="flex flex-1 flex-col items-center justify-center px-1.5 py-1 text-center">
            <span className="font-editorial max-w-full truncate text-[12.5px] font-semibold leading-tight text-[var(--ink)] sm:text-[13px]">
              {master.shortName}
            </span>
            <span className="mt-0.5 max-w-full truncate text-[9.5px] leading-tight text-[var(--ink-dim)] sm:text-[10px]">
              {master.school}
            </span>
          </div>

          {/* One-shot fleeting sheen sweep crossing the card right as it flips face-up */}
          {animateFlip && (
            <m.span
              aria-hidden="true"
              initial={{ x: '-140%', opacity: 0 }}
              animate={{ x: '150%', opacity: [0, 0.85, 0] }}
              transition={{
                duration: 0.44,
                delay: delay + flipDuration * 0.36,
                ease: [0.22, 1, 0.36, 1],
              }}
              style={{ background: 'var(--seat-card-sheen)' }}
              className="pointer-events-none absolute inset-y-0 -inset-x-4"
            />
          )}
        </div>
      </m.div>
    </button>
  );
}
