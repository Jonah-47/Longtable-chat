import { useMotionValue, useSpring } from 'motion/react';
import type { PointerEvent } from 'react';
import type { MasterId, MasterProfile } from '../types';

export function getCollectorNumber(masters: MasterProfile[], id: MasterId): string | undefined {
  const index = masters.findIndex((master) => master.id === id);
  return index < 0 ? undefined : String(index + 1).padStart(2, '0');
}

export const cardFlipEase = [0.22, 1, 0.36, 1] as const;

const spring = { stiffness: 230, damping: 25 };

export function useCollectorTilt() {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotateX = useSpring(x, spring);
  const rotateY = useSpring(y, spring);
  const reflection = useSpring(0, spring);

  const reset = () => {
    x.set(0);
    y.set(0);
    reflection.set(0);
  };

  const follow = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType !== 'mouse' ||
        !window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)').matches) {
      reset();
      return;
    }

    const bounds = event.currentTarget.getBoundingClientRect();
    const horizontal = Math.max(-1, Math.min(1, (event.clientX - bounds.left) / bounds.width * 2 - 1));
    const vertical = Math.max(-1, Math.min(1, (event.clientY - bounds.top) / bounds.height * 2 - 1));
    x.set(-vertical * 8);
    y.set(horizontal * 8);
    reflection.set(horizontal * 48 + vertical * 24);
  };

  return { style: { rotateX, rotateY }, reflection, follow, reset };
}
