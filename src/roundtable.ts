import { generateDemoReply } from './demoEngine.js';
import { isPublicDeployment } from './guardrails.js';
import {
  buildMasterSystemPrompt,
  buildTurnUserPrompt,
  getDefaultActiveMasterIds,
  getMasterById,
  isValidMasterId,
  resolveSpeakers,
} from './personas.js';
import { generateWithProvider } from './providers.js';
import {
  buildCrisisResponse,
  detectCrisisLanguage,
  isConversationPausedForCrisis,
} from './safety.js';
import type {
  ChatMode,
  HistoryItem,
  MasterId,
  MasterProfile,
  MasterTurnResult,
  ProviderConfig,
  StreamEvent,
} from './types.js';

export type EventCallback = (event: StreamEvent) => void;

const DEFAULT_ROUND_BUDGET_MS = 50_000;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Aborted'));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new Error('Aborted'));
      },
      { once: true },
    );
  });
}

async function produceSingleMasterTurn(options: {
  master: MasterProfile;
  peers: MasterProfile[];
  userMessage: string;
  history: HistoryItem[];
  mode: ChatMode;
  providerConfig: ProviderConfig;
  previousTurns: MasterTurnResult[];
  isDebate?: boolean;
  debateRound?: number;
  priorHighlight?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  demoDelayMs?: number;
}): Promise<{ turn?: MasterTurnResult; error?: string }> {
  const {
    master,
    peers,
    userMessage,
    history,
    mode,
    providerConfig,
    previousTurns,
    isDebate,
    debateRound,
    priorHighlight,
    signal,
    timeoutMs,
  } = options;

  const respondingTo =
    mode === 'roundtable' || isDebate ? previousTurns.map((t) => t.shortName) : [];

  if (providerConfig.provider === 'demo') {
    if ((options.demoDelayMs ?? 0) > 0) {
      await sleep(options.demoDelayMs!, signal);
    }
    const content = generateDemoReply({
      master,
      userMessage,
      mode,
      previousSpeakers: previousTurns.map((t) => ({ id: t.masterId, shortName: t.shortName })),
      isDebate,
      debateRound,
      priorHighlight,
    });
    return {
      turn: {
        masterId: master.id,
        masterName: master.name,
        shortName: master.shortName,
        school: master.school,
        accentColor: master.accentColor,
        monogram: master.monogram,
        content,
        respondingTo,
        providerUsed: 'demo',
      },
    };
  }

  const systemPrompt = buildMasterSystemPrompt(master, { peers, mode, isDebate });
  const userPrompt = buildTurnUserPrompt({
    userMessage,
    history: history.filter((h) => h.role === 'user' || h.role === 'master'),
    currentRoundTurns:
      mode === 'roundtable' || isDebate
        ? previousTurns.map((t) => ({
            shortName: t.shortName,
            school: t.school,
            content: t.content,
          }))
        : [],
    isDebate,
  });

  try {
    const content = await generateWithProvider({
      config: providerConfig,
      systemPrompt,
      userPrompt,
      signal,
      timeoutMs,
    });
    return {
      turn: {
        masterId: master.id,
        masterName: master.name,
        shortName: master.shortName,
        school: master.school,
        accentColor: master.accentColor,
        monogram: master.monogram,
        content,
        respondingTo,
        providerUsed: providerConfig.provider,
      },
    };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : '模型调用失败';
    return { error: errorMsg };
  }
}

export async function runChatRound(options: {
  message: string;
  activeMasterIds: MasterId[];
  mode: ChatMode;
  history: HistoryItem[];
  providerConfig: ProviderConfig;
  onEvent: EventCallback;
  signal?: AbortSignal;
  demoDelayMs?: number;
  roundBudgetMs?: number;
}): Promise<MasterTurnResult[]> {
  const { message, activeMasterIds, mode, history, providerConfig, onEvent, signal, demoDelayMs = 180 } =
    options;

  const isDirectCrisis = detectCrisisLanguage(message);
  if (isConversationPausedForCrisis(message, history)) {
    const crisis = buildCrisisResponse(!isDirectCrisis);
    onEvent({ type: 'meta', speakers: [], mode });
    onEvent({ type: 'crisis', content: crisis.content, resources: crisis.resources });
    onEvent({ type: 'done' });
    return [];
  }

  const { speakers, mentionedMasters } = resolveSpeakers(message, activeMasterIds);
  const speakerProfiles = speakers
    .map((id) => getMasterById(id))
    .filter((m): m is MasterProfile => Boolean(m));

  onEvent({
    type: 'meta',
    speakers,
    mode,
    mentionedMasters,
  });

  const roundBudgetMs =
    options.roundBudgetMs ?? (isPublicDeployment() ? DEFAULT_ROUND_BUDGET_MS : 90_000);
  const deadline = Date.now() + roundBudgetMs;

  const results: MasterTurnResult[] = [];

  if (mode === 'parallel') {
    for (const master of speakerProfiles) {
      onEvent({ type: 'speaker_start', masterId: master.id, shortName: master.shortName });
    }
    const perSpeakerBudget = Math.min(25_000, Math.max(5_000, deadline - Date.now() - 1_500));
    const tasks = speakerProfiles.map(async (master, idx) => {
      const outcome = await produceSingleMasterTurn({
        master,
        peers: speakerProfiles,
        userMessage: message,
        history,
        mode,
        providerConfig,
        previousTurns: [],
        signal,
        timeoutMs: perSpeakerBudget,
        demoDelayMs: providerConfig.provider === 'demo' ? demoDelayMs + idx * 90 : 0,
      });
      if (!signal?.aborted) {
        if (outcome.turn) {
          onEvent({ type: 'speaker_done', turn: outcome.turn });
        } else if (outcome.error) {
          onEvent({
            type: 'error',
            message: `${master.shortName}：${outcome.error}`,
            masterId: master.id,
            shortName: master.shortName,
          });
        }
      }
      return outcome.turn ?? null;
    });
    const settled = await Promise.all(tasks);
    for (const item of settled) {
      if (item) results.push(item);
    }
  } else {
    for (let i = 0; i < speakerProfiles.length; i += 1) {
      const master = speakerProfiles[i]!;
      if (signal?.aborted) break;

      const remainingMs = deadline - Date.now();
      if (providerConfig.provider !== 'demo' && remainingMs < 2_500) {
        onEvent({
          type: 'error',
          message: `本轮总耗时接近服务端上限，${master.shortName} 暂未发言，请精简阵容或开启「平行齐答」重试。`,
          masterId: master.id,
          shortName: master.shortName,
        });
        break;
      }

      const remainingSpeakers = speakerProfiles.length - i;
      const turnTimeoutMs = Math.min(22_000, Math.max(4_000, Math.floor((remainingMs - 1_000) / remainingSpeakers)));

      onEvent({ type: 'speaker_start', masterId: master.id, shortName: master.shortName });
      const outcome = await produceSingleMasterTurn({
        master,
        peers: speakerProfiles,
        userMessage: message,
        history,
        mode,
        providerConfig,
        previousTurns: results,
        signal,
        timeoutMs: turnTimeoutMs,
        demoDelayMs,
      });
      if (outcome.turn) {
        results.push(outcome.turn);
        if (!signal?.aborted) {
          onEvent({ type: 'speaker_done', turn: outcome.turn });
        }
      } else if (outcome.error && !signal?.aborted) {
        onEvent({
          type: 'error',
          message: `${master.shortName}：${outcome.error}`,
          masterId: master.id,
          shortName: master.shortName,
        });
      }
    }
  }

  if (!signal?.aborted) {
    onEvent({ type: 'done' });
  }
  return results;
}

export async function runDebateRound(options: {
  topic?: string;
  debateRound?: number;
  activeMasterIds: MasterId[];
  history: HistoryItem[];
  providerConfig: ProviderConfig;
  onEvent: EventCallback;
  signal?: AbortSignal;
  demoDelayMs?: number;
  roundBudgetMs?: number;
}): Promise<MasterTurnResult[]> {
  const { activeMasterIds, history, providerConfig, onEvent, signal, demoDelayMs = 200 } = options;

  const validIds = activeMasterIds.filter((id, idx, arr) => isValidMasterId(id) && arr.indexOf(id) === idx);
  const selectedIds = validIds.length >= 2 ? validIds : getDefaultActiveMasterIds();

  const lastUserMessage =
    options.topic?.trim() ||
    [...history].reverse().find((h) => h.role === 'user')?.content ||
    '我们刚才讨论的核心困惑';

  if (isConversationPausedForCrisis(lastUserMessage, history)) {
    const crisis = buildCrisisResponse(!detectCrisisLanguage(lastUserMessage));
    onEvent({ type: 'meta', speakers: [], mode: 'roundtable', isDebate: true });
    onEvent({ type: 'crisis', content: crisis.content, resources: crisis.resources });
    onEvent({ type: 'done' });
    return [];
  }

  // Prefer explicit debateRound passed by client (survives >7 consecutive debates even after history window trims);
  // fall back to history count when omitted.
  let lastUserIdx = -1;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    if (history[i]?.role === 'user') {
      lastUserIdx = i;
      break;
    }
  }
  const masterRepliesSinceUser = history.slice(lastUserIdx + 1).filter((h) => h.role === 'master');
  const inferredDebateIndex = Math.max(0, Math.ceil(masterRepliesSinceUser.length / selectedIds.length) - 1);
  const debateRoundIndex =
    typeof options.debateRound === 'number' && Number.isInteger(options.debateRound) && options.debateRound >= 0
      ? options.debateRound
      : inferredDebateIndex;

  const rotationOffset = (debateRoundIndex + 1) % selectedIds.length;
  const orderedIds = [
    ...selectedIds.slice(rotationOffset),
    ...selectedIds.slice(0, rotationOffset),
  ];

  const lastMasterContent = masterRepliesSinceUser[masterRepliesSinceUser.length - 1]?.content ?? '';
  const priorHighlight = lastMasterContent
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 28);

  const speakerProfiles = orderedIds
    .map((id) => getMasterById(id))
    .filter((m): m is MasterProfile => Boolean(m));

  onEvent({
    type: 'meta',
    speakers: orderedIds,
    mode: 'roundtable',
    isDebate: true,
  });

  const roundBudgetMs =
    options.roundBudgetMs ?? (isPublicDeployment() ? DEFAULT_ROUND_BUDGET_MS : 90_000);
  const deadline = Date.now() + roundBudgetMs;

  const results: MasterTurnResult[] = [];
  for (let i = 0; i < speakerProfiles.length; i += 1) {
    const master = speakerProfiles[i]!;
    if (signal?.aborted) break;

    const remainingMs = deadline - Date.now();
    if (providerConfig.provider !== 'demo' && remainingMs < 2_500) {
      onEvent({
        type: 'error',
        message: `本轮交锋总耗时接近服务端上限，${master.shortName} 暂未发言。`,
        masterId: master.id,
        shortName: master.shortName,
      });
      break;
    }

    const remainingSpeakers = speakerProfiles.length - i;
    const turnTimeoutMs = Math.min(22_000, Math.max(4_000, Math.floor((remainingMs - 1_000) / remainingSpeakers)));

    onEvent({ type: 'speaker_start', masterId: master.id, shortName: master.shortName });
    const outcome = await produceSingleMasterTurn({
      master,
      peers: speakerProfiles,
      userMessage: lastUserMessage,
      history,
      mode: 'roundtable',
      providerConfig,
      previousTurns: results,
      isDebate: true,
      debateRound: debateRoundIndex,
      priorHighlight,
      signal,
      timeoutMs: turnTimeoutMs,
      demoDelayMs,
    });
    if (outcome.turn) {
      results.push(outcome.turn);
      if (!signal?.aborted) {
        onEvent({ type: 'speaker_done', turn: outcome.turn });
      }
    } else if (outcome.error && !signal?.aborted) {
      onEvent({
        type: 'error',
        message: `${master.shortName}：${outcome.error}`,
        masterId: master.id,
        shortName: master.shortName,
      });
    }
  }

  if (!signal?.aborted) {
    onEvent({ type: 'done' });
  }
  return results;
}
