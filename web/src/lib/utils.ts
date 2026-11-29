import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { DomainId, ThemeChoice } from '../types';

export const DOMAIN_LABELS: Record<DomainId, string> = {
  psychology: '心理学',
  philosophy: '哲学',
  literature: '文学',
};

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function createId(prefix = 's'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function makeExcerpt(text: string, maxLen = 42): string {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen)}…` : clean;
}

export function sanitizeClientBaseUrl(raw?: string): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function normalizeTheme(raw?: string | null): ThemeChoice {
  return raw === 'vienna' ? 'vienna' : 'paper';
}

export function applyDocumentTheme(theme: ThemeChoice): void {
  const normalized = normalizeTheme(theme);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = normalized;
    const meta = document.getElementById('themeColorMeta');
    if (meta) {
      meta.setAttribute('content', normalized === 'vienna' ? '#12110F' : '#F6F2EA');
    }
  }
  try {
    localStorage.setItem('longtable_theme_v2', normalized);
  } catch {
    // ignore storage errors
  }
}
