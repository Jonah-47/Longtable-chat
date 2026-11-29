import type { ThemeChoice } from '../types';

export interface QuoteCardPayload {
  speakerName: string;
  school: string;
  avatar?: string;
  monogram: string;
  content: string;
  replyTo?: { shortName: string; excerpt: string };
  userNote?: string;
  roomName: string;
  sessionTitle?: string;
  theme: ThemeChoice;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const paragraphs = text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const lines: string[] = [];

  for (const para of paragraphs) {
    let current = '';
    for (const ch of para) {
      const test = current + ch;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = ch;
        if (lines.length >= maxLines) break;
      } else {
        current = test;
      }
    }
    if (lines.length >= maxLines) break;
    if (current) lines.push(current);
    if (lines.length < maxLines) lines.push(''); // subtle paragraph break
  }

  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  if (lines.length > maxLines) {
    lines.length = maxLines;
  }
  if (lines.length === maxLines) {
    const last = lines[maxLines - 1] ?? '';
    if (last && !last.endsWith('…')) {
      lines[maxLines - 1] = `${last.slice(0, Math.max(1, last.length - 1))}…`;
    }
  }
  return lines;
}

/**
 * Renders a 1080×1350 Retina archival quote card directly on an offscreen Canvas
 * (zero server rendering cost, exact Warm Paper / Vienna Dark editorial typography).
 */
export async function renderQuoteCardDataUrl(payload: QuoteCardPayload): Promise<string> {
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器不支持 Canvas 绘图。');

  const isDark = payload.theme === 'vienna';
  const palette = isDark
    ? {
        bgTop: '#1A1612',
        bgBottom: '#12110F',
        ink: '#F1EBE0',
        muted: '#B0A492',
        dim: '#7F7465',
        accent: '#CFA96C',
        border: 'rgba(235, 223, 204, 0.14)',
        quoteBg: 'rgba(255, 248, 235, 0.045)',
        tableDot: '#CFA96C',
      }
    : {
        bgTop: '#FAF6EE',
        bgBottom: '#F3EDE2',
        ink: '#24211D',
        muted: '#655D53',
        dim: '#8F8578',
        accent: '#9A5D32',
        border: 'rgba(36, 33, 29, 0.11)',
        quoteBg: 'rgba(36, 33, 29, 0.04)',
        tableDot: '#9A5D32',
      };

  // Archival paper / candlelit gradient backdrop
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, palette.bgTop);
  grad.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle archival inset hairline frame
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 2;
  ctx.strokeRect(56, 56, width - 112, height - 112);

  // Top editorial eyebrow & Longtable horizontal motif
  const padX = 112;
  ctx.fillStyle = palette.accent;
  ctx.font = '600 22px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText('LONGTABLE · 长桌沙龙摘录', padX, 134);

  // Mini top-down table motif on top-right
  const mx = width - padX - 64;
  const my = 114;
  ctx.fillStyle = palette.ink;
  ctx.beginPath();
  ctx.roundRect(mx, my + 8, 56, 14, 7);
  ctx.fill();
  ctx.fillStyle = palette.tableDot;
  ctx.beginPath();
  ctx.arc(mx + 28, my - 2, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = palette.muted;
  ctx.beginPath();
  ctx.arc(mx + 12, my, 4, 0, Math.PI * 2);
  ctx.arc(mx + 44, my, 4, 0, Math.PI * 2);
  ctx.fill();

  // Horizontal rule under header
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, 166);
  ctx.lineTo(width - padX, 166);
  ctx.stroke();

  let cursorY = 232;

  // Optional reply context strip
  if (payload.replyTo?.excerpt) {
    ctx.fillStyle = palette.quoteBg;
    ctx.beginPath();
    ctx.roundRect(padX, cursorY - 34, width - padX * 2, 84, 12);
    ctx.fill();

    ctx.fillStyle = palette.accent;
    ctx.fillRect(padX, cursorY - 34, 5, 84);

    ctx.fillStyle = palette.accent;
    ctx.font = '600 22px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillText(`回应 ${payload.replyTo.shortName}`, padX + 24, cursorY);

    ctx.fillStyle = palette.muted;
    ctx.font = '400 24px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    const refText = `「${payload.replyTo.excerpt}」`;
    ctx.fillText(
      refText.length > 34 ? `${refText.slice(0, 34)}…` : refText,
      padX + 24,
      cursorY + 34,
    );
    cursorY += 112;
  }

  // Large editorial opening quotation mark
  ctx.fillStyle = palette.accent;
  ctx.globalAlpha = 0.28;
  ctx.font = '700 120px "Songti SC", Georgia, serif';
  ctx.fillText('“', padX - 12, cursorY + 42);
  ctx.globalAlpha = 1;

  // Main quote prose in editorial serif
  const contentLen = payload.content.length;
  const fontSize = contentLen > 200 ? 34 : contentLen > 110 ? 40 : 46;
  const lineHeight = Math.round(fontSize * 1.68);
  ctx.fillStyle = palette.ink;
  ctx.font = `500 ${fontSize}px "Songti SC", "STSong", "Noto Serif SC", Georgia, serif`;

  const maxLines = payload.userNote ? 10 : 12;
  const lines = wrapText(ctx, payload.content, width - padX * 2, maxLines);
  let textY = cursorY + 76;
  for (const line of lines) {
    if (line === '') {
      textY += Math.round(lineHeight * 0.45);
      continue;
    }
    ctx.fillText(line, padX, textY);
    textY += lineHeight;
  }

  // Optional user note
  if (payload.userNote?.trim()) {
    const noteY = Math.min(textY + 36, height - 340);
    ctx.fillStyle = palette.muted;
    ctx.font = '400 25px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillText(`桌上批注：${payload.userNote.trim().slice(0, 38)}`, padX, noteY);
  }

  // Footer rule
  const footerRuleY = height - 266;
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, footerRuleY);
  ctx.lineTo(width - padX, footerRuleY);
  ctx.stroke();

  // Portrait avatar (circular Retina 112px)
  const avatarR = 56;
  const avatarCx = padX + avatarR;
  const avatarCy = height - 166;
  const img = payload.avatar ? await loadImage(payload.avatar) : null;

  ctx.save();
  ctx.beginPath();
  ctx.arc(avatarCx, avatarCy, avatarR, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  if (img) {
    ctx.drawImage(img, avatarCx - avatarR, avatarCy - avatarR, avatarR * 2, avatarR * 2);
  } else {
    ctx.fillStyle = palette.quoteBg;
    ctx.fillRect(avatarCx - avatarR, avatarCy - avatarR, avatarR * 2, avatarR * 2);
    ctx.fillStyle = palette.ink;
    ctx.font = '600 36px "Songti SC", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(payload.monogram, avatarCx, avatarCy);
    ctx.textAlign = 'start';
    ctx.textBaseline = 'alphabetic';
  }
  ctx.restore();

  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(avatarCx, avatarCy, avatarR, 0, Math.PI * 2);
  ctx.stroke();

  // Speaker signature & room metadata
  const metaX = avatarCx + avatarR + 28;
  ctx.fillStyle = palette.ink;
  ctx.font = '600 34px "Songti SC", "Noto Serif SC", Georgia, serif';
  ctx.fillText(payload.speakerName, metaX, avatarCy - 6);

  ctx.fillStyle = palette.muted;
  ctx.font = '400 23px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(`${payload.school} · ${payload.roomName}`, metaX, avatarCy + 32);

  // Clear AI simulation disclosure badge on bottom-right
  ctx.textAlign = 'right';
  ctx.fillStyle = palette.dim;
  ctx.font = '500 21px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText('长桌 · AI 模拟对话摘录', width - padX, avatarCy + 30);
  ctx.textAlign = 'start';

  return canvas.toDataURL('image/png');
}
