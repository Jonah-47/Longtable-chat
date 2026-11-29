import { performance } from 'node:perf_hooks';
import { generateDemoReply } from './demoEngine.js';
import { isPublicDeployment } from './guardrails.js';
import { emitObservabilityLog, recordTraceNode } from './observability.js';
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
  PinnedQuoteInput,
  ProviderConfig,
  ReplyQuoteRef,
  RoomId,
  RoundStatus,
  SpeakerRoleTag,
  StreamEvent,
  TargetTurnRef,
  ThinkingTier,
} from './types.js';

export type EventCallback = (event: StreamEvent) => void;

const DEFAULT_ROUND_BUDGET_MS = 55_000;
const DEFAULT_TURN_TIMEOUT_MS = 26_000;

function makeTurnId(masterId: MasterId, idx: number): string {
  return `t_${Date.now().toString(36)}_${idx}_${masterId}_${Math.random().toString(36).slice(2, 5)}`;
}

function makeExcerpt(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 42 ? `${clean.slice(0, 42)}…` : clean;
}

function resolveThinkingLevel(
  tier: ThinkingTier | undefined,
  roleTag: SpeakerRoleTag,
): 'low' | 'medium' | 'high' {
  if (roleTag === 'expand') return 'high';
  if (!tier) return 'high'; // Preserve V1 default when callers omit thinkingTier
  if (tier === 'quick') return 'low';
  if (tier === 'balanced') {
    return roleTag === 'chime' ? 'low' : 'medium';
  }
  return roleTag === 'chime' ? 'medium' : 'high';
}

function resolveMaxOutputTokens(tier: ThinkingTier | undefined, roleTag: SpeakerRoleTag): number {
  if (roleTag === 'expand') return 560;
  if (roleTag === 'chime') {
    return tier === 'deep' ? 220 : 150;
  }
  if (tier === 'deep') return 320;
  if (tier === 'quick') return 160;
  return 220;
}

function computeRoundOutcome(
  plannedSpeakers: MasterId[],
  completedTurns: MasterTurnResult[],
): { roundStatus: RoundStatus; missingSpeakers: MasterId[] } {
  const completedIds = new Set(completedTurns.map((t) => t.masterId));
  const missingSpeakers = plannedSpeakers.filter((id) => !completedIds.has(id));
  if (missingSpeakers.length === 0) {
    return { roundStatus: 'complete', missingSpeakers: [] };
  }
  if (completedTurns.length > 0) {
    return { roundStatus: 'partial', missingSpeakers };
  }
  return { roundStatus: 'failed', missingSpeakers };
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
  stanceLabel?: string;
  replyTo?: ReplyQuoteRef;
  targetTurn?: TargetTurnRef;
  pinnedQuotes?: PinnedQuoteInput[];
  sessionSummary?: string;
  thinkingTier?: ThinkingTier;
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
    stanceLabel,
    replyTo,
    targetTurn,
    pinnedQuotes,
    sessionSummary,
    thinkingTier,
    providerConfig,
    previousTurns,
    isDebate,
    debateRound,
    signal,
    timeoutMs,
    onEvent,
  } = options;

  const respondingTo =
    mode === 'roundtable' || isDebate || roleTag === 'expand'
      ? replyTo
        ? [replyTo.shortName]
        : previousTurns.map((t) => t.shortName)
      : [];

  if (providerConfig.provider === 'demo') {
    const baseContent = generateDemoReply({
      master,
      userMessage,
      mode,
      roleTag: roleTag === 'expand' ? 'lead' : roleTag,
      previousSpeakers: previousTurns.map((t) => ({ id: t.masterId, shortName: t.shortName })),
      isDebate,
      debateRound,
    });
    const content =
      roleTag === 'expand' && targetTurn
        ? `${baseContent}\n\n如果顺着刚才那句「${makeExcerpt(targetTurn.content)}」再往下拆一层，真正值得留意的往往不是表面的对错，而是这个判断成立的前提：当你把精力全耗在维持外部尺度时，内心真正想保护的东西反而退到了阴影里。`
        : baseContent;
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
        stanceLabel,
        providerUsed: 'demo',
      },
    };
  }

  const systemPrompt = buildMasterSystemPrompt(master, {
    peers,
    mode,
    roleTag,
    isDebate,
    thinkingTier,
  });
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
    targetTurn,
    pinnedQuotes,
    sessionSummary,
  });

  const maxOutputTokens = resolveMaxOutputTokens(thinkingTier, roleTag);
  const thinkingLevel = resolveThinkingLevel(thinkingTier, roleTag);

  try {
    const content = await generateWithProvider({
      config: providerConfig,
      systemPrompt,
      userPrompt,
      signal,
      timeoutMs,
      maxOutputTokens,
      thinkingLevel,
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
        stanceLabel,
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
  thinkingTier?: ThinkingTier;
  pinnedQuotes?: PinnedQuoteInput[];
  targetTurn?: TargetTurnRef;
  preferredResponderId?: MasterId;
  expandTurn?: boolean;
  sessionSummary?: string;
  retrySpeakerIds?: MasterId[];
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
    thinkingTier,
    pinnedQuotes,
    targetTurn,
    preferredResponderId,
    expandTurn,
    sessionSummary,
    retrySpeakerIds,
    onEvent,
    signal,
    demoDelayMs = 120,
  } = options;

  const roundStart = performance.now();
  recordTraceNode('roundtable.chat');

  const safety = assessSafety(message, history);
  if (safety.tier === 'crisis') {
    recordTraceNode('safety.crisis');
    emitObservabilityLog({
      level: 'warn',
      category: 'stream',
      event: 'roundtable.safety_blocked',
      node: 'safety.crisis',
      durationMs: performance.now() - roundStart,
      meta: { roomId, tier: 'crisis', isFollowUp: safety.isFollowUp },
    });
    const crisis = buildCrisisResponse(safety.isFollowUp);
    onEvent({ type: 'meta', roomId, speakers: [], mode, thinkingTier });
    onEvent({ type: 'crisis', content: crisis.content, resources: crisis.resources });
    onEvent({ type: 'done', roundStatus: 'blocked', missingSpeakers: [] });
    return [];
  }
  if (safety.tier === 'clarify') {
    recordTraceNode('safety.clarify');
    emitObservabilityLog({
      level: 'warn',
      category: 'stream',
      event: 'roundtable.safety_blocked',
      node: 'safety.clarify',
      durationMs: performance.now() - roundStart,
      meta: { roomId, tier: 'clarify', isFollowUp: safety.isFollowUp },
    });
    const clarify = buildClarifyResponse(safety.isFollowUp);
    onEvent({ type: 'meta', roomId, speakers: [], mode, thinkingTier });
    onEvent({ type: 'safety_clarify', content: clarify.content, resources: clarify.resources });
    onEvent({ type: 'done', roundStatus: 'blocked', missingSpeakers: [] });
    return [];
  }

  let speakers: MasterId[];
  let mentionedMasters: MasterId[];
  let roleTags: SpeakerRoleTag[];

  if (expandTurn && targetTurn?.masterId && isValidMasterId(targetTurn.masterId)) {
    speakers = [targetTurn.masterId];
    mentionedMasters = [];
    roleTags = ['expand'];
  } else if (retrySpeakerIds && retrySpeakerIds.length > 0) {
    speakers = retrySpeakerIds.filter((id) => isValidMasterId(id)).slice(0, 5);
    mentionedMasters = [];
    roleTags = speakers.map((_, i) => (targetTurn || i > 0 ? 'chime' : 'lead'));
  } else {
    const resolved = resolveSpeakers(message, activeMasterIds, {
      mode,
      history,
      roomId,
      preferredResponderId,
      hasTargetTurn: Boolean(targetTurn),
    });
    speakers = resolved.speakers;
    mentionedMasters = resolved.mentionedMasters;
    roleTags = resolved.roleTags;
  }

  const speakerProfiles = speakers
    .map((id) => getMasterById(id))
    .filter((m): m is MasterProfile => Boolean(m));

  emitObservabilityLog({
    level: 'info',
    category: 'stream',
    event: 'roundtable.start',
    node: 'roundtable.chat',
    meta: {
      roomId,
      mode,
      provider: providerConfig.provider,
      thinkingTier: thinkingTier ?? 'default',
      speakers,
      expandTurn: Boolean(expandTurn),
      hasTargetTurn: Boolean(targetTurn),
      pinnedCount: pinnedQuotes?.length ?? 0,
    },
  });

  onEvent({
    type: 'meta',
    roomId,
    speakers,
    mode,
    mentionedMasters,
    thinkingTier,
    expandTurn: Boolean(expandTurn),
  });

  const roundBudgetMs =
    options.roundBudgetMs ?? (isPublicDeployment() ? DEFAULT_ROUND_BUDGET_MS : 60_000);
  const deadline = Date.now() + roundBudgetMs;

  const results: MasterTurnResult[] = [];

  if (mode === 'parallel' && !expandTurn && !targetTurn) {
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
        pinnedQuotes,
        sessionSummary,
        thinkingTier,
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
          emitObservabilityLog({
            level: 'warn',
            category: 'stream',
            event: 'roundtable.turn.error',
            node: 'roundtable.chat.parallel',
            errorCode: 'SPEAKER_TURN_ERROR',
            errorMessage: outcome.error,
            meta: { masterId: master.id, turnId },
          });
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
      const roleTag: SpeakerRoleTag =
        rawRoleTag === 'chime' && results.length === 0 && !targetTurn ? 'lead' : rawRoleTag;
      if (signal?.aborted) break;

      const remainingMs = deadline - Date.now();
      if (providerConfig.provider !== 'demo' && remainingMs < 2_500) {
        emitObservabilityLog({
          level: 'warn',
          category: 'stream',
          event: 'roundtable.budget_exhausted',
          node: 'roundtable.chat',
          durationMs: performance.now() - roundStart,
          timeoutMs: roundBudgetMs,
          errorCode: 'ROUND_BUDGET_EXHAUSTED',
          errorMessage: `Remaining budget ${remainingMs}ms insufficient for ${master.id}`,
          meta: { masterId: master.id, remainingMs, roundBudgetMs },
        });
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
      const effectiveTarget: TargetTurnRef | undefined = prevTurn
        ? {
            turnId: prevTurn.turnId,
            masterId: prevTurn.masterId,
            shortName: prevTurn.shortName,
            content: prevTurn.content,
          }
        : i === 0
          ? targetTurn
          : undefined;

      const replyTo: ReplyQuoteRef | undefined = effectiveTarget
        ? {
            shortName: effectiveTarget.shortName,
            excerpt: makeExcerpt(effectiveTarget.content),
            turnId: effectiveTarget.turnId,
          }
        : undefined;

      const stanceLabel =
        roleTag === 'expand'
          ? '深入展开'
          : roleTag === 'chime' && replyTo
            ? `回应 ${replyTo.shortName}`
            : undefined;

      const turnId = makeTurnId(master.id, i);
      onEvent({
        type: 'speaker_start',
        turnId,
        masterId: master.id,
        shortName: master.shortName,
        roleTag,
        replyTo,
        stanceLabel,
      });

      const outcome = await produceSingleMasterTurn({
        turnId,
        master,
        peers: speakerProfiles,
        userMessage: message,
        history,
        mode,
        roleTag,
        stanceLabel,
        replyTo,
        targetTurn: effectiveTarget,
        pinnedQuotes,
        sessionSummary,
        thinkingTier,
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
        emitObservabilityLog({
          level: 'warn',
          category: 'stream',
          event: 'roundtable.turn.error',
          node: 'roundtable.chat',
          errorCode: 'SPEAKER_TURN_ERROR',
          errorMessage: outcome.error,
          meta: { masterId: master.id, turnId },
        });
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

  const { roundStatus, missingSpeakers } = computeRoundOutcome(speakers, results);
  emitObservabilityLog({
    level: signal?.aborted
      ? 'warn'
      : roundStatus === 'complete'
        ? 'info'
        : roundStatus === 'partial'
          ? 'warn'
          : 'error',
    category: 'stream',
    event: signal?.aborted ? 'roundtable.aborted' : 'roundtable.complete',
    node: 'roundtable.chat',
    durationMs: performance.now() - roundStart,
    meta: {
      roomId,
      mode,
      provider: providerConfig.provider,
      roundStatus: signal?.aborted ? 'aborted' : roundStatus,
      missingSpeakers,
      completedCount: results.length,
      plannedCount: speakers.length,
    },
  });

  if (!signal?.aborted) {
    onEvent({ type: 'done', roundStatus, missingSpeakers });
  }
  return results;
}

/**
 * "让他们再聊一句" / targeted follow-up — continues the conversation with back-and-forth turns
 * anchored directly on a specific judgment (`targetTurn` or latest master's statement).
 */
export async function runDebateRound(options: {
  topic?: string;
  roomId?: RoomId;
  debateRound?: number;
  activeMasterIds: MasterId[];
  history: HistoryItem[];
  providerConfig: ProviderConfig;
  thinkingTier?: ThinkingTier;
  pinnedQuotes?: PinnedQuoteInput[];
  targetTurn?: TargetTurnRef;
  preferredResponderId?: MasterId;
  sessionSummary?: string;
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
    thinkingTier,
    pinnedQuotes,
    targetTurn,
    preferredResponderId,
    sessionSummary,
    onEvent,
    signal,
    demoDelayMs = 120,
  } = options;

  const roundStart = performance.now();
  recordTraceNode('roundtable.debate');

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
    recordTraceNode('safety.crisis');
    emitObservabilityLog({
      level: 'warn',
      category: 'stream',
      event: 'roundtable.safety_blocked',
      node: 'safety.crisis',
      durationMs: performance.now() - roundStart,
      meta: { roomId, tier: 'crisis', isDebate: true, isFollowUp: safety.isFollowUp },
    });
    const crisis = buildCrisisResponse(safety.isFollowUp);
    onEvent({ type: 'meta', roomId, speakers: [], mode: 'roundtable', isDebate: true, thinkingTier });
    onEvent({ type: 'crisis', content: crisis.content, resources: crisis.resources });
    onEvent({ type: 'done', roundStatus: 'blocked', missingSpeakers: [] });
    return [];
  }
  if (safety.tier === 'clarify') {
    recordTraceNode('safety.clarify');
    emitObservabilityLog({
      level: 'warn',
      category: 'stream',
      event: 'roundtable.safety_blocked',
      node: 'safety.clarify',
      durationMs: performance.now() - roundStart,
      meta: { roomId, tier: 'clarify', isDebate: true, isFollowUp: safety.isFollowUp },
    });
    const clarify = buildClarifyResponse(safety.isFollowUp);
    onEvent({ type: 'meta', roomId, speakers: [], mode: 'roundtable', isDebate: true, thinkingTier });
    onEvent({ type: 'safety_clarify', content: clarify.content, resources: clarify.resources });
    onEvent({ type: 'done', roundStatus: 'blocked', missingSpeakers: [] });
    return [];
  }

  const lastMasterEntry = [...history].reverse().find((h) => h.role === 'master');
  const debateRoundIndex =
    typeof options.debateRound === 'number' && Number.isInteger(options.debateRound) && options.debateRound >= 0
      ? options.debateRound
      : 0;

  let orderedIds: MasterId[];
  if (preferredResponderId && isValidMasterId(preferredResponderId) && targetTurn) {
    // Explicit "请某位回应这一句" in debate mode: 1 crisp focused response
    orderedIds = [preferredResponderId];
  } else {
    const avoidId = targetTurn?.masterId ?? lastMasterEntry?.masterId;
    const candidates = selectedIds.filter((id) => id !== avoidId);
    const firstId =
      preferredResponderId && isValidMasterId(preferredResponderId) && selectedIds.includes(preferredResponderId)
        ? preferredResponderId
        : candidates[debateRoundIndex % Math.max(1, candidates.length)] ?? selectedIds[0]!;
    const secondPool = selectedIds.filter((id) => id !== firstId);
    const secondId = secondPool[(debateRoundIndex + 1) % secondPool.length] ?? secondPool[0]!;
    orderedIds = [firstId, secondId];
  }

  const speakerProfiles = orderedIds
    .map((id) => getMasterById(id))
    .filter((m): m is MasterProfile => Boolean(m));

  emitObservabilityLog({
    level: 'info',
    category: 'stream',
    event: 'roundtable.start',
    node: 'roundtable.debate',
    meta: {
      roomId,
      isDebate: true,
      debateRound: debateRoundIndex,
      provider: providerConfig.provider,
      thinkingTier: thinkingTier ?? 'default',
      speakers: orderedIds,
      hasTargetTurn: Boolean(targetTurn),
    },
  });

  onEvent({
    type: 'meta',
    roomId,
    speakers: orderedIds,
    mode: 'roundtable',
    isDebate: true,
    thinkingTier,
  });

  const roundBudgetMs =
    options.roundBudgetMs ?? (isPublicDeployment() ? DEFAULT_ROUND_BUDGET_MS : 60_000);
  const deadline = Date.now() + roundBudgetMs;

  const results: MasterTurnResult[] = [];
  for (let i = 0; i < speakerProfiles.length; i += 1) {
    const master = speakerProfiles[i]!;
    const roleTag: SpeakerRoleTag = i === 0 && !targetTurn ? 'lead' : 'chime';
    if (signal?.aborted) break;

    const remainingMs = deadline - Date.now();
    if (providerConfig.provider !== 'demo' && remainingMs < 2_500) {
      emitObservabilityLog({
        level: 'warn',
        category: 'stream',
        event: 'roundtable.budget_exhausted',
        node: 'roundtable.debate',
        durationMs: performance.now() - roundStart,
        timeoutMs: roundBudgetMs,
        errorCode: 'ROUND_BUDGET_EXHAUSTED',
        errorMessage: `Remaining budget ${remainingMs}ms insufficient for ${master.id}`,
        meta: { masterId: master.id, remainingMs, roundBudgetMs },
      });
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

    const quoteSource: TargetTurnRef | undefined =
      results[results.length - 1]
        ? {
            turnId: results[results.length - 1]!.turnId,
            masterId: results[results.length - 1]!.masterId,
            shortName: results[results.length - 1]!.shortName,
            content: results[results.length - 1]!.content,
          }
        : targetTurn ??
          (lastMasterEntry
            ? {
                turnId: lastMasterEntry.turnId ?? '',
                masterId: lastMasterEntry.masterId,
                shortName:
                  lastMasterEntry.masterName ??
                  getMasterById(lastMasterEntry.masterId ?? '')?.shortName ??
                  '上一位',
                content: lastMasterEntry.content,
              }
            : undefined);

    const replyTo: ReplyQuoteRef | undefined = quoteSource
      ? {
          shortName: quoteSource.shortName,
          excerpt: makeExcerpt(quoteSource.content),
          turnId: quoteSource.turnId || undefined,
        }
      : undefined;

    const stanceLabel = replyTo ? `回应 ${replyTo.shortName}` : undefined;

    const turnId = makeTurnId(master.id, i);
    onEvent({
      type: 'speaker_start',
      turnId,
      masterId: master.id,
      shortName: master.shortName,
      roleTag,
      replyTo,
      stanceLabel,
    });

    const outcome = await produceSingleMasterTurn({
      turnId,
      master,
      peers: speakerProfiles,
      userMessage: lastUserMessage,
      history,
      mode: 'roundtable',
      roleTag,
      stanceLabel,
      replyTo,
      targetTurn: quoteSource,
      pinnedQuotes,
      sessionSummary,
      thinkingTier,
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
      emitObservabilityLog({
        level: 'warn',
        category: 'stream',
        event: 'roundtable.turn.error',
        node: 'roundtable.debate',
        errorCode: 'SPEAKER_TURN_ERROR',
        errorMessage: outcome.error,
        meta: { masterId: master.id, turnId },
      });
      onEvent({
        type: 'error',
        turnId,
        message: `${master.shortName}：${outcome.error}`,
        masterId: master.id,
        shortName: master.shortName,
      });
    }
  }

  const { roundStatus, missingSpeakers } = computeRoundOutcome(orderedIds, results);
  emitObservabilityLog({
    level: signal?.aborted
      ? 'warn'
      : roundStatus === 'complete'
        ? 'info'
        : roundStatus === 'partial'
          ? 'warn'
          : 'error',
    category: 'stream',
    event: signal?.aborted ? 'roundtable.aborted' : 'roundtable.complete',
    node: 'roundtable.debate',
    durationMs: performance.now() - roundStart,
    meta: {
      roomId,
      isDebate: true,
      debateRound: debateRoundIndex,
      provider: providerConfig.provider,
      roundStatus: signal?.aborted ? 'aborted' : roundStatus,
      missingSpeakers,
      completedCount: results.length,
      plannedCount: orderedIds.length,
    },
  });

  if (!signal?.aborted) {
    onEvent({ type: 'done', roundStatus, missingSpeakers });
  }
  return results;
}
