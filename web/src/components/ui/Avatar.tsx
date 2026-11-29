import { useState } from 'react';
import { cn } from '../../lib/utils';

interface AvatarProps {
  src?: string;
  monogram?: string;
  name?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'hero';
  decorative?: boolean;
  eager?: boolean;
  className?: string;
}

const SIZE_MAP = {
  xs: { cls: 'h-5 w-5 text-[9px]', px: 20 },
  sm: { cls: 'h-7 w-7 text-[11px]', px: 28 },
  md: { cls: 'h-10 w-10 text-xs', px: 40 },
  lg: { cls: 'h-14 w-14 text-lg', px: 56 },
  hero: { cls: 'h-16 w-16 sm:h-20 sm:w-20 text-xl sm:text-2xl', px: 80 },
};

export function Avatar({
  src,
  monogram = '长',
  name,
  size = 'md',
  decorative = false,
  eager = false,
  className,
}: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const spec = SIZE_MAP[size];
  const validSrc = typeof src === 'string' && src.startsWith('/avatars/') && !failed;

  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface-muted)] font-editorial font-semibold text-[var(--ink-muted)] select-none',
        spec.cls,
        size === 'hero' && 'border-0 shadow-[var(--portrait-ring)]',
        className,
      )}
    >
      {validSrc ? (
        <img
          src={src}
          alt={decorative ? '' : `${name || '嘉宾'} 肖像`}
          width={spec.px}
          height={spec.px}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setFailed(true)}
          className="block h-full w-full object-cover object-[center_20%]"
        />
      ) : (
        <span aria-hidden="true" className="leading-none">
          {monogram}
        </span>
      )}
    </span>
  );
}
