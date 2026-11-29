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
  assessSafety,
  buildClarifyResponse,
  buildCrisisResponse,
} from './safety.js';
import type {
  ChatMode,
  HistoryItem,
  MasterId,
  MasterProfile,
  MasterTurnResult,
  ProviderConfig,
  ReplyQuoteRef,
  RoomId,
  SpeakerRoleTag,
  StreamEvent,
} from './types.js';

export type EventCallback = (event: StreamEvent) => void;

const DEFAULT_ROUND_BUDGET_MS = 50_000;
const DEFAULT_TURN_TIMEOUT_MS = 22_000;

function makeTurnId(masterId: MasterId, idx: number): string {
  return `t_${Date.now().toString(36)}_${idx}_${masterId}_${Math.random().toString(36).slice(2, 5)}`;
}

function makeExcerpt(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 32 ? `${clean.slice(0, 32)}…` : clean;
}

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

async function emitDemoStreamingText(
  text: string,
  turnId: string,
  masterId: MasterId,
  onEvent: EventCallback,
  demoDelayMs: number,
  signal?: AbortSignal,
): Promise<void> {
  if (demoDelayMs <= 0) {
    onEvent({ type: 'speaker_delta', turnId, masterId, text });
    return;
  }

  const chunkSize = 5;
  const stepMs = Math.max(14, Math.min(28, Math.floor(demoDelayMs / 6)));
  for (let i = 0; i < text.length; i += chunkSize) {
    if (signal?.aborted) return;
    onEvent({
      type: 'speaker_delta',
      turnId,
      masterId,
      text: text.slice(i, i + chunkSize),
    });
    if (i + chunkSize < text.length) {
      await sleep(stepMs, signal);
    }
  }
}

async function produceSingleMasterTurn(options: {
  turnId: string;
  master: MasterProfile;
  peers: MasterProfile[];
  userMessage: string;
  history: HistoryItem[];
  mode: ChatMode;
  roleTag: SpeakerRoleTag;
  replyTo?: ReplyQuoteRef;
  providerConfig: ProviderConfig;
  previousTurns: MasterTurnResult[];
  isDebate?: boolean;
  debateRound?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  demoDelayMs?: number;
  onEvent: EventCallback;
}): Promise<{ turn?: MasterTurnResult; error?: string }> {
  const {
    turnId,
    master,
    peers,
    userMessage,
    history,
    mode,
    roleTag,
    replyTo,
    providerConfig,
    previousTurns,
    isDebate,
    debateRound,
    signal,
    timeoutMs,
    onEvent,
  } = options;

  const respondingTo =
    mode === 'roundtable' || isDebate
      ? replyTo
        ? [replyTo.shortName]
        : previousTurns.map((t) => t.shortName)
      : [];

  if (providerConfig.provider === 'demo') {
    const content = generateDemoReply({
      master,
      userMessage,
      mode,
      roleTag,
      previousSpeakers: previousTurns.map((t) => ({ id: t.masterId, shortName: t.shortName })),
      isDebate,
      debateRound,
    });
    await emitDemoStreamingText(content, turnId, master.id, onEvent, options.demoDelayMs ?? 120, signal);
    if (signal?.aborted) return {};
    return {
      turn: {
        turnId,
        masterId: master.id,
        masterName: master.name,
        shortName: master.shortName,
        school: master.school,
        domain: master.domain,
        livingAuthor: master.livingAuthor,
        accentColor: master.accentColor,
        monogram: master.monogram,
        avatar: master.avatar,
        content,
        respondingTo,
        replyTo,
        roleTag,
        providerUsed: 'demo',
      },
    };
  }

  const systemPrompt = buildMasterSystemPrompt(master, { peers, mode, roleTag, isDebate });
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
    roleTag,
  });

  const maxOutputTokens = roleTag === 'chime' ? 120 : 210;

  try {
    const content = await generateWithProvider({
      config: providerConfig,
      systemPrompt,
      userPrompt,
      signal,
      timeoutMs,
      maxOutputTokens,
      onDelta: (text) => {
        if (!signal?.aborted) {
          onEvent({ type: 'speaker_delta', turnId, masterId: master.id, text });
        }
      },
    });
    return {
      turn: {
        turnId,
        masterId: master.id,
        masterName: master.name,
        shortName: master.shortName,
        school: master.school,
        domain: master.domain,
        livingAuthor: master.livingAuthor,
        accentColor: master.accentColor,
        monogram: master.monogram,
        avatar: master.avatar,
        content,
        respondingTo,
        replyTo,
        roleTag,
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
  roomId?: RoomId;
  activeMasterIds: MasterId[];
  mode: ChatMode;
  history: HistoryItem[];
  providerConfig: ProviderConfig;
  onEvent: EventCallback;
  signal?: AbortSignal;
  demoDelayMs?: number;
  roundBudgetMs?: number;
}): Promise<MasterTurnResult[]> {
  const {
    message,
    roomId = 'psychology',
    activeMasterIds,
    mode,
    history,
    providerConfig,
    onEvent,
    signal,
    demoDelayMs = 120,
  } = options;

  const safety = assessSafety(message, history);
  if (safety.tier === 'crisis') {
    const crisis = buildCrisisResponse(safety.isFollowUp);
    onEvent({ type: 'meta', roomId, speakers: [], mode });
    onEvent({ type: 'crisis', content: crisis.content, resources: crisis.resources });
    onEvent({ type: 'done' });
    return [];
  }
  if (safety.tier === 'clarify') {
    const clarify = buildClarifyResponse(safety.isFollowUp);
    onEvent({ type: 'meta', roomId, speakers: [], mode });
    onEvent({ type: 'safety_clarify', content: clarify.content, resources: clarify.resources });
    onEvent({ type: 'done' });
    return [];
  }

  const { speakers, mentionedMasters, roleTags } = resolveSpeakers(message, activeMasterIds, {
    mode,
    history,
    roomId,
  });
  const speakerProfiles = speakers
    .map((id) => getMasterById(id))
    .filter((m): m is MasterProfile => Boolean(m));

  onEvent({
    type: 'meta',
    roomId,
    speakers,
    mode,
    mentionedMasters,
  });

  const roundBudgetMs =
    options.roundBudgetMs ?? (isPublicDeployment() ? DEFAULT_ROUND_BUDGET_MS : 60_000);
  const deadline = Date.now() + roundBudgetMs;

  const results: MasterTurnResult[] = [];

  if (mode === 'parallel') {
    const turnIds = speakerProfiles.map((m, idx) => makeTurnId(m.id, idx));
    speakerProfiles.forEach((master, idx) => {
      onEvent({
        type: 'speaker_start',
        turnId: turnIds[idx]!,
        masterId: master.id,
        shortName: master.shortName,
        roleTag: 'parallel',
      });
    });

    const perSpeakerBudget = Math.min(
      DEFAULT_TURN_TIMEOUT_MS + 4_000,
      Math.max(4_000, deadline - Date.now() - 1_500),
    );
    const tasks = speakerProfiles.map(async (master, idx) => {
      const turnId = turnIds[idx]!;
      const outcome = await produceSingleMasterTurn({
        turnId,
        master,
        peers: speakerProfiles,
        userMessage: message,
        history,
        mode,
        roleTag: 'parallel',
        providerConfig,
        previousTurns: [],
        signal,
        timeoutMs: perSpeakerBudget,
        demoDelayMs: providerConfig.provider === 'demo' ? demoDelayMs + idx * 40 : 0,
        onEvent,
      });
      if (!signal?.aborted) {
        if (outcome.turn) {
          onEvent({ type: 'speaker_done', turnId, turn: outcome.turn });
        } else if (outcome.error) {
          onEvent({
            type: 'error',
            turnId,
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
      const rawRoleTag = roleTags[i] ?? (i === 0 ? 'lead' : 'chime');
      // If the lead speaker failed (results.length === 0), promote the chime speaker to lead so it doesn't try to quote a missing reply
      const roleTag: SpeakerRoleTag =
        rawRoleTag === 'chime' && results.length === 0 ? 'lead' : rawRoleTag;
      if (signal?.aborted) break;

      const remainingMs = deadline - Date.now();
      if (providerConfig.provider !== 'demo' && remainingMs < 2_500) {
        onEvent({
          type: 'error',
          message: `本轮总耗时接近服务端上限，${master.shortName} 暂未插话。`,
          masterId: master.id,
          shortName: master.shortName,
        });
        break;
      }

      const remainingSpeakers = speakerProfiles.length - i;
      const turnTimeoutMs = Math.min(
        DEFAULT_TURN_TIMEOUT_MS,
        Math.max(4_000, Math.floor((remainingMs - 1_000) / remainingSpeakers)),
      );

      const prevTurn = results[results.length - 1];
      const replyTo: ReplyQuoteRef | undefined = prevTurn
        ? {
            shortName: prevTurn.shortName,
            excerpt: makeExcerpt(prevTurn.content),
            turnId: prevTurn.turnId,
          }
        : undefined;

      const turnId = makeTurnId(master.id, i);
      onEvent({
        type: 'speaker_start',
        turnId,
        masterId: master.id,
        shortName: master.shortName,
        roleTag,
        replyTo,
      });

      const outcome = await produceSingleMasterTurn({
        turnId,
        master,
        peers: speakerProfiles,
        userMessage: message,
        history,
        mode,
        roleTag,
        replyTo,
        providerConfig,
        previousTurns: results,
        signal,
        timeoutMs: turnTimeoutMs,
        demoDelayMs,
        onEvent,
      });

      if (outcome.turn) {
        results.push(outcome.turn);
        if (!signal?.aborted) {
          onEvent({ type: 'speaker_done', turnId, turn: outcome.turn });
        }
      } else if (outcome.error && !signal?.aborted) {
        onEvent({
          type: 'error',
          turnId,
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

/**
 * "让他们再聊一句" — continues the conversation with 2 lively back-and-forth turns
 * building directly off the latest master's statement, without re-lecturing the whole table.
 */
export async function runDebateRound(options: {
  topic?: string;
  roomId?: RoomId;
  debateRound?: number;
  activeMasterIds: MasterId[];
  history: HistoryItem[];
  providerConfig: ProviderConfig;
  onEvent: EventCallback;
  signal?: AbortSignal;
  demoDelayMs?: number;
  roundBudgetMs?: number;
}): Promise<MasterTurnResult[]> {
  const {
    roomId = 'psychology',
    activeMasterIds,
    history,
    providerConfig,
    onEvent,
    signal,
    demoDelayMs = 120,
  } = options;

  const validIds = activeMasterIds.filter(
    (id, idx, arr) => isValidMasterId(id) && arr.indexOf(id) === idx,
  );
  const selectedIds = validIds.length >= 2 ? validIds : getDefaultActiveMasterIds(roomId);

  const lastUserMessage =
    options.topic?.trim() ||
    [...history].reverse().find((h) => h.role === 'user')?.content ||
    '刚才聊的话题';

  const safety = assessSafety(lastUserMessage, history);
  if (safety.tier === 'crisis') {
    const crisis = buildCrisisResponse(safety.isFollowUp);
    onEvent({ type: 'meta', roomId, speakers: [], mode: 'roundtable', isDebate: true });
    onEvent({ type: 'crisis', content: crisis.content, resources: crisis.resources });
    onEvent({ type: 'done' });
    return [];
  }
  if (safety.tier === 'clarify') {
    const clarify = buildClarifyResponse(safety.isFollowUp);
    onEvent({ type: 'meta', roomId, speakers: [], mode: 'roundtable', isDebate: true });
    onEvent({ type: 'safety_clarify', content: clarify.content, resources: clarify.resources });
    onEvent({ type: 'done' });
    return [];
  }

  const lastMasterEntry = [...history].reverse().find((h) => h.role === 'master');
  const debateRoundIndex =
    typeof options.debateRound === 'number' && Number.isInteger(options.debateRound) && options.debateRound >= 0
      ? options.debateRound
      : 0;

  // Pick a speaker DIFFERENT from the last speaker to jump in first, plus 1 contrasting chime-in
  const candidates = selectedIds.filter((id) => id !== lastMasterEntry?.masterId);
  const openerIdx = debateRoundIndex % Math.max(1, candidates.length);
  const firstId = candidates[openerIdx] ?? selectedIds[0]!;
  const secondPool = selectedIds.filter((id) => id !== firstId);
  const secondId = secondPool[(debateRoundIndex + 1) % secondPool.length] ?? secondPool[0]!;
  const orderedIds: MasterId[] = [firstId, secondId];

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
    options.roundBudgetMs ?? (isPublicDeployment() ? DEFAULT_ROUND_BUDGET_MS : 60_000);
  const deadline = Date.now() + roundBudgetMs;

  const results: MasterTurnResult[] = [];
  for (let i = 0; i < speakerProfiles.length; i += 1) {
    const master = speakerProfiles[i]!;
    const roleTag: SpeakerRoleTag = i === 0 ? 'lead' : 'chime';
    if (signal?.aborted) break;

    const remainingMs = deadline - Date.now();
    if (providerConfig.provider !== 'demo' && remainingMs < 2_500) {
      onEvent({
        type: 'error',
        message: `本轮续聊总耗时接近上限，${master.shortName} 暂未接话。`,
        masterId: master.id,
        shortName: master.shortName,
      });
      break;
    }

    const remainingSpeakers = speakerProfiles.length - i;
    const turnTimeoutMs = Math.min(
      DEFAULT_TURN_TIMEOUT_MS,
      Math.max(4_000, Math.floor((remainingMs - 1_000) / remainingSpeakers)),
    );

    const quoteSource =
      results[results.length - 1] ??
      (lastMasterEntry
        ? {
            shortName:
              lastMasterEntry.masterName ??
              getMasterById(lastMasterEntry.masterId ?? '')?.shortName ??
              '上一位',
            content: lastMasterEntry.content,
            turnId: lastMasterEntry.turnId,
          }
        : undefined);

    const replyTo: ReplyQuoteRef | undefined = quoteSource
      ? {
          shortName: quoteSource.shortName,
          excerpt: makeExcerpt(quoteSource.content),
          turnId: quoteSource.turnId,
        }
      : undefined;

    const turnId = makeTurnId(master.id, i);
    onEvent({
      type: 'speaker_start',
      turnId,
      masterId: master.id,
      shortName: master.shortName,
      roleTag,
      replyTo,
    });

    const outcome = await produceSingleMasterTurn({
      turnId,
      master,
      peers: speakerProfiles,
      userMessage: lastUserMessage,
      history,
      mode: 'roundtable',
      roleTag,
      replyTo,
      providerConfig,
      previousTurns: results,
      isDebate: true,
      debateRound: debateRoundIndex,
      signal,
      timeoutMs: turnTimeoutMs,
      demoDelayMs,
      onEvent,
    });

    if (outcome.turn) {
      results.push(outcome.turn);
      if (!signal?.aborted) {
        onEvent({ type: 'speaker_done', turnId, turn: outcome.turn });
      }
    } else if (outcome.error && !signal?.aborted) {
      onEvent({
        type: 'error',
        turnId,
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
