import { useEffect, useState } from 'react';
import type { ProviderKind, ServerConfig } from '../types';
import { sanitizeClientBaseUrl } from '../lib/utils';
import { ModalSheet } from './ui/ModalSheet';

interface SettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serverConfig: ServerConfig;
  provider: ProviderKind;
  geminiModel: string;
  openaiModel: string;
  openaiBaseUrl: string;
  apiKeys: { gemini: string; openai: string };
  passcode: string;
  onExportLogs?: () => void;
  onSave: (next: {
    provider: ProviderKind;
    geminiModel: string;
    openaiModel: string;
    openaiBaseUrl: string;
    apiKeys: { gemini: string; openai: string };
    passcode: string;
  }) => void;
}

export function SettingsModal({
  open,
  onOpenChange,
  serverConfig,
  provider,
  geminiModel,
  openaiModel,
  openaiBaseUrl,
  apiKeys,
  passcode,
  onExportLogs,
  onSave,
}: SettingsModalProps) {
  const [draftProvider, setDraftProvider] = useState<ProviderKind>(provider);
  const [draftGeminiModel, setDraftGeminiModel] = useState(geminiModel || serverConfig.defaultGeminiModel);
  const [draftGeminiKey, setDraftGeminiKey] = useState(apiKeys.gemini);
  const [draftOpenAiUrl, setDraftOpenAiUrl] = useState(openaiBaseUrl || serverConfig.defaultOpenAiBaseUrl);
  const [draftOpenAiModel, setDraftOpenAiModel] = useState(openaiModel || serverConfig.defaultOpenAiModel);
  const [draftOpenAiKey, setDraftOpenAiKey] = useState(apiKeys.openai);
  const [draftPasscode, setDraftPasscode] = useState(passcode);

  useEffect(() => {
    if (open) {
      setDraftProvider(provider);
      setDraftGeminiModel(geminiModel || serverConfig.defaultGeminiModel);
      setDraftGeminiKey(apiKeys.gemini);
      setDraftOpenAiUrl(openaiBaseUrl || serverConfig.defaultOpenAiBaseUrl);
      setDraftOpenAiModel(openaiModel || serverConfig.defaultOpenAiModel);
      setDraftOpenAiKey(apiKeys.openai);
      setDraftPasscode(passcode);
    }
  }, [open, provider, geminiModel, openaiModel, openaiBaseUrl, apiKeys, passcode, serverConfig]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const gModel = draftGeminiModel.trim();
    const oUrl = sanitizeClientBaseUrl(draftOpenAiUrl.trim());
    const oModel = draftOpenAiModel.trim();
    onSave({
      provider: draftProvider,
      geminiModel: gModel === serverConfig.defaultGeminiModel ? '' : gModel,
      openaiBaseUrl: oUrl === serverConfig.defaultOpenAiBaseUrl ? '' : oUrl,
      openaiModel: oModel === serverConfig.defaultOpenAiModel ? '' : oModel,
      apiKeys: {
        gemini: draftGeminiKey.trim(),
        openai: draftOpenAiKey.trim(),
      },
      passcode: draftPasscode.trim(),
    });
    onOpenChange(false);
  };

  return (
    <ModalSheet
      open={open}
      onOpenChange={onOpenChange}
      title="模型与接口设置"
      description="Key 与访问口令仅存当前页面内存，刷新即自动清除"
      footer={
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-full border border-[var(--border-strong)] px-4 py-1.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >
            取消
          </button>
          <button
            type="submit"
            form="settingsForm"
            className="rounded-full bg-[var(--ink)] px-5 py-1.5 text-xs font-medium text-[var(--canvas)]"
          >
            保存设置
          </button>
        </div>
      }
    >
      <form id="settingsForm" onSubmit={handleSubmit} className="space-y-4 p-5">
        <div className="space-y-1.5">
          <label htmlFor="providerSelect" className="block text-xs font-medium text-[var(--ink-muted)]">
            对话后端
          </label>
          <select
            id="providerSelect"
            value={draftProvider}
            onChange={(e) => setDraftProvider(e.target.value as ProviderKind)}
            className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--canvas)] px-3 py-2 text-sm text-[var(--ink)]"
          >
            <option value="demo">离线演示模式（内置 40 位人物短句模拟，无需 API Key）</option>
            <option value="gemini">Google Gemini API（@google/genai 流式）</option>
            <option value="openai">OpenAI 兼容接口（OpenAI / DeepSeek / Ollama 等）</option>
          </select>
          <p className="m-0 text-xs text-[var(--ink-dim)]">
            {draftProvider === 'gemini'
              ? serverConfig.hasServerGeminiKey
                ? '服务端已配置 GEMINI_API_KEY，下方 Key 可留空。'
                : '服务端未设置 GEMINI_API_KEY，请在下方填写或配置环境变量。'
              : draftProvider === 'openai'
                ? serverConfig.isPublicDeployment
                  ? '公网环境下仅允许标准 https:// 接口地址。'
                  : '支持标准 OpenAI 兼容接口（如 https://api.deepseek.com/v1 或本机 http://127.0.0.1:11434/v1）。'
                : '离线演示模式开箱即用，方便先体验长桌节奏与交锋。'}
          </p>
        </div>

        {draftProvider === 'gemini' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="geminiModelInput" className="block text-xs font-medium text-[var(--ink-muted)]">
                Gemini 模型
              </label>
              <input
                id="geminiModelInput"
                type="text"
                list="geminiModelPresets"
                value={draftGeminiModel}
                onChange={(e) => setDraftGeminiModel(e.target.value)}
                placeholder="gemini-4-hydrogen"
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--canvas)] px-3 py-2 text-sm text-[var(--ink)]"
              />
              <datalist id="geminiModelPresets">
                <option value="gemini-4-hydrogen" />
                <option value="gemini-4-argon" />
                <option value="gemini-4-neon" />
                <option value="gemini-3.5-flash-lite" />
              </datalist>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="geminiKeyInput" className="block text-xs font-medium text-[var(--ink-muted)]">
                Gemini API Key（可选，留空使用服务端环境变量）
              </label>
              <input
                id="geminiKeyInput"
                type="password"
                autoComplete="off"
                value={draftGeminiKey}
                onChange={(e) => setDraftGeminiKey(e.target.value)}
                placeholder="AIza..."
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--canvas)] px-3 py-2 text-sm text-[var(--ink)]"
              />
            </div>
          </div>
        )}

        {draftProvider === 'openai' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="openaiBaseUrlInput" className="block text-xs font-medium text-[var(--ink-muted)]">
                Base URL
              </label>
              <input
                id="openaiBaseUrlInput"
                type="url"
                value={draftOpenAiUrl}
                onChange={(e) => setDraftOpenAiUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--canvas)] px-3 py-2 text-sm text-[var(--ink)]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="openaiModelInput" className="block text-xs font-medium text-[var(--ink-muted)]">
                模型名称
              </label>
              <input
                id="openaiModelInput"
                type="text"
                value={draftOpenAiModel}
                onChange={(e) => setDraftOpenAiModel(e.target.value)}
                placeholder="gpt-4o-mini"
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--canvas)] px-3 py-2 text-sm text-[var(--ink)]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="openaiKeyInput" className="block text-xs font-medium text-[var(--ink-muted)]">
                API Key（可选）
              </label>
              <input
                id="openaiKeyInput"
                type="password"
                autoComplete="off"
                value={draftOpenAiKey}
                onChange={(e) => setDraftOpenAiKey(e.target.value)}
                placeholder="sk-..."
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--canvas)] px-3 py-2 text-sm text-[var(--ink)]"
              />
            </div>
          </div>
        )}

        {serverConfig.requiresPasscode && (
          <div className="space-y-1.5">
            <label htmlFor="passcodeSettingsInput" className="block text-xs font-medium text-[var(--ink-muted)]">
              访问口令
            </label>
            <input
              id="passcodeSettingsInput"
              type="password"
              autoComplete="off"
              value={draftPasscode}
              onChange={(e) => setDraftPasscode(e.target.value)}
              placeholder="输入访问口令（刷新页面后自动清除）"
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--canvas)] px-3 py-2 text-sm text-[var(--ink)]"
            />
          </div>
        )}

        {onExportLogs && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--ink)]">运行链路与存储日志</div>
              <p className="m-0 mt-0.5 text-[11px] text-[var(--ink-dim)]">
                导出本机请求耗时、异常状态与 IndexedDB 慢查询日志（已脱敏，不含 Key 或口令）
              </p>
            </div>
            <button
              type="button"
              onClick={onExportLogs}
              className="shrink-0 rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--accent-border)]"
            >
              导出排查日志
            </button>
          </div>
        )}

        <p className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--ink-muted)]">
          隐私保护：你填写的 API Key 与访问口令仅暂存于当前页面内存，绝不会写入 IndexedDB、localStorage、代码仓库或任何导出文件中。
        </p>
      </form>
    </ModalSheet>
  );
}
