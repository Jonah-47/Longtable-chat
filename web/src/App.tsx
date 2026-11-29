import {
  ArrowDown,
  Contrast,
  Download,
  Menu,
  MessageCircle,
  MoreHorizontal,
  Plus,
  Undo2,
} from 'lucide-react';
import { domMax, LazyMotion, MotionConfig } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ComposerIsland } from './components/ComposerIsland';
import { MessageStream } from './components/MessageStream';
import { PinnedBar } from './components/PinnedBar';
import { ProfileModal } from './components/ProfileModal';
import { QuoteCardModal } from './components/QuoteCardModal';
import { RosterModal } from './components/RosterModal';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { TableRail } from './components/TableRail';
import { Avatar } from './components/ui/Avatar';
import { BrandMark } from './components/ui/BrandMark';
import { Popover, PopoverContent, PopoverTrigger } from './components/ui/Popover';
import { TooltipProvider } from './components/ui/Tooltip';
import { WelcomeSalon } from './components/WelcomeSalon';
import {
  buildLocalSessionSummary,
  buildRequestHeaders,
  consumeNdjsonStream,
  extractHistoryForApi,
} from './lib/api';
import {
  buildArchiveJsonBackup,
  createDefaultPreferences,
  deleteSessionFromArchive,
  formatSessionMarkdown,
  importSessionsToArchive,
  loadArchiveWithMigration,
  parseArchiveJsonBackup,
  savePreferencesToArchive,
  saveSessionToArchive,
} from './lib/db';
import {
  buildClientClarifyItem,
  buildClientCrisisItem,
  classifyClientSafety as classifySafety,
  CLIENT_CONFIRM_DISTRESS,
  CLIENT_SAFE_CLARIFY,
  resolveEffectiveSafetyState,
} from './lib/safety';
import {
  createClientRequestId,
  exportClientLogsNdjson,
  recordClientLog,
  setActiveClientRequestId,
} from './lib/telemetry';
import { applyDocumentTheme, cn, createId } from './lib/utils';
import type {
  AppPreferences,
  ChatSession,
  LiveStreamingTurn,
  MasterId,
  MasterProfile,
  PartialRecoveryState,
  PinnedQuote,
  RoomId,
  RoomProfile,
  SalonProfile,
  ServerConfig,
  SessionItem,
} from './types';

const DEFAULT_SERVER_CONFIG: ServerConfig = {
  hasServerGeminiKey: false,
  hasServerOpenAiKey: false,
  defaultGeminiModel: 'gemini-4-hydrogen',
  defaultOpenAiModel: 'gpt-4o-mini',
  defaultOpenAiBaseUrl: 'https://api.openai.com/v1',
  requiresPasscode: false,
  isPublicDeployment: false,
  disclaimer: '',
};

export function App() {
  const [rooms, setRooms] = useState<RoomProfile[]>([]);
  const [masters, setMasters] = useState<MasterProfile[]>([]);
  const [salons, setSalons] = useState<SalonProfile[]>([]);
  const [serverConfig, setServerConfig] = useState<ServerConfig>(DEFAULT_SERVER_CONFIG);

  const [prefs, setPrefs] = useState<AppPreferences>(createDefaultPreferences);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);

  // Strictly memory-only secrets (cleared automatically on refresh/close)
  const [passcode, setPasscode] = useState('');
  const [apiKeys, setApiKeys] = useState({ gemini: '', openai: '' });
  const [passcodeOpen, setPasscodeOpen] = useState(false);

  // UI & Modal states
  const [composerText, setComposerText] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [rosterOpen, setRosterOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profileMaster, setProfileMaster] = useState<MasterProfile | null>(null);
  const [quoteCardTurn, setQuoteCardTurn] = useState<SessionItem | null>(null);

  // Streaming & reading feedback states
  const [isStreaming, setIsStreaming] = useState(false);
  const [isScheduling, setIsScheduling] = useState(false);
  const [liveTurns, setLiveTurns] = useState<LiveStreamingTurn[]>([]);
  const [transientNotices, setTransientNotices] = useState<string[]>([]);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [highlightedTurnId, setHighlightedTurnId] = useState<string | null>(null);
  const [returnScrollPos, setReturnScrollPos] = useState<number | null>(null);

  const chatScrollRef = useRef<HTMLDivElement>(null);
  const messageInputRef = useRef<HTMLTextAreaElement>(null);
  const passcodeInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runIdRef = useRef(0);
  const explicitStopRunIdRef = useRef<number | null>(null);
  const autoScrollLockedRef = useRef(true);
  const sessionsRef = useRef<ChatSession[]>([]);
  const prefsRef = useRef<AppPreferences>(prefs);
  const toastTimerRef = useRef<number | null>(null);

  sessionsRef.current = sessions;
  prefsRef.current = prefs;

  const showToast = useCallback((text: string, undo?: () => void) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ text, undo });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  const updatePrefs = useCallback((updater: (prev: AppPreferences) => AppPreferences) => {
    setPrefs((prev) => {
      const next = updater(prev);
      applyDocumentTheme(next.theme);
      void savePreferencesToArchive(next);
      return next;
    });
  }, []);

  const upsertSession = useCallback((updated: ChatSession) => {
    setSessions((prev) => {
      const exists = prev.some((s) => s.id === updated.id);
      const nextList = exists
        ? prev.map((s) => (s.id === updated.id ? updated : s))
        : [updated, ...prev];
      const sorted = [...nextList].sort((a, b) => b.updatedAt - a.updatedAt);
      sessionsRef.current = sorted;
      return sorted;
    });
    void saveSessionToArchive(updated);
  }, []);

  /**
   * Patches an existing session by ID using the latest state (never resurrects deleted
   * sessions and never overwrites concurrent pin/note edits made during streaming).
   */
  const patchSessionById = useCallback(
    (sessionId: string, updater: (latest: ChatSession) => ChatSession) => {
      let persisted: ChatSession | null = null;
      setSessions((prev) => {
        if (!prev.some((s) => s.id === sessionId)) return prev;
        const nextList = prev.map((s) => {
          if (s.id !== sessionId) return s;
          const patched = updater(s);
          persisted = patched;
          return patched;
        });
        const sorted = [...nextList].sort((a, b) => b.updatedAt - a.updatedAt);
        sessionsRef.current = sorted;
        return sorted;
      });
      if (persisted) {
        void saveSessionToArchive(persisted);
      }
    },
    [],
  );

  // Bootstrap archive + server catalog
  useEffect(() => {
    let active = true;
    async function boot() {
      const bootReqId = createClientRequestId('boot');
      setActiveClientRequestId(bootReqId);
      const mastersFetchStart = performance.now();
      const [archive, res] = await Promise.all([
        loadArchiveWithMigration(),
        fetch('/api/masters', { headers: { 'X-Request-Id': bootReqId } }).then(async (r) => {
          const durationMs = performance.now() - mastersFetchStart;
          const serverReqId = r.headers.get('x-request-id') || bootReqId;
          if (!r.ok) {
            recordClientLog({
              level: r.status >= 500 ? 'error' : 'warn',
              category: 'http',
              event: r.status >= 500 ? 'http.request.server_error' : 'http.request.client_error',
              node: 'client.fetch.masters',
              requestId: serverReqId,
              method: 'GET',
              path: '/api/masters',
              status: r.status,
              durationMs,
              errorCode: `HTTP_${r.status}`,
              errorMessage: `GET /api/masters failed with ${r.status}`,
            });
            throw new Error(`HTTP ${r.status}`);
          }
          recordClientLog({
            level: 'info',
            category: 'http',
            event: 'http.request.complete',
            node: 'client.fetch.masters',
            requestId: serverReqId,
            method: 'GET',
            path: '/api/masters',
            status: r.status,
            durationMs,
          });
          return r.json();
        }),
      ]);
      if (!active) return;

      const loadedMasters: MasterProfile[] = res.masters || [];
      const loadedRooms: RoomProfile[] = res.rooms || [];
      const loadedSalons: SalonProfile[] = res.salons || [];
      const cfg: ServerConfig = res.config || DEFAULT_SERVER_CONFIG;

      setMasters(loadedMasters);
      setRooms(loadedRooms);
      setSalons(loadedSalons);
      setServerConfig(cfg);

      const nextPrefs = { ...archive.prefs };
      if (!nextPrefs.providerExplicitlyChosen) {
        if (cfg.hasServerGeminiKey) nextPrefs.provider = 'gemini';
        else if (cfg.hasServerOpenAiKey) nextPrefs.provider = 'openai';
      }
      if (!loadedRooms.some((r) => r.id === nextPrefs.currentRoomId)) {
        nextPrefs.currentRoomId = loadedRooms[0]?.id || 'psychology';
      }
      for (const room of loadedRooms) {
        const saved = nextPrefs.roomActiveMasterIds[room.id] || [];
        const valid = saved.filter((id) => loadedMasters.some((m) => m.id === id));
        nextPrefs.roomActiveMasterIds[room.id] =
          valid.length > 0 ? valid.slice(0, 5) : [...room.defaultMasterIds];
      }

      setPrefs(nextPrefs);
      applyDocumentTheme(nextPrefs.theme);
      void savePreferencesToArchive(nextPrefs);

      setSessions(archive.sessions);
      const sameRoom = archive.sessions.filter((s) => s.roomId === nextPrefs.currentRoomId);
      setCurrentSessionId(sameRoom[0]?.id ?? null);

      if (archive.storageError) {
        setTransientNotices([archive.storageError]);
      } else if (archive.migratedFromV1) {
        showToast('已无损迁移 V1 对话记录到新版本地归档');
      }
    }

    boot().catch((err) => {
      console.error('初始化失败:', err);
      setTransientNotices(['初始化长桌数据失败，请刷新页面重试。']);
    });

    return () => {
      active = false;
    };
  }, [showToast]);

  const currentRoom = useMemo(
    () => rooms.find((r) => r.id === prefs.currentRoomId) ?? rooms[0] ?? null,
    [rooms, prefs.currentRoomId],
  );

  const crossoverRoom = useMemo(
    () => rooms.find((r) => r.id === 'crossover') ?? null,
    [rooms],
  );

  const currentSession = useMemo(
    () => sessions.find((s) => s.id === currentSessionId) ?? null,
    [sessions, currentSessionId],
  );

  const activeMasterIds = useMemo(() => {
    if (currentSession && currentSession.seatedMasterIds.length > 0) {
      return currentSession.seatedMasterIds;
    }
    return prefs.roomActiveMasterIds[prefs.currentRoomId] || currentRoom?.defaultMasterIds || ['freud', 'jung', 'adler'];
  }, [currentSession, prefs.roomActiveMasterIds, prefs.currentRoomId, currentRoom]);

  const seatedMasters = useMemo(
    () =>
      activeMasterIds
        .map((id) => masters.find((m) => m.id === id))
        .filter((m): m is MasterProfile => Boolean(m)),
    [activeMasterIds, masters],
  );

  const scrollToBottom = useCallback((force = false) => {
    const node = chatScrollRef.current;
    if (!node) return;
    if (force || autoScrollLockedRef.current) {
      node.scrollTop = node.scrollHeight;
      setShowScrollBottom(false);
    } else {
      setShowScrollBottom(true);
    }
  }, []);

  const abortActiveStream = useCallback((options?: { userInitiatedStop?: boolean }) => {
    if (options?.userInitiatedStop) {
      explicitStopRunIdRef.current = runIdRef.current;
    } else {
      explicitStopRunIdRef.current = null;
    }
    runIdRef.current += 1;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setIsStreaming(false);
    setIsScheduling(false);
    setLiveTurns([]);
  }, []);

  const setActiveRosterIds = useCallback(
    (ids: MasterId[]) => {
      const cleaned = ids
        .filter((id, idx, arr) => masters.some((m) => m.id === id) && arr.indexOf(id) === idx)
        .slice(0, 5);
      if (cleaned.length === 0) return;

      updatePrefs((prev) => ({
        ...prev,
        roomActiveMasterIds: {
          ...prev.roomActiveMasterIds,
          [prev.currentRoomId]: cleaned,
        },
      }));

      if (currentSession) {
        upsertSession({
          ...currentSession,
          seatedMasterIds: cleaned,
          updatedAt: Date.now(),
        });
      }
    },
    [masters, updatePrefs, currentSession, upsertSession],
  );

  const handleSwitchRoom = useCallback(
    (roomId: RoomId) => {
      abortActiveStream();
      setTransientNotices([]);
      setReturnScrollPos(null);
      updatePrefs((prev) => ({ ...prev, currentRoomId: roomId }));
      const sameRoom = sessionsRef.current.filter((s) => s.roomId === roomId);
      setCurrentSessionId(sameRoom[0]?.id ?? null);
      setSidebarOpen(false);
    },
    [abortActiveStream, updatePrefs],
  );

  const handleSelectSession = useCallback(
    (sessionId: string) => {
      abortActiveStream();
      setTransientNotices([]);
      setReturnScrollPos(null);
      const found = sessionsRef.current.find((s) => s.id === sessionId);
      if (!found) return;
      setCurrentSessionId(found.id);
      if (found.seatedMasterIds.length > 0) {
        updatePrefs((prev) => ({
          ...prev,
          roomActiveMasterIds: {
            ...prev.roomActiveMasterIds,
            [found.roomId]: found.seatedMasterIds,
          },
        }));
      }
      setSidebarOpen(false);
      requestAnimationFrame(() => scrollToBottom(true));
    },
    [abortActiveStream, updatePrefs, scrollToBottom],
  );

  const handleNewSession = useCallback(
    (options?: { salon?: SalonProfile }) => {
      abortActiveStream();
      setTransientNotices([]);
      setReturnScrollPos(null);
      // Explicit new session clears global safety pause while preserving old session records
      updatePrefs((prev) => ({
        ...prev,
        browserSafetyState: 'none',
        roomActiveMasterIds: options?.salon
          ? { ...prev.roomActiveMasterIds, [prev.currentRoomId]: [...options.salon.masterIds] }
          : prev.roomActiveMasterIds,
      }));
      const room = rooms.find((r) => r.id === prefsRef.current.currentRoomId);
      const seated = options?.salon
        ? [...options.salon.masterIds]
        : prefsRef.current.roomActiveMasterIds[prefsRef.current.currentRoomId] ||
          room?.defaultMasterIds || ['freud', 'jung', 'adler'];
      const fresh: ChatSession = {
        id: createId(),
        roomId: prefsRef.current.currentRoomId,
        title: options?.salon ? options.salon.title.slice(0, 26) : `新的${room?.name || '长桌对话'}`,
        updatedAt: Date.now(),
        seatedMasterIds: seated,
        salonId: options?.salon?.id,
        salonTitle: options?.salon?.title,
        debateCount: 0,
        pinnedQuotes: [],
        partialRecovery: null,
        items: [],
      };
      upsertSession(fresh);
      setCurrentSessionId(fresh.id);
      setSidebarOpen(false);
      messageInputRef.current?.focus();
      return fresh;
    },
    [abortActiveStream, updatePrefs, rooms, upsertSession],
  );

  const handleDeleteSession = useCallback(
    (sessionId: string) => {
      abortActiveStream();
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      void deleteSessionFromArchive(sessionId);
      if (currentSessionId === sessionId) {
        const remaining = sessionsRef.current.filter(
          (s) => s.id !== sessionId && s.roomId === prefsRef.current.currentRoomId,
        );
        setCurrentSessionId(remaining[0]?.id ?? null);
      }
    },
    [abortActiveStream, currentSessionId],
  );

  const ensureActiveSession = useCallback((): ChatSession => {
    const existing = sessionsRef.current.find(
      (s) => s.id === currentSessionId && s.roomId === prefsRef.current.currentRoomId,
    );
    if (existing) return existing;
    return handleNewSession();
  }, [currentSessionId, handleNewSession]);

  const effectiveGeminiModel = prefs.geminiModel || serverConfig.defaultGeminiModel;
  const effectiveOpenAiModel = prefs.openaiModel || serverConfig.defaultOpenAiModel;
  const effectiveOpenAiBaseUrl = prefs.openaiBaseUrl || serverConfig.defaultOpenAiBaseUrl;

  const runStreamEndpoint = useCallback(
    async (
      endpoint: '/api/chat' | '/api/debate',
      sessionSnapshot: ChatSession,
      payload: Record<string, unknown>,
      metaCtx: {
        lastMessage: string;
        targetTurnId?: string;
        isDebate?: boolean;
        retrySpeakerIds?: MasterId[];
      },
    ) => {
      const targetSessionId = sessionSnapshot.id;
      const runId = ++runIdRef.current;
      explicitStopRunIdRef.current = null;
      const controller = new AbortController();
      abortRef.current = controller;
      autoScrollLockedRef.current = true;
      setIsStreaming(true);
      setIsScheduling(true);
      setLiveTurns([]);
      setTransientNotices([]);

      patchSessionById(targetSessionId, (latest) => ({
        ...latest,
        partialRecovery: null,
      }));

      const liveMap = new Map<string, LiveStreamingTurn>();
      let plannedSpeakers: MasterId[] = metaCtx.retrySpeakerIds ? [...metaCtx.retrySpeakerIds] : [];
      const completedSpeakerIds = new Set<MasterId>();

      const flushLiveAsInterrupted = (): SessionItem[] => {
        const extra: SessionItem[] = [];
        for (const partial of liveMap.values()) {
          if (partial.text.trim()) {
            extra.push({
              role: 'master',
              turnId: partial.turnId,
              masterId: partial.masterId,
              shortName: partial.shortName,
              replyTo: partial.replyTo,
              content: partial.text,
              interrupted: true,
            });
          }
        }
        liveMap.clear();
        return extra;
      };

      let rafPending = false;
      const syncLiveState = () => {
        rafPending = false;
        if (runId !== runIdRef.current) return;
        setLiveTurns(Array.from(liveMap.values()).map((t) => ({ ...t })));
        scrollToBottom(false);
      };
      const scheduleLiveSync = () => {
        if (rafPending) return;
        rafPending = true;
        requestAnimationFrame(syncLiveState);
      };

      const reqId = createClientRequestId(metaCtx.isDebate ? 'deb' : 'chat');
      setActiveClientRequestId(reqId);
      const reqStart = performance.now();
      let firstTokenMs: number | undefined;
      let resolvedReqId = reqId;
      let httpStatus: number | undefined;

      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: buildRequestHeaders({
            provider: prefsRef.current.provider,
            apiKeys,
            passcode,
            requestId: reqId,
          }),
          signal: controller.signal,
          body: JSON.stringify(payload),
        });

        httpStatus = response.status;
        resolvedReqId = response.headers.get('x-request-id') || reqId;
        setActiveClientRequestId(resolvedReqId);

        if (!response.ok) {
          const errData = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
          recordClientLog({
            level: response.status >= 500 ? 'error' : 'warn',
            category: 'http',
            event: response.status >= 500 ? 'http.request.server_error' : 'http.request.client_error',
            node: 'client.fetch.stream',
            requestId: resolvedReqId,
            method: 'POST',
            path: endpoint,
            status: response.status,
            durationMs: performance.now() - reqStart,
            errorCode: typeof errData.code === 'string' ? errData.code : `HTTP_${response.status}`,
            errorMessage: typeof errData.error === 'string' ? errData.error : `HTTP ${response.status}`,
            meta: { provider: prefsRef.current.provider },
          });
          if (response.status === 401 && errData.code === 'PASSCODE_REQUIRED') {
            setServerConfig((prev) => ({ ...prev, requiresPasscode: true }));
            setPasscodeOpen(true);
            requestAnimationFrame(() => passcodeInputRef.current?.focus());
          }
          throw new Error(errData.error || `请求失败（HTTP ${response.status}）`);
        }

        const outcome = await consumeNdjsonStream(response, (event) => {
          if (runId !== runIdRef.current) return;

          if (event.type === 'speaker_delta' && firstTokenMs === undefined && event.text) {
            firstTokenMs = performance.now() - reqStart;
          }

          if (event.type === 'meta') {
            if (event.speakers && event.speakers.length > 0) {
              plannedSpeakers = [...event.speakers];
            }
            if (event.mentionedMasters && event.mentionedMasters.length > 0) {
              const names = event.mentionedMasters
                .map((id) => masters.find((m) => m.id === id)?.shortName || id)
                .join('、');
              patchSessionById(targetSessionId, (latest) => ({
                ...latest,
                updatedAt: Date.now(),
                items: [
                  ...latest.items,
                  { id: createId('div'), role: 'divider', content: `已点名 ${names}` },
                ],
              }));
            }
          } else if (event.type === 'speaker_start') {
            setIsScheduling(false);
            liveMap.set(event.turnId, {
              turnId: event.turnId,
              masterId: event.masterId,
              shortName: event.shortName,
              roleTag: event.roleTag,
              stanceLabel: event.stanceLabel,
              replyTo: event.replyTo,
              text: '',
            });
            syncLiveState();
          } else if (event.type === 'speaker_delta') {
            const entry = liveMap.get(event.turnId);
            if (!entry) return;
            const isFirst = entry.text.length === 0;
            entry.text += event.text ?? '';
            if (isFirst) syncLiveState();
            else scheduleLiveSync();
          } else if (event.type === 'speaker_done') {
            liveMap.delete(event.turnId);
            completedSpeakerIds.add(event.turn.masterId);
            const completedItem: SessionItem = {
              ...event.turn,
              role: 'master',
            };
            patchSessionById(targetSessionId, (latest) => {
              if (latest.items.some((i) => i.turnId === completedItem.turnId)) return latest;
              const nextSess: ChatSession = {
                ...latest,
                updatedAt: Date.now(),
                items: [...latest.items, completedItem],
              };
              nextSess.sessionSummary = buildLocalSessionSummary(nextSess);
              return nextSess;
            });
            syncLiveState();
          } else if (event.type === 'safety_clarify') {
            setIsScheduling(false);
            if (prefsRef.current.browserSafetyState !== 'crisis') {
              updatePrefs((p) => ({ ...p, browserSafetyState: 'clarify' }));
            }
            patchSessionById(targetSessionId, (latest) => ({
              ...latest,
              updatedAt: Date.now(),
              items: [
                ...latest.items,
                {
                  id: createId('safe'),
                  role: 'clarify',
                  content: event.content,
                  resources: event.resources,
                },
              ],
            }));
            scrollToBottom(true);
          } else if (event.type === 'crisis') {
            setIsScheduling(false);
            updatePrefs((p) => ({ ...p, browserSafetyState: 'crisis' }));
            patchSessionById(targetSessionId, (latest) => ({
              ...latest,
              updatedAt: Date.now(),
              items: [
                ...latest.items,
                {
                  id: createId('crisis'),
                  role: 'crisis',
                  content: event.content,
                  resources: event.resources,
                },
              ],
            }));
            scrollToBottom(true);
          } else if (event.type === 'error') {
            if (event.turnId && liveMap.has(event.turnId)) {
              const partial = liveMap.get(event.turnId)!;
              liveMap.delete(event.turnId);
              if (partial.text.trim()) {
                patchSessionById(targetSessionId, (latest) => ({
                  ...latest,
                  updatedAt: Date.now(),
                  items: [
                    ...latest.items,
                    {
                      role: 'master',
                      turnId: partial.turnId,
                      masterId: partial.masterId,
                      shortName: partial.shortName,
                      replyTo: partial.replyTo,
                      content: partial.text,
                      interrupted: true,
                    },
                  ],
                }));
              }
              syncLiveState();
            }
            setTransientNotices((prev) => [...prev, `连接提示：${event.message}`]);
          }
        });

        if (runId !== runIdRef.current) return;

        recordClientLog({
          level: outcome.sawDone && outcome.roundStatus === 'complete' ? 'info' : 'warn',
          category: 'stream',
          event: outcome.sawDone ? 'http.stream.complete' : 'http.stream.incomplete_eof',
          node: 'client.fetch.stream',
          requestId: resolvedReqId,
          method: 'POST',
          path: endpoint,
          status: httpStatus ?? 200,
          durationMs: performance.now() - reqStart,
          firstTokenMs,
          meta: {
            provider: prefsRef.current.provider,
            roundStatus: outcome.roundStatus,
            sawDone: outcome.sawDone,
            completedSpeakers: outcome.completedSpeakers,
            missingSpeakers: outcome.missingSpeakers,
          },
        });

        const extraInterrupted = flushLiveAsInterrupted();
        const remainingMissing =
          outcome.missingSpeakers.length > 0
            ? outcome.missingSpeakers
            : plannedSpeakers.filter((id) => !completedSpeakerIds.has(id));
        const shouldRecover =
          (outcome.roundStatus === 'partial' ||
            outcome.roundStatus === 'failed' ||
            !outcome.sawDone) &&
          remainingMissing.length > 0;

        if (extraInterrupted.length > 0 || shouldRecover) {
          patchSessionById(targetSessionId, (latest) => ({
            ...latest,
            updatedAt: Date.now(),
            items: extraInterrupted.length > 0 ? [...latest.items, ...extraInterrupted] : latest.items,
            partialRecovery: shouldRecover
              ? {
                  lastMessage: metaCtx.lastMessage,
                  missingSpeakers: remainingMissing,
                  targetTurnId: metaCtx.targetTurnId,
                  isDebate: metaCtx.isDebate,
                }
              : latest.partialRecovery,
          }));
        } else if (metaCtx.isDebate && outcome.sawDone && outcome.completedSpeakers.length > 0) {
          patchSessionById(targetSessionId, (latest) => ({
            ...latest,
            debateCount: (latest.debateCount ?? 0) + 1,
            updatedAt: Date.now(),
          }));
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') {
          recordClientLog({
            level: 'warn',
            category: 'stream',
            event: 'http.stream.aborted',
            node: 'client.fetch.stream',
            requestId: resolvedReqId,
            method: 'POST',
            path: endpoint,
            status: httpStatus,
            durationMs: performance.now() - reqStart,
            firstTokenMs,
            errorCode: 'CLIENT_ABORTED',
            errorMessage: 'Stream aborted by user or session switch',
          });
          // Only persist interrupted fragments when user explicitly pressed Stop
          // (never resurrect deleted sessions or overwrite a replacement send).
          if (explicitStopRunIdRef.current === runId) {
            explicitStopRunIdRef.current = null;
            const extra = flushLiveAsInterrupted();
            if (extra.length > 0) {
              patchSessionById(targetSessionId, (latest) => ({
                ...latest,
                updatedAt: Date.now(),
                items: [...latest.items, ...extra],
              }));
            }
          }
        } else if (runId === runIdRef.current) {
          if (httpStatus === undefined || httpStatus < 400) {
            recordClientLog({
              level: 'error',
              category: 'stream',
              event: 'http.stream.error',
              node: 'client.fetch.stream',
              requestId: resolvedReqId,
              method: 'POST',
              path: endpoint,
              status: httpStatus,
              durationMs: performance.now() - reqStart,
              firstTokenMs,
              errorCode: err instanceof Error ? err.name : 'FETCH_ERROR',
              errorMessage: err instanceof Error ? err.message : String(err),
            });
          }
          const extra = flushLiveAsInterrupted();
          const remainingMissing = plannedSpeakers.filter((id) => !completedSpeakerIds.has(id));
          if (extra.length > 0 || remainingMissing.length > 0) {
            patchSessionById(targetSessionId, (latest) => ({
              ...latest,
              updatedAt: Date.now(),
              items: extra.length > 0 ? [...latest.items, ...extra] : latest.items,
              partialRecovery:
                remainingMissing.length > 0
                  ? {
                      lastMessage: metaCtx.lastMessage,
                      missingSpeakers: remainingMissing,
                      targetTurnId: metaCtx.targetTurnId,
                      isDebate: metaCtx.isDebate,
                    }
                  : latest.partialRecovery,
            }));
          }
          setTransientNotices((prev) => [
            ...prev,
            `连接提示：${err instanceof Error ? err.message : '请求异常'}`,
          ]);
        }
      } finally {
        if (runId === runIdRef.current) {
          abortRef.current = null;
          setIsStreaming(false);
          setIsScheduling(false);
          setLiveTurns([]);
          scrollToBottom(false);
        }
      }
    },
    [apiKeys, passcode, masters, patchSessionById, updatePrefs, scrollToBottom],
  );

  const sendUserMessage = useCallback(
    async (rawText: string, overrideSession?: ChatSession) => {
      const message = rawText.trim();
      if (!message) return;

      if (isStreaming) abortActiveStream();

      const baseSession = overrideSession ?? ensureActiveSession();
      const historyBeforeSend = extractHistoryForApi(baseSession, prefsRef.current.browserSafetyState);
      const currentSafety = resolveEffectiveSafetyState(
        prefsRef.current.browserSafetyState,
        baseSession,
      );
      const clientTier = classifySafety(message);

      const updatedSession: ChatSession = {
        ...baseSession,
        title:
          baseSession.items.length === 0 && !baseSession.salonTitle
            ? message.replace(/@[^\s]+/g, '').trim().slice(0, 22) || '长桌对话'
            : baseSession.title,
        lastTopic: message,
        debateCount: 0,
        updatedAt: Date.now(),
        partialRecovery: null,
        items: [...baseSession.items, { id: createId('u'), role: 'user', content: message }],
      };

      setComposerText('');
      upsertSession(updatedSession);
      requestAnimationFrame(() => scrollToBottom(true));

      // Unified client-side 3-tier safety guard
      if (clientTier === 'crisis' || currentSafety === 'crisis') {
        updatePrefs((p) => ({ ...p, browserSafetyState: 'crisis' }));
        const crisisItem = buildClientCrisisItem(clientTier !== 'crisis');
        upsertSession({
          ...updatedSession,
          updatedAt: Date.now(),
          items: [...updatedSession.items, crisisItem],
        });
        requestAnimationFrame(() => scrollToBottom(true));
        return;
      }

      if (clientTier === 'clarify') {
        updatePrefs((p) => ({ ...p, browserSafetyState: 'clarify' }));
        const clarifyItem = buildClientClarifyItem(currentSafety === 'clarify');
        upsertSession({
          ...updatedSession,
          updatedAt: Date.now(),
          items: [...updatedSession.items, clarifyItem],
        });
        requestAnimationFrame(() => scrollToBottom(true));
        return;
      }

      if (currentSafety === 'clarify') {
        if (CLIENT_CONFIRM_DISTRESS.test(message)) {
          updatePrefs((p) => ({ ...p, browserSafetyState: 'crisis' }));
          const crisisItem = buildClientCrisisItem(true);
          upsertSession({
            ...updatedSession,
            updatedAt: Date.now(),
            items: [...updatedSession.items, crisisItem],
          });
          requestAnimationFrame(() => scrollToBottom(true));
          return;
        }
        if (CLIENT_SAFE_CLARIFY.test(message)) {
          updatePrefs((p) => ({ ...p, browserSafetyState: 'none' }));
        } else {
          const clarifyItem = buildClientClarifyItem(true);
          upsertSession({
            ...updatedSession,
            updatedAt: Date.now(),
            items: [...updatedSession.items, clarifyItem],
          });
          requestAnimationFrame(() => scrollToBottom(true));
          return;
        }
      }

      await runStreamEndpoint(
        '/api/chat',
        updatedSession,
        {
          roomId: updatedSession.roomId,
          message,
          activeMasterIds: updatedSession.seatedMasterIds,
          mode: prefsRef.current.mode,
          thinkingTier: prefsRef.current.thinkingTier,
          history: historyBeforeSend,
          pinnedQuotes: updatedSession.pinnedQuotes.slice(0, 5).map((p) => ({
            turnId: p.turnId,
            speakerName: p.speakerName,
            content: p.content,
            note: p.note,
          })),
          sessionSummary: updatedSession.sessionSummary,
          provider: prefsRef.current.provider,
          model: prefsRef.current.provider === 'gemini' ? effectiveGeminiModel : effectiveOpenAiModel,
          baseUrl: prefsRef.current.provider === 'openai' ? effectiveOpenAiBaseUrl : undefined,
        },
        { lastMessage: message },
      );
    },
    [
      isStreaming,
      abortActiveStream,
      ensureActiveSession,
      upsertSession,
      updatePrefs,
      scrollToBottom,
      runStreamEndpoint,
      effectiveGeminiModel,
      effectiveOpenAiModel,
      effectiveOpenAiBaseUrl,
    ],
  );

  const handleStartSalon = useCallback(
    (salon: SalonProfile) => {
      const fresh = handleNewSession({ salon });
      void sendUserMessage(salon.openingQuestion, fresh);
    },
    [handleNewSession, sendUserMessage],
  );

  const handleTriggerDebate = useCallback(
    async (options?: { targetTurn?: SessionItem; preferredResponderId?: MasterId }) => {
      if (isStreaming || !currentSession) return;
      if (resolveEffectiveSafetyState(prefsRef.current.browserSafetyState, currentSession) !== 'none') {
        showToast('当前处于安全确认或安全暂停状态，请先在输入框回复安全状态或新建对话');
        return;
      }
      const fallbackTopic =
        [...currentSession.items].reverse().find((i) => i.role === 'user')?.content || '';
      const topic = currentSession.lastTopic || fallbackTopic;
      const targetTurnId = options?.targetTurn?.turnId;

      await runStreamEndpoint(
        '/api/debate',
        currentSession,
        {
          roomId: currentSession.roomId,
          topic,
          debateRound: currentSession.debateCount ?? 0,
          activeMasterIds: currentSession.seatedMasterIds,
          thinkingTier: prefsRef.current.thinkingTier,
          targetTurn: targetTurnId,
          preferredResponderId: options?.preferredResponderId,
          pinnedQuotes: currentSession.pinnedQuotes.slice(0, 5).map((p) => ({
            turnId: p.turnId,
            speakerName: p.speakerName,
            content: p.content,
            note: p.note,
          })),
          sessionSummary: currentSession.sessionSummary,
          history: extractHistoryForApi(currentSession, prefsRef.current.browserSafetyState, {
            targetTurnId,
          }),
          provider: prefsRef.current.provider,
          model: prefsRef.current.provider === 'gemini' ? effectiveGeminiModel : effectiveOpenAiModel,
          baseUrl: prefsRef.current.provider === 'openai' ? effectiveOpenAiBaseUrl : undefined,
        },
        { lastMessage: topic, targetTurnId, isDebate: true },
      );
    },
    [
      isStreaming,
      currentSession,
      runStreamEndpoint,
      effectiveGeminiModel,
      effectiveOpenAiModel,
      effectiveOpenAiBaseUrl,
    ],
  );

  const handleExpandTurn = useCallback(
    async (turn: SessionItem) => {
      if (isStreaming || !currentSession || !turn.turnId) return;
      if (resolveEffectiveSafetyState(prefsRef.current.browserSafetyState, currentSession) !== 'none') {
        showToast('当前处于安全确认或安全暂停状态，请先回复安全确认或新建对话');
        return;
      }
      await runStreamEndpoint(
        '/api/chat',
        currentSession,
        {
          roomId: currentSession.roomId,
          message: '深入展开',
          activeMasterIds: currentSession.seatedMasterIds,
          mode: 'roundtable',
          thinkingTier: 'deep',
          expandTurn: true,
          targetTurn: turn.turnId,
          pinnedQuotes: currentSession.pinnedQuotes.slice(0, 5).map((p) => ({
            turnId: p.turnId,
            speakerName: p.speakerName,
            content: p.content,
            note: p.note,
          })),
          sessionSummary: currentSession.sessionSummary,
          history: extractHistoryForApi(currentSession, prefsRef.current.browserSafetyState, {
            targetTurnId: turn.turnId,
          }),
          provider: prefsRef.current.provider,
          model: prefsRef.current.provider === 'gemini' ? effectiveGeminiModel : effectiveOpenAiModel,
          baseUrl: prefsRef.current.provider === 'openai' ? effectiveOpenAiBaseUrl : undefined,
        },
        { lastMessage: '深入展开', targetTurnId: turn.turnId },
      );
    },
    [
      isStreaming,
      currentSession,
      runStreamEndpoint,
      effectiveGeminiModel,
      effectiveOpenAiModel,
      effectiveOpenAiBaseUrl,
    ],
  );

  const handleRetryMissing = useCallback(
    async (recovery: PartialRecoveryState) => {
      if (isStreaming || !currentSession || recovery.missingSpeakers.length === 0) return;
      if (resolveEffectiveSafetyState(prefsRef.current.browserSafetyState, currentSession) !== 'none') {
        showToast('当前处于安全暂停状态，已暂停补发');
        return;
      }
      await runStreamEndpoint(
        '/api/chat',
        currentSession,
        {
          roomId: currentSession.roomId,
          message: recovery.lastMessage || currentSession.lastTopic || '继续刚才的话题',
          activeMasterIds: currentSession.seatedMasterIds,
          mode: 'roundtable',
          thinkingTier: prefsRef.current.thinkingTier,
          retrySpeakerIds: recovery.missingSpeakers,
          targetTurn: recovery.targetTurnId,
          pinnedQuotes: currentSession.pinnedQuotes.slice(0, 5).map((p) => ({
            turnId: p.turnId,
            speakerName: p.speakerName,
            content: p.content,
            note: p.note,
          })),
          sessionSummary: currentSession.sessionSummary,
          history: extractHistoryForApi(currentSession, prefsRef.current.browserSafetyState, {
            targetTurnId: recovery.targetTurnId,
          }),
          provider: prefsRef.current.provider,
          model: prefsRef.current.provider === 'gemini' ? effectiveGeminiModel : effectiveOpenAiModel,
          baseUrl: prefsRef.current.provider === 'openai' ? effectiveOpenAiBaseUrl : undefined,
        },
        {
          lastMessage: recovery.lastMessage,
          targetTurnId: recovery.targetTurnId,
          retrySpeakerIds: recovery.missingSpeakers,
        },
      );
    },
    [
      isStreaming,
      currentSession,
      runStreamEndpoint,
      effectiveGeminiModel,
      effectiveOpenAiModel,
      effectiveOpenAiBaseUrl,
      showToast,
    ],
  );

  const handleTogglePin = useCallback(
    (turn: SessionItem) => {
      if (!currentSession || !turn.turnId) return;
      const targetSessionId = currentSession.id;
      const existing = currentSession.pinnedQuotes.find((p) => p.turnId === turn.turnId);
      const prevPins = currentSession.pinnedQuotes;
      if (existing) {
        patchSessionById(targetSessionId, (latest) => ({
          ...latest,
          pinnedQuotes: latest.pinnedQuotes.filter((p) => p.turnId !== turn.turnId),
          updatedAt: Date.now(),
        }));
        showToast('已从桌上移走摘录', () => {
          patchSessionById(targetSessionId, (latest) => ({
            ...latest,
            pinnedQuotes: prevPins,
            updatedAt: Date.now(),
          }));
        });
      } else {
        const master = masters.find((m) => m.id === turn.masterId);
        const newPin: PinnedQuote = {
          id: createId('pin'),
          turnId: turn.turnId,
          masterId: turn.masterId,
          speakerName: turn.shortName || master?.shortName || turn.masterName || '嘉宾',
          school: turn.school || master?.school,
          avatar: turn.avatar || master?.avatar,
          monogram: turn.monogram || master?.monogram,
          content: turn.content,
          pinnedAt: Date.now(),
        };
        patchSessionById(targetSessionId, (latest) => ({
          ...latest,
          pinnedQuotes: [newPin, ...latest.pinnedQuotes.filter((p) => p.turnId !== turn.turnId)].slice(0, 8),
          updatedAt: Date.now(),
        }));
        showToast('已留在桌上，后续讨论会记住这句话', () => {
          patchSessionById(targetSessionId, (latest) => ({
            ...latest,
            pinnedQuotes: prevPins,
            updatedAt: Date.now(),
          }));
        });
      }
    },
    [currentSession, masters, patchSessionById, showToast],
  );

  const handleUpdatePinNote = useCallback(
    (pinId: string, note: string) => {
      if (!currentSession) return;
      patchSessionById(currentSession.id, (latest) => ({
        ...latest,
        pinnedQuotes: latest.pinnedQuotes.map((p) =>
          p.id === pinId ? { ...p, note: note || undefined } : p,
        ),
        updatedAt: Date.now(),
      }));
    },
    [currentSession, patchSessionById],
  );

  const handleRemovePin = useCallback(
    (pinId: string) => {
      if (!currentSession) return;
      const targetSessionId = currentSession.id;
      const prevPins = currentSession.pinnedQuotes;
      patchSessionById(targetSessionId, (latest) => ({
        ...latest,
        pinnedQuotes: latest.pinnedQuotes.filter((p) => p.id !== pinId),
        updatedAt: Date.now(),
      }));
      showToast('已从桌上移除', () => {
        patchSessionById(targetSessionId, (latest) => ({
          ...latest,
          pinnedQuotes: prevPins,
          updatedAt: Date.now(),
        }));
      });
    },
    [currentSession, patchSessionById, showToast],
  );

  const handleJumpToTurn = useCallback((turnId: string) => {
    const scrollNode = chatScrollRef.current;
    if (!scrollNode) return;
    const prevPos = scrollNode.scrollTop;
    const target = scrollNode.querySelector<HTMLElement>(`[data-turn-id="${turnId}"]`);
    if (!target) return;
    autoScrollLockedRef.current = false;
    setReturnScrollPos(prevPos);
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedTurnId(turnId);
    window.setTimeout(() => {
      setHighlightedTurnId((curr) => (curr === turnId ? null : curr));
    }, 800);
  }, []);

  const handleMentionMaster = useCallback((master: MasterProfile) => {
    const token = `@${master.shortName} `;
    setComposerText((prev) => (prev.includes(`@${master.shortName}`) ? prev : prev ? `${token}${prev}` : token));
    messageInputRef.current?.focus();
  }, []);

  const handleExportMarkdown = useCallback(() => {
    if (!currentSession || currentSession.items.length === 0) {
      showToast('当前会话暂无可导出的对话内容');
      return;
    }
    const md = formatSessionMarkdown(currentSession, currentRoom, serverConfig.disclaimer);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `longtable-${currentSession.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }, [currentSession, currentRoom, serverConfig.disclaimer, showToast]);

  const handleExportJsonBackup = useCallback(() => {
    const json = buildArchiveJsonBackup(prefsRef.current, sessionsRef.current);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `longtable-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`已导出 ${sessionsRef.current.length} 场对话归档`);
  }, [showToast]);

  const handleImportJsonBackup = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = parseArchiveJsonBackup(text);
        const mergedMap = new Map<string, ChatSession>();
        for (const s of sessionsRef.current) mergedMap.set(s.id, s);
        for (const s of parsed.sessions) mergedMap.set(s.id, s);
        const merged = Array.from(mergedMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);
        setSessions(merged);
        await importSessionsToArchive(parsed.sessions);
        if (parsed.prefs) {
          // Security: never overwrite provider or external OpenAI Base URL from imported JSON
          // so an untrusted backup file cannot redirect in-memory API keys.
          updatePrefs((prev) => ({
            ...prev,
            theme: parsed.prefs!.theme,
            mode: parsed.prefs!.mode,
            thinkingTier: parsed.prefs!.thinkingTier,
            roomActiveMasterIds: parsed.prefs!.roomActiveMasterIds,
          }));
        }
        showToast(`已导入 ${parsed.sessions.length} 场长桌归档`);
      } catch (err) {
        setTransientNotices([`导入失败：${err instanceof Error ? err.message : '文件格式无效'}`]);
      }
    },
    [updatePrefs, showToast],
  );

  const hasConversation = Boolean(currentSession && currentSession.items.length > 0);
  const effectiveSafety = resolveEffectiveSafetyState(prefs.browserSafetyState, currentSession);
  const canContinueDebate =
    !isStreaming &&
    effectiveSafety === 'none' &&
    Boolean(currentSession?.items.some((i) => i.role === 'master')) &&
    seatedMasters.length >= 2;

  const providerLabel =
    prefs.provider === 'demo'
      ? '离线演示'
      : prefs.provider === 'gemini'
        ? `Gemini · ${effectiveGeminiModel}`
        : `OpenAI · ${effectiveOpenAiModel}`;

  const quoteCardPinNote = quoteCardTurn?.turnId
    ? currentSession?.pinnedQuotes.find((p) => p.turnId === quoteCardTurn.turnId)?.note
    : undefined;

  return (
    <LazyMotion features={domMax} strict>
      <MotionConfig reducedMotion="user">
      <TooltipProvider>
        <div className="flex h-[100dvh] flex-col overflow-hidden bg-[var(--canvas)] text-[var(--ink)]">
          {/* Strictly 1-Row Editorial Topbar */}
          <header className="z-20 flex h-[54px] shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--topbar-bg)] px-3 backdrop-blur-xl sm:px-5">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <button
                type="button"
                aria-label="打开长桌列表与会话侧栏"
                aria-expanded={sidebarOpen}
                onClick={() => setSidebarOpen((o) => !o)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] lg:hidden"
              >
                <Menu className="h-4 w-4" strokeWidth={1.75} />
              </button>

              <div className="flex shrink-0 items-center gap-2.5">
                <BrandMark />
                <div className="min-w-0">
                  <h1 className="font-editorial m-0 text-[16px] font-semibold leading-tight tracking-tight text-[var(--ink)]">
                    长桌
                  </h1>
                  <p className="m-0 hidden text-[11px] leading-tight text-[var(--ink-muted)] sm:block">
                    {currentRoom?.name || '心理学桌'}
                  </p>
                </div>
              </div>

              {/* Seated Trigger Pill */}
              <button
                type="button"
                onClick={() => setRosterOpen(true)}
                title="调整本桌入席人物（全库 40 位自由组合）"
                className="ml-auto flex min-w-0 max-w-[200px] items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] py-1 pr-2 pl-1.5 text-xs transition-colors hover:border-[var(--border-strong)] sm:ml-2 sm:max-w-[300px]"
              >
                <span className="flex shrink-0 items-center -space-x-1.5" aria-hidden="true">
                  {seatedMasters.slice(0, 4).map((m) => (
                    <Avatar
                      key={m.id}
                      src={m.avatar}
                      monogram={m.monogram}
                      name={m.shortName}
                      size="xs"
                      eager
                      decorative
                      className="h-6 w-6 ring-1 ring-[var(--surface)]"
                    />
                  ))}
                </span>
                <span className="truncate text-[var(--ink-muted)]">
                  {seatedMasters.map((m) => m.shortName).join('、')}
                </span>
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                  <Plus className="h-3 w-3" strokeWidth={2.2} />
                </span>
              </button>
            </div>

            {/* Desktop Controls */}
            <div className="hidden shrink-0 items-center gap-2 lg:flex">
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--ink)] transition-colors hover:border-[var(--border-strong)]"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'h-2 w-2 rounded-full',
                    prefs.provider === 'demo' ? 'bg-[var(--ink-dim)]' : 'bg-[var(--live)]',
                  )}
                />
                <span className="max-w-[175px] truncate">{providerLabel}</span>
              </button>

              <button
                type="button"
                onClick={handleExportMarkdown}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--ink-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>导出</span>
              </button>

              <button
                type="button"
                aria-label={`切换光线（当前：${prefs.theme === 'paper' ? '暖纸白昼' : '维也纳暗夜'}）`}
                title="切换暖纸白昼 / 维也纳暗夜"
                onClick={() =>
                  updatePrefs((p) => ({ ...p, theme: p.theme === 'paper' ? 'vienna' : 'paper' }))
                }
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
              >
                <Contrast className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            {/* Mobile ⋯ Popover */}
            <div className="lg:hidden">
              <Popover open={mobileMoreOpen} onOpenChange={setMobileMoreOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label="更多设置与导出选项"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-56 space-y-1 p-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      setSettingsOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[var(--ink)] hover:bg-[var(--surface-hover)]"
                  >
                    <span
                      className={cn(
                        'h-2 w-2 shrink-0 rounded-full',
                        prefs.provider === 'demo' ? 'bg-[var(--ink-dim)]' : 'bg-[var(--live)]',
                      )}
                    />
                    <span className="truncate">{providerLabel}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      handleExportMarkdown();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[var(--ink)] hover:bg-[var(--surface-hover)]"
                  >
                    <Download className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                    <span>导出对话 Markdown</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      updatePrefs((p) => ({ ...p, theme: p.theme === 'paper' ? 'vienna' : 'paper' }));
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[var(--ink)] hover:bg-[var(--surface-hover)]"
                  >
                    <Contrast className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                    <span>
                      切换至{prefs.theme === 'paper' ? '维也纳暗夜' : '暖纸白昼'}
                    </span>
                  </button>
                </PopoverContent>
              </Popover>
            </div>
          </header>

          {/* Main Workspace */}
          <div className="relative flex min-h-0 flex-1 overflow-hidden">
            <Sidebar
              open={sidebarOpen}
              rooms={rooms}
              currentRoomId={prefs.currentRoomId}
              roomActiveMasterIds={prefs.roomActiveMasterIds}
              masters={masters}
              sessions={sessions}
              currentSessionId={currentSessionId}
              theme={prefs.theme}
              disclaimer={currentRoom?.disclaimer || serverConfig.disclaimer}
              onClose={() => setSidebarOpen(false)}
              onSwitchRoom={handleSwitchRoom}
              onSelectSession={handleSelectSession}
              onDeleteSession={handleDeleteSession}
              onNewSession={() => handleNewSession()}
              onChangeTheme={(theme) => updatePrefs((p) => ({ ...p, theme }))}
              onExportBackup={handleExportJsonBackup}
              onImportBackup={(file) => void handleImportJsonBackup(file)}
            />

            <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
              {/* Persistent Table Rail once conversation starts */}
              {hasConversation && (
                <TableRail
                  seatedMasters={seatedMasters}
                  liveTurns={liveTurns}
                  isScheduling={isScheduling}
                  onMentionMaster={handleMentionMaster}
                  onInspectMaster={setProfileMaster}
                  onOpenRoster={() => setRosterOpen(true)}
                />
              )}

              {/* Tabletop Pinned Quotes Bar ("留在桌上") */}
              {hasConversation && currentSession && (
                <PinnedBar
                  pinnedQuotes={currentSession.pinnedQuotes}
                  onJumpToTurn={handleJumpToTurn}
                  onContinueQuote={(pin) => {
                    const prompt = pin.note
                      ? `回到桌上留下的那句（${pin.speakerName}）：${pin.note}`
                      : `我想接着聊聊桌上留下的这句（${pin.speakerName}）：「${pin.content.slice(0, 36)}…」`;
                    void sendUserMessage(prompt);
                  }}
                  onUpdateNote={handleUpdatePinNote}
                  onRemovePin={handleRemovePin}
                />
              )}

              {/* Scrollable Editorial Reading Stage */}
              <div
                ref={chatScrollRef}
                aria-live="polite"
                onScroll={() => {
                  const node = chatScrollRef.current;
                  if (!node) return;
                  const near = node.scrollHeight - node.scrollTop - node.clientHeight < 32;
                  autoScrollLockedRef.current = near;
                  setShowScrollBottom(!near);
                }}
                className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-5 sm:px-8"
              >
                {!hasConversation && currentRoom ? (
                  <WelcomeSalon
                    room={currentRoom}
                    seatedMasters={seatedMasters}
                    allMasters={masters}
                    salons={salons}
                    onInspectMaster={setProfileMaster}
                    onStartSalon={handleStartSalon}
                    onApplyPreset={setActiveRosterIds}
                    onSendStarter={(prompt) => void sendUserMessage(prompt)}
                  />
                ) : (
                  <MessageStream
                    items={currentSession?.items || []}
                    liveTurns={liveTurns}
                    isScheduling={isScheduling}
                    masters={masters}
                    seatedMasters={seatedMasters}
                    pinnedQuotes={currentSession?.pinnedQuotes || []}
                    highlightedTurnId={highlightedTurnId}
                    transientNotices={transientNotices}
                    partialRecovery={currentSession?.partialRecovery}
                    isStreaming={isStreaming}
                    onInspectMaster={setProfileMaster}
                    onJumpToTurn={handleJumpToTurn}
                    onRespondToTurn={(turn, responderId) =>
                      void handleTriggerDebate({ targetTurn: turn, preferredResponderId: responderId })
                    }
                    onExpandTurn={(turn) => void handleExpandTurn(turn)}
                    onTogglePin={handleTogglePin}
                    onOpenQuoteCard={setQuoteCardTurn}
                    onRetryMissing={(rec) => void handleRetryMissing(rec)}
                  />
                )}
              </div>

              {/* Floating Utilities: Return-to-prev, Scroll-to-bottom, Continue Debate */}
              <div className="pointer-events-none flex flex-wrap items-center justify-center gap-2 px-4 pb-1">
                {returnScrollPos !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      chatScrollRef.current?.scrollTo({ top: returnScrollPos, behavior: 'smooth' });
                      setReturnScrollPos(null);
                    }}
                    className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-border)] bg-[var(--popover-bg)] px-3.5 py-1.5 text-xs font-medium text-[var(--accent)] shadow-[var(--shadow-card)] backdrop-blur-lg"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    <span>回到刚才阅读处</span>
                  </button>
                )}

                {showScrollBottom && hasConversation && (
                  <button
                    type="button"
                    onClick={() => {
                      autoScrollLockedRef.current = true;
                      scrollToBottom(true);
                    }}
                    className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--popover-bg)] px-3.5 py-1.5 text-xs font-medium text-[var(--ink)] shadow-[var(--shadow-card)] backdrop-blur-lg"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                    <span>回到最新</span>
                  </button>
                )}

                {canContinueDebate && (
                  <button
                    type="button"
                    onClick={() => void handleTriggerDebate()}
                    className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--popover-bg)] px-4 py-1.5 text-xs font-medium text-[var(--accent)] shadow-[var(--shadow-card)] backdrop-blur-lg transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-contrast)]"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>让他们再聊一句</span>
                  </button>
                )}
              </div>

              {/* Floating PromptInput Composer Island */}
              <ComposerIsland
                value={composerText}
                onChange={setComposerText}
                onSubmit={() => void sendUserMessage(composerText)}
                onStop={() => abortActiveStream({ userInitiatedStop: true })}
                isStreaming={isStreaming}
                thinkingTier={prefs.thinkingTier}
                onChangeThinkingTier={(thinkingTier) => updatePrefs((p) => ({ ...p, thinkingTier }))}
                mode={prefs.mode}
                onChangeMode={(mode) => updatePrefs((p) => ({ ...p, mode }))}
                seatedMasters={seatedMasters}
                allMasters={masters}
                requiresPasscode={serverConfig.requiresPasscode}
                passcode={passcode}
                passcodeOpen={passcodeOpen}
                onTogglePasscodeOpen={(open) => {
                  setPasscodeOpen(open);
                  if (open) requestAnimationFrame(() => passcodeInputRef.current?.focus());
                }}
                onChangePasscode={setPasscode}
                inputRef={messageInputRef}
                passcodeInputRef={passcodeInputRef}
              />

              {/* Subtle Undoable Toast */}
              {toast && (
                <div
                  role="status"
                  className="fixed top-16 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 whitespace-nowrap rounded-full border border-[var(--border-strong)] bg-[var(--ink)] px-4 py-2 text-xs text-[var(--canvas)] shadow-[var(--shadow-float)]"
                >
                  <span>{toast.text}</span>
                  {toast.undo && (
                    <button
                      type="button"
                      onClick={() => {
                        toast.undo?.();
                        setToast(null);
                      }}
                      className="font-semibold text-[var(--accent)] underline underline-offset-2"
                    >
                      撤销
                    </button>
                  )}
                </div>
              )}
            </main>
          </div>

          {/* Modals & Sheets */}
          <RosterModal
            open={rosterOpen}
            onOpenChange={setRosterOpen}
            room={currentRoom}
            crossoverRoom={crossoverRoom}
            masters={masters}
            activeMasterIds={activeMasterIds}
            onChangeActiveIds={setActiveRosterIds}
            onInspectMaster={setProfileMaster}
          />

          <SettingsModal
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            serverConfig={serverConfig}
            provider={prefs.provider}
            geminiModel={prefs.geminiModel}
            openaiModel={prefs.openaiModel}
            openaiBaseUrl={prefs.openaiBaseUrl}
            apiKeys={apiKeys}
            passcode={passcode}
            onExportLogs={() => {
              void exportClientLogsNdjson().then(({ ndjson, count }) => {
                const stamp = new Date().toISOString().slice(0, 10);
                const blob = new Blob([ndjson || ''], {
                  type: 'application/x-ndjson;charset=utf-8',
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `longtable-observability-${stamp}.ndjson`;
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                showToast(`已导出 ${count} 条链路与存储日志（NDJSON）`);
              });
            }}
            onSave={(next) => {
              setApiKeys(next.apiKeys);
              setPasscode(next.passcode);
              updatePrefs((prev) => ({
                ...prev,
                provider: next.provider,
                providerExplicitlyChosen: true,
                geminiModel: next.geminiModel,
                openaiModel: next.openaiModel,
                openaiBaseUrl: next.openaiBaseUrl,
              }));
            }}
          />

          <ProfileModal master={profileMaster} onClose={() => setProfileMaster(null)} />

          <QuoteCardModal
            turn={quoteCardTurn}
            master={quoteCardTurn ? masters.find((m) => m.id === quoteCardTurn.masterId) ?? null : null}
            roomName={currentRoom?.name || '长桌'}
            initialTheme={prefs.theme}
            initialNote={quoteCardPinNote}
            onClose={() => setQuoteCardTurn(null)}
          />
        </div>
      </TooltipProvider>
    </MotionConfig>
    </LazyMotion>
  );
}
