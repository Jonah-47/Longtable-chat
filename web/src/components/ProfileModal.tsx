import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { m, useReducedMotion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useCollectorTilt } from '../lib/collectorCard';
import type { MasterProfile } from '../types';
import { CollectorAstrolabe, CollectorCardFront } from './CollectorCardArtwork';
import { Avatar } from './ui/Avatar';

const FRONT_HOLD_MS = 700;
const PROFILE_FLIP_EASE = [0.42, 0, 0.22, 1] as const;

interface ProfileModalProps {
  master: MasterProfile;
  number?: string;
  total: number;
  onClose: () => void;
  onRestoreFocus: () => void;
  onAskQuestion: (master: MasterProfile, question: string) => void;
}

export function ProfileModal({ master, number, total, onClose, onRestoreFocus, onAskQuestion }: ProfileModalProps) {
  const reducedMotion = useReducedMotion();
  const [showArchive, setShowArchive] = useState(Boolean(reducedMotion));
  const flipping = useRef(false);
  const autoFlipTimer = useRef<number | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const frontButton = useRef<HTMLButtonElement>(null);
  const archiveButton = useRef<HTMLButtonElement>(null);
  const focusAfterFlip = useRef(false);
  const tilt = useCollectorTilt();

  // Hold briefly on the full-art SAR front face (with a holo sweep) before unhurriedly flipping to the archive back.
  useEffect(() => {
    if (reducedMotion) {
      setShowArchive(true);
      return;
    }
    autoFlipTimer.current = window.setTimeout(() => {
      autoFlipTimer.current = null;
      flipping.current = true;
      tilt.reset();
      setShowArchive(true);
    }, FRONT_HOLD_MS);

    return () => {
      if (autoFlipTimer.current !== null) {
        window.clearTimeout(autoFlipTimer.current);
        autoFlipTimer.current = null;
      }
    };
  }, [reducedMotion]);

  useLayoutEffect(() => {
    if (!focusAfterFlip.current) return;
    focusAfterFlip.current = false;
    (showArchive ? archiveButton : frontButton).current?.focus();
  }, [showArchive]);

  const flip = () => {
    if (autoFlipTimer.current !== null) {
      window.clearTimeout(autoFlipTimer.current);
      autoFlipTimer.current = null;
    }
    closeButton.current?.focus();
    focusAfterFlip.current = true;
    flipping.current = !reducedMotion;
    tilt.reset();
    setShowArchive((prev) => !prev);
  };

  let safeCreditUrl: string | null = null;
  if (master.avatarCredit?.sourceUrl) {
    try {
      const parsed = new URL(master.avatarCredit.sourceUrl);
      if (parsed.protocol === 'https:') safeCreditUrl = parsed.toString();
    } catch {
      safeCreditUrl = null;
    }
  }

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-[rgba(9,10,12,0.7)]" />
        <Dialog.Content
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onRestoreFocus();
          }}
          className="collector-profile fixed top-1/2 left-1/2 z-[61] h-[min(520px,84dvh)] w-[min(344px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 outline-none sm:h-[min(504px,84dvh)]"
        >
          <Dialog.Title className="sr-only">{master.name}</Dialog.Title>
          <Dialog.Description className="sr-only">
            {master.englishName} · {master.years} · {master.school}。使用底部按钮翻看卡片正反面。
          </Dialog.Description>
          <Dialog.Close ref={closeButton} aria-label="关闭简介" className="collector-close">
            <X className="h-4 w-4" strokeWidth={1.6} absoluteStrokeWidth />
          </Dialog.Close>

          <m.div
            initial={reducedMotion ? false : { scale: 0.94, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: reducedMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="h-full w-full"
          >
            <div
              className="seat-card-scene h-full w-full"
              onPointerMove={(event) => { if (!showArchive && !flipping.current) tilt.follow(event); }}
              onPointerLeave={tilt.reset}
            >
              <m.div className="seat-card-3d collector-tilt h-full w-full" style={tilt.style}>
                <m.div
                  initial={false}
                  animate={{ rotateY: showArchive ? 180 : 0 }}
                  transition={{ duration: reducedMotion ? 0 : 0.86, ease: PROFILE_FLIP_EASE }}
                  onAnimationComplete={() => { flipping.current = false; }}
                  className="seat-card-3d relative h-full w-full"
                >
                  <div className="seat-card-face" inert={showArchive} aria-hidden={showArchive}>
                    <div className="collector-surface">
                      <CollectorCardFront
                        master={master}
                        number={number}
                        reflection={tilt.reflection}
                        sweepDelay={reducedMotion ? undefined : 0.12}
                      />
                      <button ref={frontButton} type="button" onClick={flip} className="collector-flip collector-front-action">
                        翻看档案 ↺
                      </button>
                    </div>
                  </div>

                <div className="seat-card-face seat-card-back" inert={!showArchive} aria-hidden={!showArchive}>
                  <div className="collector-surface collector-archive collector-bio">
                    <CollectorAstrolabe />
                    <header className="collector-bio-header">
                      <Avatar src={master.avatar} monogram={master.monogram} decorative eager className="h-12 w-12 rounded-[10px] border-[#bfa978]" />
                      <div className="min-w-0 flex-1">
                        <h2 className="font-editorial text-lg leading-tight font-semibold">{master.name}</h2>
                        <p className="mt-1 text-xs leading-snug text-[#b9c9ce]">{master.years} · {master.school}</p>
                      </div>
                      {number && <span className="collector-number">№ {number}/{total}</span>}
                    </header>

                    <div className="collector-bio-scroll" tabIndex={0} role="region" aria-label="人物档案正文">
                      {master.livingAuthor && (
                        <p className="rounded-lg border border-[#719d97]/45 px-2 py-1 text-xs text-[#b9ddd7]">
                          在世作家 · 基于公开作品风格的 AI 模拟对话（非本人发言）
                        </p>
                      )}
                      <p className="font-editorial text-sm leading-relaxed">{master.tagline}</p>
                      <div className="grid grid-cols-2 gap-3 border-y border-[#dcbd85]/20 py-2">
                        {master.notableWorks.length > 0 && (
                          <section>
                            <h3>代表作品</h3>
                            <ul>{master.notableWorks.map((work) => <li key={work}>{work}</li>)}</ul>
                          </section>
                        )}
                        <section>
                          <h3>核心视角</h3>
                          <ul>{master.coreConcepts.map((concept) => <li key={concept}>{concept}</li>)}</ul>
                        </section>
                      </div>
                      {master.signatureQuestions.length > 0 && (
                        <section>
                          <h3>常会追问</h3>
                          <ul className="space-y-2">
                            {master.signatureQuestions.map((question) => (
                              <li key={question}>
                                <button type="button" className="collector-question" onClick={() => onAskQuestion(master, question)}>
                                  {question}
                                </button>
                              </li>
                            ))}
                          </ul>
                        </section>
                      )}
                      <p className="text-xs leading-relaxed text-[#b9c9ce]">
                        {master.avatarCredit ? (
                          <>
                            照片来源：{master.avatarCredit.author}（{master.avatarCredit.year}）·{' '}
                            {master.avatarCredit.license} · {master.avatarCredit.modifications}
                            {safeCreditUrl && (
                              <>
                                {' · '}
                                <a href={safeCreditUrl} target="_blank" rel="noopener noreferrer" className="text-[#e5cb98] underline underline-offset-2">
                                  查看原始页面
                                </a>
                              </>
                            )}
                          </>
                        ) : (
                          '头像说明：暂无可核验的自由许可历史照片，当前使用极简字标头像。'
                        )}
                      </p>
                    </div>

                    <footer className="collector-bio-footer">
                      <span>ARCHIVE · SAR EDITION</span>
                      <button ref={archiveButton} type="button" className="collector-flip" onClick={flip}>
                        翻回正面 ↺
                      </button>
                    </footer>
                  </div>
                </div>
              </m.div>
            </m.div>
          </div>
          </m.div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
