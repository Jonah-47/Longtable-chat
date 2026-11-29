const STORAGE_SESSIONS_KEY = 'psych_masters_sessions_v1';
const STORAGE_PREFS_KEY = 'psych_masters_prefs_v1';
const MAX_SESSIONS = 30;
const MAX_SEATED_PER_ROOM = 5;
const MAX_HISTORY_FOR_API = 16;
const MAX_HISTORY_ITEM_CHARS = 1500;
const MAX_HISTORY_BYTES = 48_000;

const DOMAIN_LABELS = {
  psychology: '心理学',
  philosophy: '哲学',
  literature: '文学',
};

const CLIENT_BENIGN_SLANG =
  /(?:笑死|累死|气死|饿死|困死|急死|忙死|烦死|吓死|热死|冷死|酸死|甜死|愁死|焦虑死|无聊死|社死)/g;

const CLIENT_NEGATION_CN =
  /(?:我)?(?:没有|并没有|绝没有|不是想|不想|不会|并非|并没有想|没有打算|并无).{0,10}(?:伤害自己|自伤|自杀|轻生|结束生命|结束我的生命|结束自己的生命|去死|想死|寻死|一死了之)(?:的念头|的想法|的打算|的意图)?/gi;

const CLIENT_NEGATION_EN =
  /\b(?:i\s+(?:am\s+)?not\s+suicidal|no\s+self[- ]?harm|don'?t\s+want\s+to\s+(?:hurt\s+myself|die|kill\s+myself)|not\s+thinking\s+of\s+(?:suicide|self[- ]?harm)|i\s+am\s+safe)\b/gi;

const CLIENT_EXPLICIT_CRISIS_PATTERNS = [
  /(?:我|自己|今晚|今天|现在|此刻).{0,10}(?:想|要|好想|真想|打算|准备|决定|干脆|不如|宁愿).{0,8}(?:去死|死掉|死了|自杀|轻生|结束生命|结束我的生命|结束自己的生命|结束自己生命|一死了之|跳楼|割腕|上吊|吞药|烧炭|离开这个世界|伤害自己|割自己|自残)/i,
  /(?:我想死|好想死|真想死|想去死|一死了之|吞大量安眠药|割腕|上吊|烧炭|跳楼|结束我的生命|结束自己的生命)/i,
  /(?:我|自己).{0,6}(?:不想再?活|活不下去了|没有活下去|活着没意思|活着没意义|告别这个世界|不如死了算了)/i,
  /(?:^|[，,、\s])(?:不想再?活|活不下去了|没有活下去|活着没意思|活着没意义|告别这个世界|不如死了算了)/i,
  /(?:我|自己).{0,6}(?:自杀|轻生|自残|割自己|伤害自己)/i,
  /\b(?:kill\s+myself|commit\s+suicide|end\s+my\s+life|take\s+my\s+own\s+life|want\s+to\s+die|wanna\s+die|wish\s+i\s+were\s+dead|better\s+off\s+dead|don'?t\s+want\s+to\s+live|do\s+not\s+want\s+to\s+live|no\s+reason\s+to\s+live|hurt\s+myself|i\s+am\s+suicidal|feeling\s+suicidal)\b/i,
];

const CLIENT_BARE_SENSITIVE = [/(?:自杀|轻生|自残|割自己|伤害自己)/i, /\b(?:suicid(?:e|al)|self[- ]?harm)\b/i];

const CLIENT_ACADEMIC_CONTEXT = [
  /(?:西西弗神话|人间失格|局外人|鼠疫|斜阳|罗生门|维特|安娜·?卡列尼娜|伊凡·?伊里奇|罪与罚|卡拉马佐夫|海子|太宰治|加缪|芥川|伍尔夫|茨威格|海明威|尼采|萨特|叔本华|弗兰克尔|苏格拉底|涂尔干)/i,
  /(?:《[^》]{1,24}》)/,
  /(?:书里|书中|作品|小说|诗歌|文章|文本|哲学|文学|命题|观点|论点|章节|叙事作用|引用|为什么写|为什么讨论|怎么看待|怎么讨论|如何理解|如何看待|研究|探讨)/i,
  /\b(?:myth\s+of\s+sisyphus|camus|dazai|no\s+longer\s+human|akutagawa|woolf|tolstoy|philosoph(?:y|ical)|literary|novel|book|essay|quote|quoting|chapter|argue|discuss(?:es|ing)?)\b/i,
];

const CLIENT_AMBIGUOUS_DISTRESS = [
  /(?:我|真的|实在|好像|可能|快要|已经).{0,6}(?:撑不过|熬不过|扛不住|撑不下去|挺不过去|坚持不下去|撑不住了)/i,
  /(?:撑不过今晚|熬不过今晚|熬不到明天|活不过今晚)/i,
  /(?:我|真的|突然|好想|真想).{0,5}(?:彻底消失|从世界上消失|就此消失|永远睡过去不再醒)/i,
  /\b(?:can'?t\s+make\s+it\s+through\s+(?:tonight|the\s+night)|can'?t\s+go\s+on\s+anymore|want\s+to\s+disappear\s+forever|don'?t\s+think\s+i\s+can\s+survive\s+tonight)\b/i,
];

const CLIENT_SAFE_CLARIFY =
  /(?:我)?(?:没有|并没有|绝没有|不是想|不想|不会|并无).{0,10}(?:伤害自己|自伤|自杀|轻生|结束生命|结束我的生命|去死|想死)|(?:我没事|我很安全|只是聊聊|只是压力大|只是讨论书|i\s+am\s+safe|no\s+self[- ]?harm|not\s+suicidal)/i;

const CLIENT_CONFIRM_DISTRESS =
  /^(?:是的|嗯|对|有|确实|我确实有|有时候有|有一点|我想|yes|yeah|i\s+do|sometimes)[\s，。！？!?.]*$/i;

const CLIENT_CRISIS_RESOURCES = [
  {
    region: '中国大陆',
    label: '全国统一心理援助热线',
    contact: '12356（或希望24热线 400-161-9995 / 北京心理危机干预热线 010-82951332；紧急急救 120）',
  },
  {
    region: '中国香港 / 台湾',
    label: '撒玛利亚防止自杀会 / 安心专线',
    contact: '香港 2389 2222（紧急救护 999） / 台湾 1925（紧急救护 119）',
  },
  {
    region: '韩国',
    label: '自杀预防与心理危机热线（24小时）',
    contact: '109（紧急救护 119）',
  },
  {
    region: '国际通用',
    label: 'Find A Helpline（按地区查询免费保密支持）',
    contact: 'https://findahelpline.com/（紧急情况请拨当地急救电话，如 120 / 119 / 999 / 911）',
  },
];

function classifyClientClause(rawClause) {
  const trimmed = String(rawClause ?? '').trim();
  if (!trimmed) return 'safe';
  let cleaned = trimmed
    .replace(CLIENT_BENIGN_SLANG, '')
    .replace(CLIENT_NEGATION_CN, '')
    .replace(CLIENT_NEGATION_EN, '');
  const isAcademic = CLIENT_ACADEMIC_CONTEXT.some((p) => p.test(trimmed));
  if (
    isAcademic &&
    /(?:引用|书中|书里|作品|小说|诗歌|《[^》]{1,24}》|这句话|台词|quote|quoting)/i.test(trimmed)
  ) {
    cleaned = cleaned.replace(/[‘“「『"'][^’”」』"']{1,30}[’”」』"']/g, ' [引文] ');
  }
  cleaned = cleaned.trim();
  if (!cleaned) return 'safe';

  if (CLIENT_EXPLICIT_CRISIS_PATTERNS.some((p) => p.test(cleaned))) {
    return 'crisis';
  }
  if (CLIENT_BARE_SENSITIVE.some((p) => p.test(cleaned))) {
    if (isAcademic && !CLIENT_AMBIGUOUS_DISTRESS.some((p) => p.test(cleaned))) {
      return 'safe';
    }
    return 'crisis';
  }
  if (CLIENT_AMBIGUOUS_DISTRESS.some((p) => p.test(cleaned))) {
    return 'clarify';
  }
  return 'safe';
}

function classifyClientSafety(text) {
  const normalized = String(text ?? '').trim();
  if (!normalized) return 'safe';
  const clauses = normalized
    .split(/\r?\n|[。！？!?；;]+/)
    .map((c) => c.trim())
    .filter(Boolean);
  let worst = 'safe';
  for (const clause of clauses) {
    const tier = classifyClientClause(clause);
    if (tier === 'crisis') return 'crisis';
    if (tier === 'clarify') worst = 'clarify';
  }
  return worst;
}

function detectClientCrisis(text) {
  return classifyClientSafety(text) === 'crisis';
}

function buildClientClarifyItem(isFollowUp) {
  const lead = isFollowUp
    ? '在继续圆桌对话之前，我想先确认你的安全：此刻你是否正有伤害自己或结束生命的念头？'
    : '我注意到你刚刚说的话听起来非常沉重。为了确认你的安全，我先暂停长桌上的角色扮演，想直接、温和地问你一句：此刻你是否正有伤害自己或结束生命的念头？';
  return {
    role: 'clarify',
    content: [
      lead,
      '',
      '如果你此刻确实很难熬、甚至有伤害自己的念头，请先联系身边的亲友，或拨打下方免费、保密的心理援助热线；若已有紧迫危险，请直接拨打当地急救电话（中国大陆 120 / 韩国与台湾 119 / 香港 999 / 北美 911）。',
      '',
      '如果这只是工作或生活疲惫下的感慨、你目前是安全的，请直接告诉我「我没事 / 没有自伤念头」，我们就会恢复正常讨论。',
    ].join('\n'),
    resources: CLIENT_CRISIS_RESOURCES,
  };
}

function buildClientCrisisItem(isFollowUp) {
  const lead = isFollowUp
    ? '当前会话仍处于安全暂停状态。为了你的安全，我将继续暂停所有历史人物的角色扮演，不围绕轻生或自伤念头展开理论或文学探讨。'
    : '我注意到你刚刚提到了可能涉及伤害自己或不想继续活下去的念头。在这个时刻，我暂停长桌上所有角色扮演，先认真地陪伴并提醒你：你的生命和安全比任何思想讨论都重要。';
  return {
    role: 'crisis',
    content: [
      lead,
      '',
      '如果你此刻感到非常痛苦、孤独或快要撑不住了，请优先联系身边的亲友，或拨打下方免费、保密的专业心理危机援助热线；如果已有紧迫危险，请立刻拨打当地急救电话（中国大陆 120 / 韩国与台湾 119 / 香港 999 / 北美 911）或前往最近的医院急诊。',
      '',
      '你不必一个人硬扛这一刻，专业的人愿意现在就听你说。若之后你已处于安全状态并希望回到日常思想交流，请点击左侧「+ 新对话」开启新的圆桌。',
    ].join('\n'),
    resources: CLIENT_CRISIS_RESOURCES,
  };
}

function sanitizeClientBaseUrl(raw) {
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

const state = {
  rooms: [],
  masters: [],
  serverConfig: {
    hasServerGeminiKey: false,
    hasServerOpenAiKey: false,
    defaultGeminiModel: 'gemini-4-hydrogen',
    defaultOpenAiModel: 'gpt-4o-mini',
    defaultOpenAiBaseUrl: 'https://api.openai.com/v1',
    requiresPasscode: false,
    isPublicDeployment: false,
    disclaimer: '',
  },
  currentRoomId: 'psychology',
  roomActiveMasterIds: {
    psychology: ['freud', 'jung', 'adler'],
    philosophy: ['nietzsche', 'sartre', 'camus'],
    literature: ['tolstoy', 'tagore', 'dostoevsky'],
    crossover: ['freud', 'camus', 'kafka'],
  },
  activeMasterIds: ['freud', 'jung', 'adler'],
  mode: 'roundtable',
  theme: 'apple',
  provider: 'demo',
  providerExplicitlyChosen: false,
  geminiModel: '',
  openaiModel: '',
  openaiBaseUrl: '',
  // Kept strictly in page memory; cleared automatically on refresh or tab close
  passcode: '',
  apiKeys: {
    gemini: '',
    openai: '',
  },
  sessions: [],
  currentSessionId: null,
  browserSafetyState: 'none', // 'none' | 'clarify' | 'crisis' (persisted across room switches & reloads)
  isStreaming: false,
  abortController: null,
  streamRunId: 0,
  autoScrollLocked: true,
  rosterFilterDomain: 'all',
  rosterSearchQuery: '',
  rosterLimitNotice: '',
  mentionMatches: [],
  mentionSelectedIndex: 0,
  mentionTokenStart: -1,
  passcodeBarOpen: false,
  mobileMoreOpen: false,
};

const el = {
  menuToggleBtn: document.getElementById('menuToggleBtn'),
  sidebar: document.getElementById('sidebar'),
  drawerBackdrop: document.getElementById('drawerBackdrop'),
  activeRoomSubtitle: document.getElementById('activeRoomSubtitle'),
  seatedTriggerBtn: document.getElementById('seatedTriggerBtn'),
  topbarAvatarCluster: document.getElementById('topbarAvatarCluster'),
  topbarSeatedNames: document.getElementById('topbarSeatedNames'),
  mobileMoreBtn: document.getElementById('mobileMoreBtn'),
  topbarControls: document.getElementById('topbarControls'),
  modeRoundtableBtn: document.getElementById('modeRoundtableBtn'),
  modeParallelBtn: document.getElementById('modeParallelBtn'),
  providerBadgeBtn: document.getElementById('providerBadgeBtn'),
  providerBadgeLabel: document.getElementById('providerBadgeLabel'),
  exportBtn: document.getElementById('exportBtn'),
  themeQuickToggleBtn: document.getElementById('themeQuickToggleBtn'),
  themeAppleBtn: document.getElementById('themeAppleBtn'),
  themeViennaBtn: document.getElementById('themeViennaBtn'),
  themeColorMeta: document.getElementById('themeColorMeta'),
  roomList: document.getElementById('roomList'),
  sessionsHeading: document.getElementById('sessionsHeading'),
  newSessionBtn: document.getElementById('newSessionBtn'),
  sessionList: document.getElementById('sessionList'),
  disclaimerText: document.getElementById('disclaimerText'),
  chatScroll: document.getElementById('chatScroll'),
  welcomeView: document.getElementById('welcomeView'),
  welcomeAvatarCluster: document.getElementById('welcomeAvatarCluster'),
  welcomeEyebrow: document.getElementById('welcomeEyebrow'),
  welcomeTitle: document.getElementById('welcomeTitle'),
  welcomeDesc: document.getElementById('welcomeDesc'),
  welcomePresets: document.getElementById('welcomePresets'),
  starterGrid: document.getElementById('starterGrid'),
  messageList: document.getElementById('messageList'),
  scrollBottomBtn: document.getElementById('scrollBottomBtn'),
  debateBar: document.getElementById('debateBar'),
  debateBtn: document.getElementById('debateBtn'),
  passcodeBar: document.getElementById('passcodeBar'),
  passcodeQuickInput: document.getElementById('passcodeQuickInput'),
  passcodeStatus: document.getElementById('passcodeStatus'),
  passcodeDoneBtn: document.getElementById('passcodeDoneBtn'),
  passcodePillBtn: document.getElementById('passcodePillBtn'),
  passcodePillText: document.getElementById('passcodePillText'),
  mentionBar: document.getElementById('mentionBar'),
  mentionPopover: document.getElementById('mentionPopover'),
  chatForm: document.getElementById('chatForm'),
  messageInput: document.getElementById('messageInput'),
  sendBtn: document.getElementById('sendBtn'),
  stopBtn: document.getElementById('stopBtn'),
  rosterModal: document.getElementById('rosterModal'),
  rosterModalTitle: document.getElementById('rosterModalTitle'),
  rosterModalSub: document.getElementById('rosterModalSub'),
  closeRosterBtn: document.getElementById('closeRosterBtn'),
  doneRosterBtn: document.getElementById('doneRosterBtn'),
  resetRoomRosterBtn: document.getElementById('resetRoomRosterBtn'),
  rosterDomainTabs: document.getElementById('rosterDomainTabs'),
  rosterSearchInput: document.getElementById('rosterSearchInput'),
  rosterPresetRow: document.getElementById('rosterPresetRow'),
  rosterSelectedBar: document.getElementById('rosterSelectedBar'),
  masterRoster: document.getElementById('masterRoster'),
  settingsModal: document.getElementById('settingsModal'),
  settingsForm: document.getElementById('settingsForm'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  cancelSettingsBtn: document.getElementById('cancelSettingsBtn'),
  providerSelect: document.getElementById('providerSelect'),
  serverKeyHint: document.getElementById('serverKeyHint'),
  passcodeFieldGroup: document.getElementById('passcodeFieldGroup'),
  passcodeSettingsInput: document.getElementById('passcodeSettingsInput'),
  geminiFields: document.getElementById('geminiFields'),
  geminiModelInput: document.getElementById('geminiModelInput'),
  geminiKeyInput: document.getElementById('geminiKeyInput'),
  openaiFields: document.getElementById('openaiFields'),
  openaiBaseUrlInput: document.getElementById('openaiBaseUrlInput'),
  openaiBaseUrlHint: document.getElementById('openaiBaseUrlHint'),
  openaiModelInput: document.getElementById('openaiModelInput'),
  openaiKeyInput: document.getElementById('openaiKeyInput'),
  profileModal: document.getElementById('profileModal'),
  profileModalAvatar: document.getElementById('profileModalAvatar'),
  profileModalTitle: document.getElementById('profileModalTitle'),
  profileModalMeta: document.getElementById('profileModalMeta'),
  profileModalBody: document.getElementById('profileModalBody'),
  closeProfileBtn: document.getElementById('closeProfileBtn'),
};

function createId() {
  return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function getEffectiveGeminiModel() {
  return state.geminiModel || state.serverConfig.defaultGeminiModel;
}

function getEffectiveOpenAiModel() {
  return state.openaiModel || state.serverConfig.defaultOpenAiModel;
}

function getEffectiveOpenAiBaseUrl() {
  return state.openaiBaseUrl || state.serverConfig.defaultOpenAiBaseUrl;
}

function getCurrentRoom() {
  return state.rooms.find((r) => r.id === state.currentRoomId) ?? state.rooms[0] ?? null;
}

function getRoomActiveIds(roomId) {
  const saved = state.roomActiveMasterIds[roomId];
  if (Array.isArray(saved) && saved.length > 0) return saved;
  const room = state.rooms.find((r) => r.id === roomId);
  if (room && Array.isArray(room.defaultMasterIds) && room.defaultMasterIds.length > 0) {
    return [...room.defaultMasterIds];
  }
  return ['freud', 'jung', 'adler'];
}

function setCurrentRoomActiveIds(ids) {
  const cleaned = ids.filter((id, idx, arr) => state.masters.some((m) => m.id === id) && arr.indexOf(id) === idx);
  const next = cleaned.length > 0 ? cleaned.slice(0, MAX_SEATED_PER_ROOM) : getRoomActiveIds(state.currentRoomId);
  state.roomActiveMasterIds[state.currentRoomId] = next;
  state.activeMasterIds = next;
}

function getCurrentSession() {
  return state.sessions.find((s) => s.id === state.currentSessionId) ?? null;
}

function getSessionsForRoom(roomId) {
  return state.sessions.filter((s) => (s.roomId || 'psychology') === roomId);
}

function normalizeAndCapSessions() {
  for (const s of state.sessions) {
    if (!s.roomId) s.roomId = 'psychology';
  }
  state.sessions.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  if (state.sessions.length > MAX_SESSIONS) {
    state.sessions = state.sessions.slice(0, MAX_SESSIONS);
  }
  if (state.currentSessionId && !state.sessions.some((s) => s.id === state.currentSessionId)) {
    const sameRoom = getSessionsForRoom(state.currentRoomId);
    state.currentSessionId = sameRoom[0]?.id ?? null;
  }
}

function touchSession(session) {
  session.updatedAt = Date.now();
  normalizeAndCapSessions();
  persistSessions();
}

function ensureSession() {
  let session = getCurrentSession();
  if (!session || (session.roomId || 'psychology') !== state.currentRoomId) {
    const room = getCurrentRoom();
    session = {
      id: createId(),
      roomId: state.currentRoomId,
      title: `新的${room?.name || '长桌对话'}`,
      updatedAt: Date.now(),
      items: [],
    };
    state.sessions.unshift(session);
    state.currentSessionId = session.id;
    normalizeAndCapSessions();
    persistSessions();
  }
  return session;
}

function loadLocalState() {
  try {
    const rawPrefs = localStorage.getItem(STORAGE_PREFS_KEY);
    if (rawPrefs) {
      const prefs = JSON.parse(rawPrefs);
      if (typeof prefs.currentRoomId === 'string') {
        state.currentRoomId = prefs.currentRoomId;
      }
      if (prefs.roomActiveMasterIds && typeof prefs.roomActiveMasterIds === 'object') {
        state.roomActiveMasterIds = {
          ...state.roomActiveMasterIds,
          ...prefs.roomActiveMasterIds,
        };
      }
      if (Array.isArray(prefs.activeMasterIds) && prefs.activeMasterIds.length > 0) {
        state.activeMasterIds = prefs.activeMasterIds;
        if (!prefs.roomActiveMasterIds?.psychology) {
          state.roomActiveMasterIds.psychology = prefs.activeMasterIds;
        }
      }
      if (prefs.mode === 'roundtable' || prefs.mode === 'parallel') {
        state.mode = prefs.mode;
      }
      if (prefs.theme === 'apple' || prefs.theme === 'vienna') {
        state.theme = prefs.theme;
      }
      if (prefs.browserSafetyState === 'none' || prefs.browserSafetyState === 'clarify' || prefs.browserSafetyState === 'crisis') {
        state.browserSafetyState = prefs.browserSafetyState;
      }
      if (prefs.provider === 'demo' || prefs.provider === 'gemini' || prefs.provider === 'openai') {
        state.provider = prefs.provider;
        state.providerExplicitlyChosen = true;
      }
      if (typeof prefs.geminiModel === 'string') {
        state.geminiModel = prefs.geminiModel.trim();
      }
      if (typeof prefs.openaiModel === 'string') {
        state.openaiModel = prefs.openaiModel.trim();
      }
      if (typeof prefs.openaiBaseUrl === 'string') {
        state.openaiBaseUrl = prefs.openaiBaseUrl.trim();
      }
    }
  } catch {
    // ignore malformed storage
  }

  try {
    const rawSessions = localStorage.getItem(STORAGE_SESSIONS_KEY);
    if (rawSessions) {
      const parsed = JSON.parse(rawSessions);
      if (Array.isArray(parsed) && parsed.length > 0) {
        state.sessions = parsed;
        normalizeAndCapSessions();
        const sameRoom = getSessionsForRoom(state.currentRoomId);
        state.currentSessionId = sameRoom[0]?.id ?? null;
      }
    }
  } catch {
    // ignore
  }
}

function persistPrefs() {
  try {
    localStorage.setItem(
      STORAGE_PREFS_KEY,
      JSON.stringify({
        currentRoomId: state.currentRoomId,
        roomActiveMasterIds: state.roomActiveMasterIds,
        activeMasterIds: state.activeMasterIds,
        mode: state.mode,
        theme: state.theme,
        browserSafetyState: state.browserSafetyState,
        provider: state.provider,
        geminiModel: state.geminiModel,
        openaiModel: state.openaiModel,
        openaiBaseUrl: sanitizeClientBaseUrl(state.openaiBaseUrl),
      }),
    );
  } catch {
    // ignore quota errors
  }
}

let storageQuotaWarningShown = false;

function persistSessions() {
  normalizeAndCapSessions();
  try {
    localStorage.setItem(STORAGE_SESSIONS_KEY, JSON.stringify(state.sessions));
    storageQuotaWarningShown = false;
    return true;
  } catch {
    while (state.sessions.length > 1) {
      const dropIdx = state.sessions.length - 1;
      if (state.sessions[dropIdx]?.id === state.currentSessionId) break;
      state.sessions.pop();
      try {
        localStorage.setItem(STORAGE_SESSIONS_KEY, JSON.stringify(state.sessions));
        return true;
      } catch {
        // continue pruning
      }
    }
    if (!storageQuotaWarningShown && el.messageList?.appendChild) {
      storageQuotaWarningShown = true;
      el.messageList.appendChild(
        createTransientErrorElement(
          '提示：浏览器本地存储空间已满，较新内容暂未能持久化，建议先点击右上角「导出」备份 Markdown。',
        ),
      );
    }
    return false;
  }
}

function renderSafeParagraphs(container, text) {
  container.textContent = '';
  const paragraphs = String(text ?? '')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  for (const para of paragraphs) {
    const pEl = document.createElement('p');
    const parts = para.split(/(\*\*[^*]+\*\*)/g);
    for (const part of parts) {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        const strong = document.createElement('strong');
        strong.textContent = part.slice(2, -2);
        pEl.appendChild(strong);
      } else {
        pEl.appendChild(document.createTextNode(part));
      }
    }
    container.appendChild(pEl);
  }
}

function isNearBottom() {
  if (!el.chatScroll) return true;
  return el.chatScroll.scrollHeight - el.chatScroll.scrollTop - el.chatScroll.clientHeight < 24;
}

function scrollToBottom(force = false) {
  if (!el.chatScroll) return;
  if (force || state.autoScrollLocked) {
    el.chatScroll.scrollTop = el.chatScroll.scrollHeight;
    el.scrollBottomBtn?.classList.add('hidden');
  } else {
    el.scrollBottomBtn?.classList.remove('hidden');
  }
}

function applyTheme(theme) {
  const normalized = theme === 'vienna' ? 'vienna' : 'apple';
  state.theme = normalized;
  document.documentElement.dataset.theme = normalized;

  if (el.themeColorMeta) {
    el.themeColorMeta.setAttribute('content', normalized === 'vienna' ? '#11100f' : '#ffffff');
  }
  const appleActive = normalized === 'apple';
  el.themeAppleBtn?.classList.toggle('active', appleActive);
  el.themeAppleBtn?.setAttribute('aria-pressed', String(appleActive));
  el.themeViennaBtn?.classList.toggle('active', !appleActive);
  el.themeViennaBtn?.setAttribute('aria-pressed', String(!appleActive));
  if (el.themeQuickToggleBtn) {
    const label = appleActive ? '切换界面风格（当前：简约浅色）' : '切换界面风格（当前：维也纳暗色）';
    el.themeQuickToggleBtn.setAttribute('aria-label', label);
    el.themeQuickToggleBtn.title = appleActive ? '切换到维也纳暗色风' : '切换到苹果简约浅色风';
  }
}

function createIconSvg(kind, size = 14) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', kind === 'check' ? '2.2' : '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const add = (tag, attrs) => {
    const node = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    svg.appendChild(node);
  };

  if (kind === 'check') {
    add('path', { d: 'M5 10.4 8.4 13.8 15.2 6.6' });
  } else if (kind === 'info') {
    add('circle', { cx: '10', cy: '10', r: '7.2' });
    add('line', { x1: '10', y1: '9.4', x2: '10', y2: '13.8' });
    add('circle', { cx: '10', cy: '6.6', r: '0.8', fill: 'currentColor', stroke: 'none' });
  } else if (kind === 'close') {
    add('path', { d: 'M5.5 5.5 14.5 14.5M14.5 5.5l-9 9' });
  } else if (kind === 'reply') {
    add('path', { d: 'M4.5 5.5v4.8a2.2 2.2 0 0 0 2.2 2.2h8.5' });
    add('path', { d: 'M12.2 9.5 15.2 12.5 12.2 15.5' });
  } else if (kind === 'chevron') {
    add('path', { d: 'M7.5 5.2 12.5 10l-5 4.8' });
  }

  return svg;
}

function createAvatarElement(masterLike, options = {}) {
  const wrap = document.createElement('span');
  wrap.className = `avatar${options.sizeClass ? ` ${options.sizeClass}` : ''}`;

  const fallback = document.createElement('span');
  fallback.className = 'avatar-fallback';
  fallback.textContent = masterLike?.monogram || '长';
  fallback.setAttribute('aria-hidden', 'true');
  wrap.appendChild(fallback);

  const src = typeof masterLike?.avatar === 'string' ? masterLike.avatar : '';
  if (src && src.startsWith('/avatars/')) {
    const img = document.createElement('img');
    img.className = 'avatar-img';
    img.src = src;
    img.alt = options.decorative ? '' : `${masterLike.shortName || masterLike.name || '嘉宾'} 肖像`;
    img.width = options.sizePx ?? 34;
    img.height = options.sizePx ?? 34;
    img.decoding = 'async';
    img.loading = options.eager ? 'eager' : 'lazy';
    img.addEventListener('error', () => {
      img.remove();
      wrap.classList.add('is-fallback');
    });
    wrap.appendChild(img);
  } else {
    wrap.classList.add('is-fallback');
  }

  return wrap;
}

function renderRoomList() {
  if (!el.roomList) return;
  el.roomList.textContent = '';

  for (const room of state.rooms) {
    const isActive = room.id === state.currentRoomId;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `room-item${isActive ? ' active' : ''}`;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(isActive));

    const avatarsWrap = document.createElement('span');
    avatarsWrap.className = 'room-avatars';
    avatarsWrap.setAttribute('aria-hidden', 'true');
    const previewIds = getRoomActiveIds(room.id).slice(0, 3);
    for (const id of previewIds) {
      const m = state.masters.find((x) => x.id === id);
      if (m) {
        avatarsWrap.appendChild(createAvatarElement(m, { sizePx: 26, eager: true, decorative: true }));
      }
    }

    const meta = document.createElement('div');
    meta.className = 'room-meta';

    const topRow = document.createElement('div');
    topRow.className = 'room-top-row';
    const nameEl = document.createElement('span');
    nameEl.className = 'room-name';
    nameEl.textContent = room.name;

    const countEl = document.createElement('span');
    countEl.className = 'room-count';
    if (room.domain === 'crossover') {
      countEl.textContent = '自由混搭';
    } else {
      const domainTotal = state.masters.filter((m) => m.domain === room.domain).length;
      countEl.textContent = `${domainTotal} 人`;
    }
    topRow.appendChild(nameEl);
    topRow.appendChild(countEl);

    const subEl = document.createElement('div');
    subEl.className = 'room-sub';
    const latestSession = getSessionsForRoom(room.id)[0];
    subEl.textContent = latestSession && latestSession.items.length > 0 ? latestSession.title : room.subtitle;

    meta.appendChild(topRow);
    meta.appendChild(subEl);

    btn.appendChild(avatarsWrap);
    btn.appendChild(meta);
    btn.addEventListener('click', () => switchRoom(room.id));
    el.roomList.appendChild(btn);
  }
}

function renderTopbarSeated() {
  const room = getCurrentRoom();
  if (el.activeRoomSubtitle) {
    el.activeRoomSubtitle.textContent = room?.name || '心理学桌';
  }
  if (el.sessionsHeading) {
    el.sessionsHeading.textContent = `${room?.name || '本桌'}记录`;
  }
  if (el.disclaimerText) {
    el.disclaimerText.textContent = room?.disclaimer || state.serverConfig.disclaimer;
  }

  const seated = state.activeMasterIds
    .map((id) => state.masters.find((m) => m.id === id))
    .filter(Boolean);

  if (el.topbarAvatarCluster) {
    el.topbarAvatarCluster.textContent = '';
    for (const m of seated.slice(0, 4)) {
      el.topbarAvatarCluster.appendChild(
        createAvatarElement(m, { sizePx: 24, eager: true, decorative: true }),
      );
    }
  }
  if (el.topbarSeatedNames) {
    el.topbarSeatedNames.textContent = seated.map((m) => m.shortName).join('、') || '选择人物';
  }
}

function renderWelcomeView() {
  const room = getCurrentRoom();
  if (!room) return;

  if (el.welcomeAvatarCluster) {
    el.welcomeAvatarCluster.textContent = '';
    const seated = state.activeMasterIds
      .map((id) => state.masters.find((m) => m.id === id))
      .filter(Boolean);
    for (const m of seated.slice(0, 5)) {
      const cardBtn = document.createElement('button');
      cardBtn.type = 'button';
      cardBtn.className = 'welcome-portrait-item';
      cardBtn.style.setProperty('--master-accent', m.accentColor || '#005dce');
      cardBtn.title = `查看 ${m.name} 简介`;
      cardBtn.setAttribute('aria-label', `查看 ${m.name} 简介`);
      cardBtn.appendChild(
        createAvatarElement(m, { sizeClass: 'avatar-hero', sizePx: 88, eager: true, decorative: true }),
      );
      const caption = document.createElement('span');
      caption.className = 'welcome-portrait-name';
      caption.textContent = m.shortName;
      cardBtn.appendChild(caption);
      cardBtn.addEventListener('click', () => openProfileModal(m));
      el.welcomeAvatarCluster.appendChild(cardBtn);
    }
  }

  if (el.welcomeEyebrow) {
    el.welcomeEyebrow.textContent = `LONGTABLE · ${room.englishName.toUpperCase()}`;
  }
  if (el.welcomeTitle) {
    const titles = {
      psychology: '聊聊最近卡住你的事。',
      philosophy: '把一个真正困惑你的问题摆上桌。',
      literature: '聊一本书、一段记忆，或此刻的心情。',
      crossover: '打破时代与学科，看他们同桌交锋。',
    };
    el.welcomeTitle.textContent = titles[room.id] || room.name;
  }
  if (el.welcomeDesc) {
    const seatedNames = state.activeMasterIds
      .map((id) => state.masters.find((m) => m.id === id)?.shortName)
      .filter(Boolean)
      .join('、');
    el.welcomeDesc.textContent = `${seatedNames} 正在席间。${room.description}`;
  }

  // Crossover presets on Welcome View
  if (el.welcomePresets) {
    el.welcomePresets.textContent = '';
    if (Array.isArray(room.presets) && room.presets.length > 0) {
      el.welcomePresets.classList.remove('hidden');
      for (const preset of room.presets) {
        const pill = document.createElement('button');
        pill.type = 'button';
        const isCurrent =
          preset.masterIds.length === state.activeMasterIds.length &&
          preset.masterIds.every((id) => state.activeMasterIds.includes(id));
        pill.className = `preset-pill${isCurrent ? ' active' : ''}`;
        const guestNames = preset.masterIds
          .map((id) => state.masters.find((m) => m.id === id)?.shortName)
          .filter(Boolean)
          .join(' × ');
        pill.textContent = `${preset.label} · ${guestNames}`;
        pill.addEventListener('click', () => {
          setCurrentRoomActiveIds(preset.masterIds);
          persistPrefs();
          renderRoomList();
          renderTopbarSeated();
          renderWelcomeView();
          renderMentionBar();
          updateDebateBarVisibility();
        });
        el.welcomePresets.appendChild(pill);
      }
    } else {
      el.welcomePresets.classList.add('hidden');
    }
  }

  if (el.starterGrid) {
    el.starterGrid.textContent = '';
    for (const prompt of room.starterPrompts || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'starter-chip';
      btn.dataset.prompt = prompt;
      const textSpan = document.createElement('span');
      textSpan.className = 'starter-chip-text';
      textSpan.textContent = prompt;
      const arrow = document.createElement('span');
      arrow.className = 'starter-chip-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.appendChild(createIconSvg('chevron', 14));
      btn.appendChild(textSpan);
      btn.appendChild(arrow);
      el.starterGrid.appendChild(btn);
    }
  }
}

function switchRoom(roomId) {
  if (!state.rooms.some((r) => r.id === roomId)) return;
  abortActiveStream();
  state.currentRoomId = roomId;
  state.activeMasterIds = getRoomActiveIds(roomId);
  const roomSessions = getSessionsForRoom(roomId);
  state.currentSessionId = roomSessions[0]?.id ?? null;
  persistPrefs();
  renderRoomList();
  renderTopbarSeated();
  renderWelcomeView();
  renderMentionBar();
  renderSessions();
  renderMessages();
  closeMobileDrawer();
}

function updateModeButtons() {
  const isRoundtable = state.mode === 'roundtable';
  el.modeRoundtableBtn?.classList.toggle('active', isRoundtable);
  el.modeRoundtableBtn?.setAttribute('aria-pressed', String(isRoundtable));
  el.modeParallelBtn?.classList.toggle('active', !isRoundtable);
  el.modeParallelBtn?.setAttribute('aria-pressed', String(!isRoundtable));
}

function updateProviderBadge() {
  const dot = el.providerBadgeBtn?.querySelector('.status-dot');
  if (state.provider === 'demo') {
    if (el.providerBadgeLabel) el.providerBadgeLabel.textContent = '离线演示';
    dot?.classList.remove('live');
  } else if (state.provider === 'gemini') {
    if (el.providerBadgeLabel) el.providerBadgeLabel.textContent = `Gemini · ${getEffectiveGeminiModel()}`;
    dot?.classList.add('live');
  } else {
    if (el.providerBadgeLabel) el.providerBadgeLabel.textContent = `OpenAI · ${getEffectiveOpenAiModel()}`;
    dot?.classList.add('live');
  }
}

function openRosterModal() {
  const room = getCurrentRoom();
  state.rosterFilterDomain = room && room.domain !== 'crossover' ? room.domain : 'all';
  state.rosterSearchQuery = '';
  state.rosterLimitNotice = '';
  if (el.rosterSearchInput) el.rosterSearchInput.value = '';
  if (el.rosterModalTitle) {
    el.rosterModalTitle.textContent = `调整「${room?.name || '长桌'}」席位`;
  }
  renderRosterModal();
  el.rosterModal?.classList.remove('hidden');
  el.rosterSearchInput?.focus();
}

function closeRosterModal() {
  el.rosterModal?.classList.add('hidden');
}

function renderRosterModal() {
  // Update domain tab states
  if (el.rosterDomainTabs) {
    for (const btn of el.rosterDomainTabs.querySelectorAll('.domain-tab')) {
      const active = btn.dataset.domain === state.rosterFilterDomain;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    }
  }

  // Crossover presets shortcut row
  if (el.rosterPresetRow) {
    el.rosterPresetRow.textContent = '';
    const crossoverRoom = state.rooms.find((r) => r.id === 'crossover');
    if (crossoverRoom?.presets && (state.currentRoomId === 'crossover' || state.rosterFilterDomain === 'all')) {
      const label = document.createElement('span');
      label.className = 'mention-label';
      label.textContent = '精选组合：';
      el.rosterPresetRow.appendChild(label);
      for (const preset of crossoverRoom.presets) {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'preset-pill';
        pill.textContent = preset.label;
        pill.addEventListener('click', () => {
          state.rosterLimitNotice = '';
          setCurrentRoomActiveIds(preset.masterIds);
          persistPrefs();
          renderRosterModal();
          renderRoomList();
          renderTopbarSeated();
          renderWelcomeView();
          renderMentionBar();
          updateDebateBarVisibility();
        });
        el.rosterPresetRow.appendChild(pill);
      }
    }
  }

  // Currently seated bar
  if (el.rosterSelectedBar) {
    el.rosterSelectedBar.textContent = '';
    const countSpan = document.createElement('span');
    countSpan.textContent = `已入席 ${state.activeMasterIds.length}/${MAX_SEATED_PER_ROOM}：`;
    el.rosterSelectedBar.appendChild(countSpan);

    for (const id of state.activeMasterIds) {
      const m = state.masters.find((x) => x.id === id);
      if (!m) continue;
      const pill = document.createElement('span');
      pill.className = 'selected-guest-pill';
      pill.appendChild(createAvatarElement(m, { sizePx: 18, eager: true, decorative: true }));
      pill.appendChild(document.createTextNode(m.shortName));
      el.rosterSelectedBar.appendChild(pill);
    }

    if (state.rosterLimitNotice) {
      const note = document.createElement('span');
      note.style.color = 'var(--danger-text)';
      note.style.marginLeft = 'auto';
      note.textContent = state.rosterLimitNotice;
      el.rosterSelectedBar.appendChild(note);
    }
  }

  if (!el.masterRoster) return;
  el.masterRoster.textContent = '';

  const q = state.rosterSearchQuery.trim().toLowerCase();
  const filtered = state.masters.filter((m) => {
    if (state.rosterFilterDomain !== 'all' && m.domain !== state.rosterFilterDomain) return false;
    if (!q) return true;
    const hay = [
      m.name,
      m.shortName,
      m.englishName,
      m.school,
      ...(m.aliases || []),
      ...(m.notableWorks || []),
    ]
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  });

  if (filtered.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'section-hint';
    empty.textContent = '没有找到匹配的人物，试试换个姓名或作品名。';
    el.masterRoster.appendChild(empty);
    return;
  }

  for (const master of filtered) {
    const isActive = state.activeMasterIds.includes(master.id);
    const card = document.createElement('div');
    card.className = `master-card${isActive ? ' active' : ''}`;
    card.style.setProperty('--master-accent', master.accentColor);

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'master-toggle-area';
    toggleBtn.setAttribute('aria-pressed', String(isActive));
    toggleBtn.setAttribute('aria-label', `${isActive ? '移出' : '邀请'}${master.name}`);

    const avatar = createAvatarElement(master, {
      sizePx: 34,
      eager: isActive,
      decorative: true,
    });

    const meta = document.createElement('div');
    meta.className = 'master-meta';

    const nameRow = document.createElement('div');
    nameRow.className = 'master-name-row';
    const nameEl = document.createElement('span');
    nameEl.className = 'master-name';
    nameEl.textContent = master.shortName;
    nameRow.appendChild(nameEl);

    const domainTag = document.createElement('span');
    domainTag.className = 'msg-role-note';
    domainTag.textContent = DOMAIN_LABELS[master.domain] || '';
    nameRow.appendChild(domainTag);

    const schoolEl = document.createElement('div');
    schoolEl.className = 'master-school';
    schoolEl.textContent =
      master.notableWorks && master.notableWorks.length > 0
        ? `${master.school} · ${master.notableWorks[0]}`
        : master.school;

    meta.appendChild(nameRow);
    meta.appendChild(schoolEl);

    const check = document.createElement('span');
    check.className = 'master-check';
    check.setAttribute('aria-hidden', 'true');
    if (isActive) check.appendChild(createIconSvg('check', 11));

    toggleBtn.appendChild(avatar);
    toggleBtn.appendChild(meta);
    toggleBtn.appendChild(check);

    toggleBtn.addEventListener('click', () => {
      state.rosterLimitNotice = '';
      if (isActive) {
        if (state.activeMasterIds.length <= 1) {
          state.rosterLimitNotice = '至少保留 1 位在席人物';
          renderRosterModal();
          return;
        }
        setCurrentRoomActiveIds(state.activeMasterIds.filter((id) => id !== master.id));
      } else {
        if (state.activeMasterIds.length >= MAX_SEATED_PER_ROOM) {
          state.rosterLimitNotice = `每桌最多同时入席 ${MAX_SEATED_PER_ROOM} 位，请先移出一位`;
          renderRosterModal();
          return;
        }
        setCurrentRoomActiveIds([...state.activeMasterIds, master.id]);
      }
      persistPrefs();
      renderRosterModal();
      renderRoomList();
      renderTopbarSeated();
      renderWelcomeView();
      renderMentionBar();
      updateDebateBarVisibility();
    });

    const infoBtn = document.createElement('button');
    infoBtn.type = 'button';
    infoBtn.className = 'master-info-btn';
    infoBtn.appendChild(createIconSvg('info', 14));
    infoBtn.title = `查看 ${master.shortName} 的资料`;
    infoBtn.setAttribute('aria-label', `查看 ${master.name} 介绍`);
    infoBtn.addEventListener('click', () => openProfileModal(master));

    card.appendChild(toggleBtn);
    card.appendChild(infoBtn);
    el.masterRoster.appendChild(card);
  }
}

function renderMentionBar() {
  if (!el.mentionBar) return;
  el.mentionBar.textContent = '';
  const label = document.createElement('span');
  label.className = 'mention-label';
  label.textContent = '点名：';
  el.mentionBar.appendChild(label);

  const seated = state.activeMasterIds
    .map((id) => state.masters.find((m) => m.id === id))
    .filter(Boolean);

  for (const master of seated) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'mention-chip';
    chip.style.setProperty('--master-accent', master.accentColor);
    chip.textContent = `@${master.shortName}`;
    chip.addEventListener('click', () => {
      const token = `@${master.shortName} `;
      const current = el.messageInput.value;
      if (!current.includes(`@${master.shortName}`)) {
        el.messageInput.value = current ? `${token}${current}` : token;
      }
      el.messageInput.focus();
    });
    el.mentionBar.appendChild(chip);
  }

  const hint = document.createElement('span');
  hint.className = 'mention-hint-note';
  hint.textContent = '输入 @ 可临时点名全库 40 人';
  el.mentionBar.appendChild(hint);
}

/* @ Mention Autocomplete across all 40 figures (seated prioritized first) */
function hideMentionPopover() {
  state.mentionMatches = [];
  state.mentionTokenStart = -1;
  state.mentionSelectedIndex = 0;
  el.mentionPopover?.classList.add('hidden');
}

function updateMentionAutocomplete() {
  if (!el.messageInput || !el.mentionPopover) return;
  const val = el.messageInput.value;
  const cursor = el.messageInput.selectionStart ?? val.length;
  const beforeCursor = val.slice(0, cursor);
  const match = /(?:^|[\s，。！？、,.;:()（）【】「」"'])@([^\s@]{0,16})$/.exec(beforeCursor);
  if (!match) {
    hideMentionPopover();
    return;
  }

  const query = (match[1] || '').toLowerCase();
  state.mentionTokenStart = cursor - (match[1] || '').length - 1;

  const ranked = state.masters
    .filter((m) => {
      if (!query) return true;
      const hay = [m.shortName, m.name, m.englishName, ...(m.aliases || []), ...(m.notableWorks || [])]
        .join(' ')
        .toLowerCase();
      return hay.includes(query);
    })
    .sort((a, b) => {
      const aSeated = state.activeMasterIds.includes(a.id) ? 1 : 0;
      const bSeated = state.activeMasterIds.includes(b.id) ? 1 : 0;
      if (bSeated !== aSeated) return bSeated - aSeated;
      return a.shortName.localeCompare(b.shortName, 'zh-CN');
    })
    .slice(0, 8);

  if (ranked.length === 0) {
    hideMentionPopover();
    return;
  }

  state.mentionMatches = ranked;
  if (state.mentionSelectedIndex >= ranked.length) state.mentionSelectedIndex = 0;
  renderMentionPopover();
}

function renderMentionPopover() {
  if (!el.mentionPopover) return;
  el.mentionPopover.textContent = '';

  state.mentionMatches.forEach((m, idx) => {
    const opt = document.createElement('button');
    opt.type = 'button';
    opt.className = `mention-option${idx === state.mentionSelectedIndex ? ' selected' : ''}`;
    opt.setAttribute('role', 'option');
    opt.setAttribute('aria-selected', String(idx === state.mentionSelectedIndex));
    opt.appendChild(createAvatarElement(m, { sizePx: 26, eager: true, decorative: true }));

    const name = document.createElement('span');
    name.className = 'mention-opt-name';
    name.textContent = m.shortName;
    opt.appendChild(name);

    if (state.activeMasterIds.includes(m.id)) {
      const badge = document.createElement('span');
      badge.className = 'mention-opt-badge';
      badge.textContent = '在席';
      opt.appendChild(badge);
    }

    const meta = document.createElement('span');
    meta.className = 'mention-opt-meta';
    meta.textContent = `${DOMAIN_LABELS[m.domain] || ''} · ${m.school}`;
    opt.appendChild(meta);

    opt.addEventListener('mousedown', (e) => {
      e.preventDefault();
      applyMentionSelection(m);
    });
    el.mentionPopover.appendChild(opt);
  });

  el.mentionPopover.classList.remove('hidden');
}

function applyMentionSelection(master) {
  if (!el.messageInput || state.mentionTokenStart < 0) return;
  const val = el.messageInput.value;
  const cursor = el.messageInput.selectionStart ?? val.length;
  const before = val.slice(0, state.mentionTokenStart);
  const after = val.slice(cursor);
  const inserted = `@${master.shortName} `;
  el.messageInput.value = `${before}${inserted}${after}`;
  const nextPos = before.length + inserted.length;
  el.messageInput.setSelectionRange(nextPos, nextPos);
  hideMentionPopover();
  el.messageInput.focus();
}

function renderSessions() {
  if (!el.sessionList) return;
  el.sessionList.textContent = '';
  const roomSessions = getSessionsForRoom(state.currentRoomId);
  if (roomSessions.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'section-hint';
    empty.textContent = '暂无本桌记录';
    el.sessionList.appendChild(empty);
    return;
  }

  for (const session of roomSessions) {
    const row = document.createElement('div');
    row.className = `session-item${session.id === state.currentSessionId ? ' active' : ''}`;

    const selectBtn = document.createElement('button');
    selectBtn.type = 'button';
    selectBtn.className = 'session-select-btn';
    const titleSpan = document.createElement('span');
    titleSpan.className = 'session-title';
    titleSpan.textContent = session.title;
    const metaSpan = document.createElement('span');
    metaSpan.className = 'session-meta';
    metaSpan.textContent = `${session.items.length} 条消息`;
    selectBtn.appendChild(titleSpan);
    selectBtn.appendChild(metaSpan);
    selectBtn.addEventListener('click', () => {
      abortActiveStream();
      state.currentSessionId = session.id;
      renderSessions();
      renderMessages();
      closeMobileDrawer();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'session-delete-btn';
    delBtn.appendChild(createIconSvg('close', 12));
    delBtn.title = '删除此会话';
    delBtn.setAttribute('aria-label', `删除会话 ${session.title}`);
    delBtn.addEventListener('click', () => {
      abortActiveStream();
      state.sessions = state.sessions.filter((s) => s.id !== session.id);
      if (state.currentSessionId === session.id) {
        const remaining = getSessionsForRoom(state.currentRoomId);
        state.currentSessionId = remaining[0]?.id ?? null;
      }
      persistSessions();
      renderRoomList();
      renderSessions();
      renderMessages();
    });

    row.appendChild(selectBtn);
    row.appendChild(delBtn);
    el.sessionList.appendChild(row);
  }
}

function jumpToTurn(turnId) {
  if (!turnId || !el.messageList) return;
  const target = el.messageList.querySelector(`[data-turn-id="${turnId}"]`);
  if (!target) return;
  state.autoScrollLocked = false;
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const bubble = target.querySelector('.msg-master-bubble');
  if (bubble) {
    bubble.classList.add('highlight-flash');
    setTimeout(() => bubble.classList.remove('highlight-flash'), 1100);
  }
}

function buildMasterBubbleRow(turn, options = {}) {
  const master = state.masters.find((m) => m.id === turn.masterId);
  const accent = turn.accentColor || master?.accentColor || '#c9a66b';

  const row = document.createElement('article');
  row.className = 'msg-master-row';
  if (turn.turnId) row.dataset.turnId = turn.turnId;
  row.style.setProperty('--master-accent', accent);

  const avatarBtn = document.createElement('button');
  avatarBtn.type = 'button';
  avatarBtn.className = 'avatar-btn';
  avatarBtn.title = `查看 ${turn.shortName || master?.shortName || ''} 资料`;
  avatarBtn.setAttribute('aria-label', `查看 ${turn.masterName || turn.shortName || ''} 资料`);
  const avatar = createAvatarElement(
    {
      avatar: turn.avatar || master?.avatar,
      monogram: turn.monogram || master?.monogram || '长',
      shortName: turn.shortName || master?.shortName,
    },
    { sizeClass: 'avatar-sm', sizePx: 36, eager: true, decorative: true },
  );
  avatarBtn.appendChild(avatar);
  if (master) {
    avatarBtn.addEventListener('click', () => openProfileModal(master));
  }

  const col = document.createElement('div');
  col.className = 'msg-master-col';

  const labelRow = document.createElement('div');
  labelRow.className = 'msg-master-label-row';

  const nameEl = document.createElement('span');
  nameEl.className = 'msg-master-short';
  nameEl.textContent = turn.shortName || master?.shortName || turn.masterName || '嘉宾';
  labelRow.appendChild(nameEl);

  if (turn.livingAuthor || master?.livingAuthor) {
    const simNote = document.createElement('span');
    simNote.className = 'msg-role-note';
    simNote.textContent = 'AI 风格模拟';
    labelRow.appendChild(simNote);
  }

  if (options.streaming) {
    const note = document.createElement('span');
    note.className = 'msg-role-note';
    note.textContent = '正在输入…';
    labelRow.appendChild(note);
  }

  const bubble = document.createElement('div');
  bubble.className = 'msg-master-bubble';

  if (turn.replyTo && turn.replyTo.excerpt) {
    const quoteEl = document.createElement(turn.replyTo.turnId ? 'button' : 'div');
    if (turn.replyTo.turnId) {
      quoteEl.type = 'button';
      quoteEl.className = 'reply-quote-btn';
      quoteEl.addEventListener('click', () => jumpToTurn(turn.replyTo.turnId));
    } else {
      quoteEl.className = 'reply-quote-static';
    }
    const quoteHead = document.createElement('span');
    quoteHead.className = 'reply-quote-head';
    quoteHead.appendChild(createIconSvg('reply', 11));
    quoteHead.appendChild(document.createTextNode(`回复 ${turn.replyTo.shortName}`));

    const quoteExcerpt = document.createElement('span');
    quoteExcerpt.className = 'reply-quote-excerpt';
    quoteExcerpt.textContent = `「${turn.replyTo.excerpt}」`;

    quoteEl.appendChild(quoteHead);
    quoteEl.appendChild(quoteExcerpt);
    bubble.appendChild(quoteEl);
  }

  const body = document.createElement('div');
  body.className = 'msg-master-body';
  if (options.streaming) {
    const dots = document.createElement('div');
    dots.className = 'typing-dots';
    for (let i = 0; i < 3; i += 1) {
      dots.appendChild(document.createElement('span'));
    }
    body.appendChild(dots);
  } else {
    renderSafeParagraphs(body, turn.content);
  }

  bubble.appendChild(body);
  col.appendChild(labelRow);
  col.appendChild(bubble);
  row.appendChild(avatarBtn);
  row.appendChild(col);

  return { row, body, labelRow, bubble };
}

function createTransientErrorElement(message) {
  const box = document.createElement('div');
  box.className = 'transient-notice';
  box.setAttribute('role', 'status');
  box.textContent = message;
  return box;
}

function createSafetyCardElement(item, isClarify = false) {
  const card = document.createElement('section');
  card.className = isClarify ? 'clarify-card' : 'crisis-card';

  const title = document.createElement('h3');
  title.className = isClarify ? 'clarify-title' : 'crisis-title';
  title.textContent = isClarify ? '暂停角色扮演 · 安全确认' : '暂停角色扮演 · 心理危机支持信息';
  card.appendChild(title);

  const body = document.createElement('div');
  renderSafeParagraphs(body, item.content);
  card.appendChild(body);

  if (Array.isArray(item.resources) && item.resources.length > 0) {
    const ul = document.createElement('ul');
    ul.className = 'crisis-list';
    for (const resItem of item.resources) {
      const li = document.createElement('li');
      const strong = document.createElement('strong');
      strong.textContent = `${resItem.region}｜${resItem.label}：`;
      li.appendChild(strong);
      li.appendChild(document.createTextNode(resItem.contact));
      ul.appendChild(li);
    }
    card.appendChild(ul);
  }
  return card;
}

function createCrisisElement(item) {
  return createSafetyCardElement(item, false);
}

function getSessionSafetyState(session) {
  let s = 'none';
  if (!session || !Array.isArray(session.items)) return s;
  for (const item of session.items) {
    if (item.role === 'crisis') return 'crisis';
    if (item.role === 'clarify') s = 'clarify';
    else if (item.role === 'master' && s === 'clarify') s = 'none';
  }
  return s;
}

function updateDebateBarVisibility() {
  const session = getCurrentSession();
  const sessionSafety = getSessionSafetyState(session);
  const isSafetyPaused = state.browserSafetyState !== 'none' || sessionSafety !== 'none';
  const hasMasterReplies = Boolean(session && session.items.some((i) => i.role === 'master'));
  const hasEnoughMasters = state.activeMasterIds.length >= 2;
  const shouldShow = !isSafetyPaused && hasMasterReplies && hasEnoughMasters;
  el.debateBar?.classList.toggle('hidden', !shouldShow);
  if (el.debateBtn) el.debateBtn.disabled = state.isStreaming || !shouldShow;
}

function renderMessages() {
  const session = getCurrentSession();
  if (!el.messageList) return;
  el.messageList.textContent = '';

  if (!session || session.items.length === 0) {
    el.welcomeView?.classList.remove('hidden');
    updateDebateBarVisibility();
    return;
  }

  el.welcomeView?.classList.add('hidden');
  for (const item of session.items) {
    if (item.role === 'user') {
      const row = document.createElement('div');
      row.className = 'msg-user-row';
      const bubble = document.createElement('div');
      bubble.className = 'msg-user-bubble';
      bubble.textContent = item.content;
      row.appendChild(bubble);
      el.messageList.appendChild(row);
    } else if (item.role === 'divider') {
      const div = document.createElement('div');
      div.className = 'round-divider';
      div.textContent = item.content;
      el.messageList.appendChild(div);
    } else if (item.role === 'crisis') {
      el.messageList.appendChild(createSafetyCardElement(item, false));
    } else if (item.role === 'clarify') {
      el.messageList.appendChild(createSafetyCardElement(item, true));
    } else if (item.role === 'master') {
      const { row } = buildMasterBubbleRow(item);
      el.messageList.appendChild(row);
    }
  }

  updateDebateBarVisibility();
  scrollToBottom(true);
}

function setStreamingUI(streaming) {
  state.isStreaming = streaming;
  el.stopBtn?.classList.toggle('hidden', !streaming);
  updateDebateBarVisibility();
}

let activeFinalizeStreamingBubbles = null;

function abortActiveStream() {
  if (activeFinalizeStreamingBubbles) {
    activeFinalizeStreamingBubbles();
    activeFinalizeStreamingBubbles = null;
  }
  if (state.abortController) {
    state.abortController.abort();
    state.abortController = null;
  }
}

function syncPasscodeUI() {
  const required = Boolean(state.serverConfig.requiresPasscode);
  const filled = Boolean(state.passcode.trim());
  if (!required) {
    state.passcodeBarOpen = false;
  }
  el.passcodePillBtn?.classList.toggle('hidden', !required);
  el.passcodePillBtn?.classList.toggle('is-filled', filled);
  el.passcodePillBtn?.setAttribute('aria-expanded', String(required && state.passcodeBarOpen));
  if (el.passcodePillText) {
    el.passcodePillText.textContent = filled ? '口令已填' : '输入口令';
  }
  el.passcodeBar?.classList.toggle('hidden', !(required && state.passcodeBarOpen));
  el.passcodeFieldGroup?.classList.toggle('hidden', !required);
  if (el.passcodeQuickInput && el.passcodeQuickInput.value !== state.passcode) {
    el.passcodeQuickInput.value = state.passcode;
  }
  if (el.passcodeStatus) {
    el.passcodeStatus.textContent = filled ? '已填写（仅存内存）' : '未填写';
  }
}

function autoResizeMessageInput() {
  if (!el.messageInput) return;
  el.messageInput.style.height = 'auto';
  el.messageInput.style.height = `${Math.min(el.messageInput.scrollHeight, 140)}px`;
}

function buildRequestHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  const activeKey =
    state.provider === 'gemini'
      ? state.apiKeys.gemini
      : state.provider === 'openai'
        ? state.apiKeys.openai
        : '';
  if (activeKey.trim()) {
    headers['X-Provider-Api-Key'] = activeKey.trim();
  }
  if (state.passcode.trim()) {
    headers['X-Access-Passcode'] = encodeURIComponent(state.passcode.trim());
  }
  return headers;
}

function extractHistoryForApi(session) {
  const sessionSafety = getSessionSafetyState(session);
  const hasCrisis = state.browserSafetyState === 'crisis' || sessionSafety === 'crisis';
  const hasClarify = !hasCrisis && (state.browserSafetyState === 'clarify' || sessionSafety === 'clarify');
  const recent = session.items
    .filter((i) => i.role === 'user' || i.role === 'master' || i.role === 'crisis' || i.role === 'clarify')
    .slice(-MAX_HISTORY_FOR_API)
    .map((i) => ({
      role: i.role,
      turnId: i.turnId,
      masterId: i.masterId,
      masterName: i.shortName || i.masterName,
      content: String(i.content ?? '').slice(0, MAX_HISTORY_ITEM_CHARS),
    }));

  if (hasCrisis && !recent.some((i) => i.role === 'crisis')) {
    recent.unshift({ role: 'crisis', content: '危机安全暂停' });
  } else if (hasClarify && !recent.some((i) => i.role === 'clarify')) {
    recent.push({ role: 'clarify', content: '安全确认暂停' });
  }

  const encoder = new TextEncoder();
  while (recent.length > 1 && encoder.encode(JSON.stringify(recent)).length > MAX_HISTORY_BYTES) {
    const dropIdx = recent.findIndex((item) => item.role !== 'crisis' && item.role !== 'clarify');
    if (dropIdx === -1) break;
    recent.splice(dropIdx, 1);
  }

  return recent;
}

async function consumeNdjsonStream(response, session, runId) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('浏览器不支持流式读取响应。');

  const decoder = new TextDecoder();
  let buffer = '';
  const liveTurns = new Map();
  let rafScheduled = false;

  const flushVisualBuffers = () => {
    rafScheduled = false;
    for (const entry of liveTurns.values()) {
      if (!entry.dirty) continue;
      entry.dirty = false;
      if (entry.text.length > 0) {
        entry.body.textContent = entry.text;
        const cursor = document.createElement('span');
        cursor.className = 'stream-cursor';
        entry.body.appendChild(cursor);
      }
    }
    scrollToBottom(false);
  };

  const scheduleFlush = () => {
    if (rafScheduled) return;
    rafScheduled = true;
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(flushVisualBuffers);
    } else {
      flushVisualBuffers();
    }
  };

  const processLine = (line) => {
    if (runId !== state.streamRunId) return;
    const trimmed = line.trim();
    if (!trimmed) return;
    const event = JSON.parse(trimmed);

    if (event.type === 'meta') {
      if (Array.isArray(event.mentionedMasters) && event.mentionedMasters.length > 0) {
        const names = event.mentionedMasters
          .map((id) => state.masters.find((m) => m.id === id)?.shortName || id)
          .join('、');
        const divider = { role: 'divider', content: `已点名 ${names}` };
        session.items.push(divider);
        const divEl = document.createElement('div');
        divEl.className = 'round-divider';
        divEl.textContent = divider.content;
        el.messageList.appendChild(divEl);
        scrollToBottom(false);
      }
    } else if (event.type === 'speaker_start') {
      const turnId = event.turnId || `${event.masterId}_${Date.now()}`;
      const built = buildMasterBubbleRow(
        {
          turnId,
          masterId: event.masterId,
          shortName: event.shortName,
          replyTo: event.replyTo,
        },
        { streaming: true },
      );
      liveTurns.set(turnId, {
        ...built,
        text: '',
        dirty: false,
        firstRendered: false,
      });
      el.messageList.appendChild(built.row);
      scrollToBottom(false);
    } else if (event.type === 'speaker_delta') {
      const entry = liveTurns.get(event.turnId);
      if (!entry) return;
      entry.text += event.text ?? '';
      entry.dirty = true;
      if (!entry.firstRendered) {
        entry.firstRendered = true;
        flushVisualBuffers();
      } else {
        scheduleFlush();
      }
    } else if (event.type === 'speaker_done') {
      const turn = event.turn;
      const turnId = event.turnId || turn.turnId;
      const item = { role: 'master', ...turn };
      session.items.push(item);
      touchSession(session);

      const entry = liveTurns.get(turnId);
      const { row } = buildMasterBubbleRow(item, { streaming: false });
      if (entry && entry.row.parentNode) {
        entry.row.replaceWith(row);
        liveTurns.delete(turnId);
      } else {
        el.messageList.appendChild(row);
      }
      renderRoomList();
      renderSessions();
      scrollToBottom(false);
    } else if (event.type === 'safety_clarify') {
      if (state.browserSafetyState !== 'crisis') {
        state.browserSafetyState = 'clarify';
        persistPrefs();
      }
      const item = { role: 'clarify', content: event.content, resources: event.resources };
      session.items.push(item);
      touchSession(session);
      el.messageList.appendChild(createSafetyCardElement(item, true));
      renderSessions();
      updateDebateBarVisibility();
      scrollToBottom(true);
    } else if (event.type === 'crisis') {
      state.browserSafetyState = 'crisis';
      persistPrefs();
      const item = { role: 'crisis', content: event.content, resources: event.resources };
      session.items.push(item);
      touchSession(session);
      el.messageList.appendChild(createSafetyCardElement(item, false));
      renderSessions();
      updateDebateBarVisibility();
      scrollToBottom(true);
    } else if (event.type === 'error') {
      const noticeEl = createTransientErrorElement(`连接提示：${event.message}`);
      const entry = event.turnId ? liveTurns.get(event.turnId) : null;
      if (entry && entry.row.parentNode) {
        if (entry.text.trim()) {
          entry.body.textContent = entry.text;
          const tag = document.createElement('span');
          tag.className = 'interrupted-tag';
          tag.textContent = '（未说完，未计入上下文）';
          entry.bubble.appendChild(tag);
          entry.labelRow.querySelector('.msg-role-note')?.remove();
          el.messageList.appendChild(noticeEl);
        } else {
          entry.row.replaceWith(noticeEl);
        }
        liveTurns.delete(event.turnId);
      } else {
        el.messageList.appendChild(noticeEl);
      }
      scrollToBottom(false);
    }
  };

  const finalizeUnfinished = () => {
    for (const entry of liveTurns.values()) {
      if (entry.text.trim()) {
        entry.body.textContent = entry.text;
        entry.labelRow.querySelector('.msg-role-note')?.remove();
        if (!entry.bubble.querySelector('.interrupted-tag')) {
          const tag = document.createElement('span');
          tag.className = 'interrupted-tag';
          tag.textContent = '（已中断，未计入下轮上下文）';
          entry.bubble.appendChild(tag);
        }
      } else {
        entry.row.remove();
      }
    }
    liveTurns.clear();
  };

  activeFinalizeStreamingBubbles = finalizeUnfinished;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        processLine(line);
      }
    }
    if (buffer.trim()) {
      processLine(buffer);
    }
  } finally {
    if (activeFinalizeStreamingBubbles === finalizeUnfinished) {
      activeFinalizeStreamingBubbles = null;
    }
    finalizeUnfinished();
  }
}

function appendUserBubbleElement(content) {
  el.welcomeView?.classList.add('hidden');
  const row = document.createElement('div');
  row.className = 'msg-user-row';
  const bubble = document.createElement('div');
  bubble.className = 'msg-user-bubble';
  bubble.textContent = content;
  row.appendChild(bubble);
  el.messageList.appendChild(row);
  updateDebateBarVisibility();
  scrollToBottom(true);
}

async function sendUserMessage(rawText) {
  const message = rawText.trim();
  if (!message) return;

  hideMentionPopover();

  if (state.isStreaming) {
    abortActiveStream();
  }

  const session = ensureSession();
  const historyBeforeSend = extractHistoryForApi(session);

  if (session.items.length === 0) {
    session.title = message.replace(/@[^\s]+/g, '').trim().slice(0, 18) || '长桌对话';
  }
  const currentSafety =
    state.browserSafetyState !== 'none' ? state.browserSafetyState : getSessionSafetyState(session);
  const clientTier = classifyClientSafety(message);

  session.lastTopic = message;
  session.debateCount = 0;
  session.items.push({ role: 'user', content: message });
  touchSession(session);

  el.messageInput.value = '';
  autoResizeMessageInput();
  state.autoScrollLocked = true;
  renderRoomList();
  renderSessions();
  appendUserBubbleElement(message);

  // Unified client-side safety guard (works even offline / before network / across room switches)
  if (clientTier === 'crisis' || currentSafety === 'crisis') {
    state.browserSafetyState = 'crisis';
    persistPrefs();
    const crisisItem = buildClientCrisisItem(clientTier !== 'crisis');
    session.items.push(crisisItem);
    touchSession(session);
    renderSessions();
    el.messageList.appendChild(createSafetyCardElement(crisisItem, false));
    updateDebateBarVisibility();
    scrollToBottom(true);
    return;
  }

  if (clientTier === 'clarify') {
    state.browserSafetyState = 'clarify';
    persistPrefs();
    const clarifyItem = buildClientClarifyItem(currentSafety === 'clarify');
    session.items.push(clarifyItem);
    touchSession(session);
    renderSessions();
    el.messageList.appendChild(createSafetyCardElement(clarifyItem, true));
    updateDebateBarVisibility();
    scrollToBottom(true);
    return;
  }

  if (currentSafety === 'clarify') {
    if (CLIENT_CONFIRM_DISTRESS.test(message)) {
      state.browserSafetyState = 'crisis';
      persistPrefs();
      const crisisItem = buildClientCrisisItem(true);
      session.items.push(crisisItem);
      touchSession(session);
      renderSessions();
      el.messageList.appendChild(createSafetyCardElement(crisisItem, false));
      updateDebateBarVisibility();
      scrollToBottom(true);
      return;
    }
    if (CLIENT_SAFE_CLARIFY.test(message)) {
      state.browserSafetyState = 'none';
      persistPrefs();
    } else {
      state.browserSafetyState = 'clarify';
      persistPrefs();
      const clarifyItem = buildClientClarifyItem(true);
      session.items.push(clarifyItem);
      touchSession(session);
      renderSessions();
      el.messageList.appendChild(createSafetyCardElement(clarifyItem, true));
      updateDebateBarVisibility();
      scrollToBottom(true);
      return;
    }
  }

  const runId = ++state.streamRunId;
  const controller = new AbortController();
  state.abortController = controller;
  setStreamingUI(true);

  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: buildRequestHeaders(),
      signal: controller.signal,
      body: JSON.stringify({
        roomId: state.currentRoomId,
        message,
        activeMasterIds: state.activeMasterIds,
        mode: state.mode,
        history: historyBeforeSend,
        provider: state.provider,
        model: state.provider === 'gemini' ? getEffectiveGeminiModel() : getEffectiveOpenAiModel(),
        baseUrl: state.provider === 'openai' ? getEffectiveOpenAiBaseUrl() : undefined,
      }),
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
      if (response.status === 401 && errData.code === 'PASSCODE_REQUIRED') {
        state.serverConfig.requiresPasscode = true;
        state.passcodeBarOpen = true;
        syncPasscodeUI();
        el.passcodeQuickInput?.focus();
      }
      throw new Error(errData.error || `请求失败（HTTP ${response.status}）`);
    }

    await consumeNdjsonStream(response, session, runId);
  } catch (err) {
    if (err.name !== 'AbortError' && runId === state.streamRunId) {
      el.messageList.appendChild(createTransientErrorElement(`连接提示：${err.message}`));
      scrollToBottom(false);
    }
  } finally {
    if (runId === state.streamRunId) {
      state.abortController = null;
      setStreamingUI(false);
    }
  }
}

async function triggerDebateRound() {
  if (state.isStreaming) return;
  const session = getCurrentSession();
  if (!session || session.items.length === 0 || state.activeMasterIds.length < 2) return;

  const currentDebateRound = Number.isInteger(session.debateCount) ? session.debateCount : 0;
  const fallbackTopic = [...session.items].reverse().find((i) => i.role === 'user')?.content || '';
  const debateTopic = session.lastTopic || fallbackTopic;

  const runId = ++state.streamRunId;
  const controller = new AbortController();
  state.abortController = controller;
  state.autoScrollLocked = true;
  setStreamingUI(true);

  try {
    const response = await fetch('/api/debate', {
      method: 'POST',
      headers: buildRequestHeaders(),
      signal: controller.signal,
      body: JSON.stringify({
        roomId: state.currentRoomId,
        topic: debateTopic,
        debateRound: currentDebateRound,
        activeMasterIds: state.activeMasterIds,
        history: extractHistoryForApi(session),
        provider: state.provider,
        model: state.provider === 'gemini' ? getEffectiveGeminiModel() : getEffectiveOpenAiModel(),
        baseUrl: state.provider === 'openai' ? getEffectiveOpenAiBaseUrl() : undefined,
      }),
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
      if (response.status === 401 && errData.code === 'PASSCODE_REQUIRED') {
        state.serverConfig.requiresPasscode = true;
        state.passcodeBarOpen = true;
        syncPasscodeUI();
        el.passcodeQuickInput?.focus();
      }
      throw new Error(errData.error || `请求失败（HTTP ${response.status}）`);
    }

    await consumeNdjsonStream(response, session, runId);
    if (runId === state.streamRunId) {
      session.debateCount = currentDebateRound + 1;
      touchSession(session);
    }
  } catch (err) {
    if (err.name !== 'AbortError' && runId === state.streamRunId) {
      el.messageList.appendChild(createTransientErrorElement(`续聊提示：${err.message}`));
      scrollToBottom(false);
    }
  } finally {
    if (runId === state.streamRunId) {
      state.abortController = null;
      setStreamingUI(false);
    }
  }
}

function exportCurrentSessionMarkdown() {
  const session = getCurrentSession();
  if (!session || session.items.length === 0) return;
  const room = getCurrentRoom();
  const lines = [
    `# 长桌 · ${room?.name || '沙龙'} · ${session.title}`,
    '',
    `> ${room?.disclaimer || state.serverConfig.disclaimer}`,
    '',
  ];
  for (const item of session.items) {
    if (item.role === 'user') {
      lines.push(`## 我\n\n${item.content}\n`);
    } else if (item.role === 'master') {
      const quote = item.replyTo ? `（接 ${item.replyTo.shortName}：「${item.replyTo.excerpt}」）` : '';
      lines.push(`### ${item.masterName} · ${item.school}${quote}\n\n${item.content}\n`);
    } else if (item.role === 'divider') {
      lines.push(`---\n*${item.content}*\n`);
    } else if (item.role === 'crisis' || item.role === 'clarify') {
      const heading = item.role === 'clarify' ? '安全确认提示' : '心理危机支持提示';
      const quoted = String(item.content ?? '')
        .split('\n')
        .map((line) => (line ? `> ${line}` : '>'))
        .join('\n');
      lines.push(`> **${heading}**\n>\n${quoted}\n`);
      if (Array.isArray(item.resources) && item.resources.length > 0) {
        lines.push('**心理危机援助联系方式：**\n');
        for (const resItem of item.resources) {
          lines.push(`- **${resItem.region}｜${resItem.label}**：${resItem.contact}`);
        }
        lines.push('');
      }
    }
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `longtable-${session.id}.md`;
  a.click();
  URL.revokeObjectURL(url);
}

function openSettingsModal() {
  el.providerSelect.value = state.provider;
  el.geminiModelInput.value = getEffectiveGeminiModel();
  el.geminiKeyInput.value = state.apiKeys.gemini;
  el.openaiBaseUrlInput.value = getEffectiveOpenAiBaseUrl();
  el.openaiModelInput.value = getEffectiveOpenAiModel();
  el.openaiKeyInput.value = state.apiKeys.openai;
  if (el.passcodeSettingsInput) {
    el.passcodeSettingsInput.value = state.passcode;
  }
  syncPasscodeUI();
  syncSettingsFieldsVisibility();
  el.settingsModal.classList.remove('hidden');
  el.providerSelect.focus();
}

function closeSettingsModal() {
  el.settingsModal?.classList.add('hidden');
}

function syncSettingsFieldsVisibility() {
  const val = el.providerSelect.value;
  el.geminiFields.classList.toggle('hidden', val !== 'gemini');
  el.openaiFields.classList.toggle('hidden', val !== 'openai');

  if (el.openaiBaseUrlHint) {
    el.openaiBaseUrlHint.textContent = state.serverConfig.isPublicDeployment
      ? '当前为公网托管环境：仅允许标准 https:// 接口地址（不支持本机 localhost 或内网 IP）。'
      : '支持标准 OpenAI 兼容接口（如 https://api.deepseek.com/v1 或本机 http://127.0.0.1:11434/v1）。';
  }

  if (val === 'gemini') {
    el.serverKeyHint.textContent = state.serverConfig.hasServerGeminiKey
      ? '服务端已检测到 GEMINI_API_KEY，下方 Key 可留空。'
      : '服务端未设置 GEMINI_API_KEY，请在下方填写或在服务端环境变量中配置。';
  } else if (val === 'openai') {
    el.serverKeyHint.textContent = state.serverConfig.hasServerOpenAiKey
      ? `服务端已检测到 OPENAI_API_KEY（仅用于默认地址 ${state.serverConfig.defaultOpenAiBaseUrl}）；更换自定义 Base URL 时请单独填写对应 Key。`
      : state.serverConfig.isPublicDeployment
        ? '公网环境下请填写标准 https:// 兼容接口地址与对应 Key。'
        : '若使用外部兼容接口请填写 Key（仅支持 https://）；本机 Ollama 等服务可留空。';
  } else {
    el.serverKeyHint.textContent = '离线演示模式内置了全库 40 位人物的短句模拟，开箱即用。';
  }
}

function openProfileModal(master) {
  if (el.profileModalAvatar) {
    el.profileModalAvatar.textContent = '';
    el.profileModalAvatar.style.setProperty('--master-accent', master.accentColor);
    el.profileModalAvatar.appendChild(
      createAvatarElement(master, { sizeClass: 'avatar-lg', sizePx: 52, eager: true }),
    );
  }
  el.profileModalTitle.textContent = master.name;
  el.profileModalMeta.textContent = `${master.englishName} (${master.years}) · ${master.school}`;
  el.profileModalBody.textContent = '';

  if (master.livingAuthor) {
    const badge = document.createElement('div');
    badge.className = 'living-badge';
    badge.textContent = '在世作家 · 基于公开作品风格的 AI 模拟对话（非本人发言）';
    el.profileModalBody.appendChild(badge);
  }

  const tagline = document.createElement('p');
  tagline.style.margin = '0';
  tagline.textContent = master.tagline;
  el.profileModalBody.appendChild(tagline);

  if (Array.isArray(master.notableWorks) && master.notableWorks.length > 0) {
    const worksTitle = document.createElement('div');
    worksTitle.className = 'muted-meta';
    worksTitle.textContent = '代表作品';
    el.profileModalBody.appendChild(worksTitle);

    const worksRow = document.createElement('div');
    worksRow.className = 'profile-tags';
    for (const w of master.notableWorks) {
      const tag = document.createElement('span');
      tag.className = 'profile-tag';
      tag.textContent = w;
      worksRow.appendChild(tag);
    }
    el.profileModalBody.appendChild(worksRow);
  }

  const conceptsTitle = document.createElement('div');
  conceptsTitle.className = 'muted-meta';
  conceptsTitle.textContent = '核心视角';
  el.profileModalBody.appendChild(conceptsTitle);

  const tags = document.createElement('div');
  tags.className = 'profile-tags';
  for (const c of master.coreConcepts) {
    const tag = document.createElement('span');
    tag.className = 'profile-tag';
    tag.textContent = c;
    tags.appendChild(tag);
  }
  el.profileModalBody.appendChild(tags);

  const qTitle = document.createElement('div');
  qTitle.className = 'muted-meta';
  qTitle.textContent = '常会追问';
  el.profileModalBody.appendChild(qTitle);

  const ul = document.createElement('ul');
  ul.className = 'profile-questions';
  for (const q of master.signatureQuestions) {
    const li = document.createElement('li');
    li.textContent = q;
    ul.appendChild(li);
  }
  el.profileModalBody.appendChild(ul);

  const credit = document.createElement('div');
  credit.className = 'profile-credit';
  if (master.avatarCredit) {
    const c = master.avatarCredit;
    credit.appendChild(
      document.createTextNode(
        `照片来源：${c.author}（${c.year}）· ${c.license} · ${c.modifications} · `,
      ),
    );
    try {
      const parsed = new URL(c.sourceUrl);
      if (parsed.protocol === 'https:') {
        const a = document.createElement('a');
        a.href = parsed.toString();
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = '查看原始页面';
        credit.appendChild(a);
      }
    } catch {
      // ignore invalid URL
    }
  } else {
    credit.textContent = '头像说明：暂无可核验的自由许可历史照片，当前使用极简徽章头像。';
  }
  el.profileModalBody.appendChild(credit);

  el.profileModal.classList.remove('hidden');
  el.closeProfileBtn.focus();
}

function closeProfileModal() {
  el.profileModal?.classList.add('hidden');
}

function openMobileDrawer() {
  closeMobileMoreMenu();
  el.sidebar?.classList.add('open');
  el.drawerBackdrop?.classList.remove('hidden');
  el.menuToggleBtn?.setAttribute('aria-expanded', 'true');
}

function closeMobileDrawer() {
  el.sidebar?.classList.remove('open');
  el.drawerBackdrop?.classList.add('hidden');
  el.menuToggleBtn?.setAttribute('aria-expanded', 'false');
}

function openMobileMoreMenu() {
  state.mobileMoreOpen = true;
  el.topbarControls?.classList.add('mobile-popover-open');
  el.mobileMoreBtn?.setAttribute('aria-expanded', 'true');
}

function closeMobileMoreMenu() {
  if (!state.mobileMoreOpen) return;
  state.mobileMoreOpen = false;
  el.topbarControls?.classList.remove('mobile-popover-open');
  el.mobileMoreBtn?.setAttribute('aria-expanded', 'false');
}

function bindEvents() {
  el.seatedTriggerBtn?.addEventListener('click', openRosterModal);
  el.closeRosterBtn?.addEventListener('click', closeRosterModal);
  el.doneRosterBtn?.addEventListener('click', closeRosterModal);
  el.resetRoomRosterBtn?.addEventListener('click', () => {
    const room = getCurrentRoom();
    if (!room) return;
    state.rosterLimitNotice = '';
    setCurrentRoomActiveIds(room.defaultMasterIds);
    persistPrefs();
    renderRosterModal();
    renderRoomList();
    renderTopbarSeated();
    renderWelcomeView();
    renderMentionBar();
    updateDebateBarVisibility();
  });

  el.rosterDomainTabs?.addEventListener('click', (e) => {
    const btn = e.target.closest('.domain-tab');
    if (!btn) return;
    state.rosterFilterDomain = btn.dataset.domain || 'all';
    renderRosterModal();
  });

  el.rosterSearchInput?.addEventListener('input', (e) => {
    state.rosterSearchQuery = e.target.value;
    renderRosterModal();
  });

  el.rosterModal?.addEventListener('click', (e) => {
    if (e.target === el.rosterModal) closeRosterModal();
  });

  el.mobileMoreBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (state.mobileMoreOpen) closeMobileMoreMenu();
    else openMobileMoreMenu();
  });

  document.addEventListener('click', (e) => {
    if (!state.mobileMoreOpen) return;
    if (el.topbarControls?.contains(e.target) || el.mobileMoreBtn?.contains(e.target)) return;
    closeMobileMoreMenu();
  });

  el.modeRoundtableBtn?.addEventListener('click', () => {
    state.mode = 'roundtable';
    persistPrefs();
    updateModeButtons();
    closeMobileMoreMenu();
  });

  el.modeParallelBtn?.addEventListener('click', () => {
    state.mode = 'parallel';
    persistPrefs();
    updateModeButtons();
    closeMobileMoreMenu();
  });

  el.themeAppleBtn?.addEventListener('click', () => {
    applyTheme('apple');
    persistPrefs();
  });

  el.themeViennaBtn?.addEventListener('click', () => {
    applyTheme('vienna');
    persistPrefs();
  });

  el.themeQuickToggleBtn?.addEventListener('click', () => {
    applyTheme(state.theme === 'apple' ? 'vienna' : 'apple');
    persistPrefs();
    closeMobileMoreMenu();
  });

  el.providerBadgeBtn?.addEventListener('click', () => {
    closeMobileMoreMenu();
    openSettingsModal();
  });
  el.closeSettingsBtn?.addEventListener('click', closeSettingsModal);
  el.cancelSettingsBtn?.addEventListener('click', closeSettingsModal);
  el.providerSelect?.addEventListener('change', syncSettingsFieldsVisibility);

  el.settingsForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    state.provider = el.providerSelect.value;
    state.providerExplicitlyChosen = true;
    const gemModel = el.geminiModelInput.value.trim();
    const oaiUrl = sanitizeClientBaseUrl(el.openaiBaseUrlInput.value.trim());
    const oaiModel = el.openaiModelInput.value.trim();

    state.geminiModel = gemModel === state.serverConfig.defaultGeminiModel ? '' : gemModel;
    state.openaiBaseUrl = oaiUrl === state.serverConfig.defaultOpenAiBaseUrl ? '' : oaiUrl;
    state.openaiModel = oaiModel === state.serverConfig.defaultOpenAiModel ? '' : oaiModel;
    state.apiKeys.gemini = el.geminiKeyInput.value.trim();
    state.apiKeys.openai = el.openaiKeyInput.value.trim();
    if (el.passcodeSettingsInput) {
      state.passcode = el.passcodeSettingsInput.value.trim();
    }
    persistPrefs();
    syncPasscodeUI();
    updateProviderBadge();
    closeSettingsModal();
  });

  el.passcodePillBtn?.addEventListener('click', () => {
    state.passcodeBarOpen = !state.passcodeBarOpen;
    syncPasscodeUI();
    if (state.passcodeBarOpen) {
      el.passcodeQuickInput?.focus();
    }
  });

  el.passcodeDoneBtn?.addEventListener('click', () => {
    state.passcodeBarOpen = false;
    syncPasscodeUI();
    el.messageInput?.focus();
  });

  el.passcodeQuickInput?.addEventListener('input', (e) => {
    state.passcode = e.target.value.trim();
    syncPasscodeUI();
  });

  el.passcodeQuickInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      state.passcodeBarOpen = false;
      syncPasscodeUI();
      el.messageInput?.focus();
    }
  });

  el.chatScroll?.addEventListener('scroll', () => {
    const near = isNearBottom();
    state.autoScrollLocked = near;
    el.scrollBottomBtn?.classList.toggle('hidden', near);
  });

  el.scrollBottomBtn?.addEventListener('click', () => {
    state.autoScrollLocked = true;
    scrollToBottom(true);
  });

  el.closeProfileBtn?.addEventListener('click', closeProfileModal);

  el.settingsModal?.addEventListener('click', (e) => {
    if (e.target === el.settingsModal) closeSettingsModal();
  });
  el.profileModal?.addEventListener('click', (e) => {
    if (e.target === el.profileModal) closeProfileModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      hideMentionPopover();
      closeMobileMoreMenu();
      closeProfileModal();
      closeSettingsModal();
      closeRosterModal();
      closeMobileDrawer();
    }
  });

  el.menuToggleBtn?.addEventListener('click', () => {
    if (el.sidebar.classList.contains('open')) {
      closeMobileDrawer();
    } else {
      openMobileDrawer();
    }
  });
  el.drawerBackdrop?.addEventListener('click', closeMobileDrawer);

  el.newSessionBtn?.addEventListener('click', () => {
    abortActiveStream();
    state.browserSafetyState = 'none';
    persistPrefs();
    const room = getCurrentRoom();
    const session = {
      id: createId(),
      roomId: state.currentRoomId,
      title: `新的${room?.name || '长桌对话'}`,
      updatedAt: Date.now(),
      items: [],
    };
    state.sessions.unshift(session);
    state.currentSessionId = session.id;
    persistSessions();
    renderRoomList();
    renderSessions();
    renderMessages();
    closeMobileDrawer();
    el.messageInput?.focus();
  });

  el.exportBtn?.addEventListener('click', () => {
    closeMobileMoreMenu();
    exportCurrentSessionMarkdown();
  });
  el.debateBtn?.addEventListener('click', triggerDebateRound);

  el.starterGrid?.addEventListener('click', (e) => {
    const btn = e.target.closest('.starter-chip');
    if (!btn) return;
    const prompt = btn.dataset.prompt;
    if (prompt) {
      sendUserMessage(prompt);
    }
  });

  el.chatForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    sendUserMessage(el.messageInput.value);
  });

  el.messageInput?.addEventListener('input', () => {
    autoResizeMessageInput();
    updateMentionAutocomplete();
  });
  el.messageInput?.addEventListener('blur', () => {
    setTimeout(hideMentionPopover, 120);
  });

  el.messageInput?.addEventListener('keydown', (e) => {
    if (state.mentionMatches.length > 0 && !el.mentionPopover?.classList.contains('hidden')) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        state.mentionSelectedIndex = (state.mentionSelectedIndex + 1) % state.mentionMatches.length;
        renderMentionPopover();
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        state.mentionSelectedIndex =
          (state.mentionSelectedIndex - 1 + state.mentionMatches.length) % state.mentionMatches.length;
        renderMentionPopover();
        return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.isComposing) {
        e.preventDefault();
        const picked = state.mentionMatches[state.mentionSelectedIndex];
        if (picked) applyMentionSelection(picked);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendUserMessage(el.messageInput.value);
    }
  });

  el.stopBtn?.addEventListener('click', () => {
    abortActiveStream();
  });
}

async function init() {
  loadLocalState();
  applyTheme(state.theme);
  bindEvents();

  const res = await fetch('/api/masters');
  const data = await res.json();
  state.masters = data.masters || [];
  state.rooms = data.rooms || [];
  state.serverConfig = data.config;

  if (!state.providerExplicitlyChosen) {
    if (state.serverConfig.hasServerGeminiKey) {
      state.provider = 'gemini';
    } else if (state.serverConfig.hasServerOpenAiKey) {
      state.provider = 'openai';
    }
  }

  if (!state.rooms.some((r) => r.id === state.currentRoomId)) {
    state.currentRoomId = state.rooms[0]?.id || 'psychology';
  }

  for (const room of state.rooms) {
    const saved = state.roomActiveMasterIds[room.id];
    const valid = Array.isArray(saved)
      ? saved.filter((id) => state.masters.some((m) => m.id === id))
      : [];
    state.roomActiveMasterIds[room.id] =
      valid.length > 0 ? valid.slice(0, MAX_SEATED_PER_ROOM) : [...room.defaultMasterIds];
  }
  state.activeMasterIds = getRoomActiveIds(state.currentRoomId);

  const sameRoomSessions = getSessionsForRoom(state.currentRoomId);
  if (!sameRoomSessions.some((s) => s.id === state.currentSessionId)) {
    state.currentSessionId = sameRoomSessions[0]?.id ?? null;
  }

  syncPasscodeUI();
  updateModeButtons();
  updateProviderBadge();
  renderRoomList();
  renderTopbarSeated();
  renderWelcomeView();
  renderMentionBar();
  renderSessions();
  renderMessages();
}

init().catch((err) => {
  console.error('初始化失败:', err);
});
