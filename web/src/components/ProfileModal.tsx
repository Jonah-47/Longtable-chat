import type { MasterProfile } from '../types';
import { Avatar } from './ui/Avatar';
import { ModalSheet } from './ui/ModalSheet';

interface ProfileModalProps {
  master: MasterProfile | null;
  onClose: () => void;
}

export function ProfileModal({ master, onClose }: ProfileModalProps) {
  if (!master) return null;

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
    <ModalSheet
      open={Boolean(master)}
      onOpenChange={(open) => !open && onClose()}
      title={master.name}
      description={`${master.englishName} (${master.years}) · ${master.school}`}
      headerExtra={
        <Avatar
          src={master.avatar}
          monogram={master.monogram}
          name={master.shortName}
          size="lg"
          eager
        />
      }
    >
      <div className="space-y-4 p-5">
        {master.livingAuthor && (
          <div className="inline-block rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-1 text-xs text-[var(--accent)]">
            在世作家 · 基于公开作品风格的 AI 模拟对话（非本人发言）
          </div>
        )}

        <p className="m-0 text-[15px] leading-[1.75] text-[var(--ink)]">{master.tagline}</p>

        {master.notableWorks.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-[var(--ink-dim)]">代表作品</div>
            <div className="flex flex-wrap gap-1.5">
              {master.notableWorks.map((w) => (
                <span
                  key={w}
                  className="rounded-full border border-[var(--border)] bg-[var(--canvas)] px-2.5 py-0.5 text-xs text-[var(--ink)]"
                >
                  {w}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-[var(--ink-dim)]">核心视角</div>
          <div className="flex flex-wrap gap-1.5">
            {master.coreConcepts.map((c) => (
              <span
                key={c}
                className="rounded-full border border-[var(--border)] bg-[var(--canvas)] px-2.5 py-0.5 text-xs text-[var(--ink)]"
              >
                {c}
              </span>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-[var(--ink-dim)]">常会追问</div>
          <ul className="m-0 list-disc space-y-1.5 pl-5 text-[13.5px] leading-relaxed text-[var(--ink-muted)]">
            {master.signatureQuestions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </div>

        <div className="border-t border-[var(--border)] pt-3 text-[11.5px] leading-relaxed text-[var(--ink-dim)]">
          {master.avatarCredit ? (
            <>
              照片来源：{master.avatarCredit.author}（{master.avatarCredit.year}）·{' '}
              {master.avatarCredit.license} · {master.avatarCredit.modifications}
              {safeCreditUrl && (
                <>
                  {' '}
                  ·{' '}
                  <a
                    href={safeCreditUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[var(--accent)] hover:underline"
                  >
                    查看原始页面
                  </a>
                </>
              )}
            </>
          ) : (
            '头像说明：暂无可核验的自由许可历史照片，当前使用极简字标头像。'
          )}
        </div>
      </div>
    </ModalSheet>
  );
}
