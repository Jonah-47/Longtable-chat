import { m, type MotionValue } from 'motion/react';
import { useId, useState } from 'react';
import type { MasterProfile } from '../types';

export function CollectorCardFront({
  master,
  number,
  reflection,
  sweepDelay,
}: {
  master: MasterProfile;
  number?: string;
  reflection: MotionValue<number>;
  sweepDelay?: number;
}) {
  const [imageFailed, setImageFailed] = useState(false);

  return (
    <>
      {master.avatar && !imageFailed ? (
        <img
          src={master.avatar}
          alt=""
          draggable={false}
          decoding="async"
          onError={() => setImageFailed(true)}
          className="absolute inset-0 h-full w-full object-cover object-top"
        />
      ) : (
        <span aria-hidden="true" className="font-editorial absolute inset-0 grid place-items-center pb-[14%] text-[clamp(2rem,13cqi,5rem)] text-[#e5cb98]">
          {master.monogram}
        </span>
      )}
      <m.span aria-hidden="true" className="collector-foil" style={{ x: reflection }} />
      {sweepDelay !== undefined && (
        <span aria-hidden="true" className="collector-foil collector-sweep" style={{ animationDelay: `${sweepDelay}s` }} />
      )}
      <span className="collector-nameplate">
        <span className="collector-name">{master.shortName}</span>
        {number && <span className="collector-number">№ {number}</span>}
      </span>
    </>
  );
}

export function CollectorAstrolabe({ seal = false }: { seal?: boolean }) {
  const gradientId = useId();
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 176 246"
      className="collector-astrolabe"
    >
      <defs>
        <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop stopColor="#f8e8c0" />
          <stop offset="52%" stopColor="#d2b47c" />
          <stop offset="100%" stopColor="#87b5b0" />
        </linearGradient>
      </defs>
      <g fill="none" stroke={`url(#${gradientId})`}>
        <circle cx="88" cy="123" r="66" strokeWidth="0.9" opacity="0.72" />
        <circle cx="88" cy="123" r="56" strokeWidth="0.75" strokeDasharray="2 3" opacity="0.63" />
        <ellipse cx="88" cy="123" rx="64" ry="26" transform="rotate(-32 88 123)" opacity="0.59" />
        <ellipse cx="88" cy="123" rx="64" ry="26" transform="rotate(32 88 123)" opacity="0.59" />
        <path d="M88 45V201M16 123H160" strokeWidth="0.65" opacity="0.5" />
        <path d="M88 54l3 3-3 3-3-3zM88 186l3 3-3 3-3-3zM22 120l3 3-3 3-3-3zM154 120l3 3-3 3-3-3z" fill={`url(#${gradientId})`} />
        {seal && <circle cx="88" cy="123" r="29" fill="#101417" strokeWidth="1.35" />}
      </g>
      {seal && (
        <>
          <rect x="75" y="120" width="26" height="6" rx="3" fill={`url(#${gradientId})`} />
          <circle cx="81" cy="114" r="2.2" fill="#f8e8c0" />
          <circle cx="88" cy="111" r="2.6" fill="#fff4db" />
          <circle cx="95" cy="114" r="2.2" fill="#99d8d0" />
          <circle cx="83" cy="133" r="2" fill="#dec48c" />
          <circle cx="93" cy="133" r="2" fill="#99d8d0" />
          <text x="88" y="37" textAnchor="middle" fill="#a8d5cf" fontSize="9" letterSpacing="2.2">ARCHIVE · SAR</text>
          <text x="88" y="217" textAnchor="middle" fill="#dec48c" fontSize="11" letterSpacing="3">LONGTABLE</text>
        </>
      )}
    </svg>
  );
}
