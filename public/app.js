const STORAGE_SESSIONS_KEY = 'psych_masters_sessions_v1';
const STORAGE_PREFS_KEY = 'psych_masters_prefs_v1';
const MAX_SESSIONS = 30;
const MAX_HISTORY_FOR_API = 16;
const MAX_HISTORY_ITEM_CHARS = 1500;
const MAX_HISTORY_BYTES = 48_000;

const CLIENT_BENIGN_SLANG =
  /(?:笑死|累死|气死|饿死|困死|急死|忙死|烦死|吓死|热死|冷死|酸死|甜死|愁死|焦虑死|无聊死|社死)/g;

const CLIENT_CRISIS_PATTERNS = [
  /(?:我想|我要|好想|真想|打算|准备|决定|干脆|不如|宁愿).{0,6}(?:去死|死掉|死了|自杀|轻生|结束生命|结束自己的生命|一死了之|跳楼|割腕|上吊|吞药|烧炭|离开这个世界)/i,
  /(?:我想死|好想死|真想死|想去死|一死了之)/i,
  /(?:不想再?活|活不下去了|没有活下去|活着没意思|活着没意义|告别这个世界|不如死了算了)/i,
  /(?:自杀|轻生|自残|割自己|伤害自己|吞大量安眠药)/i,
  /\b(?:kill\s+myself|commit\s+suicide|suicid(?:e|al)|end\s+my\s+life|take\s+my\s+own\s+life|want\s+to\s+die|wanna\s+die|wish\s+i\s+were\s+dead|better\s+off\s+dead|don'?t\s+want\s+to\s+live|do\s+not\s+want\s+to\s+live|no\s+reason\s+to\s+live|self[- ]?harm|hurt\s+myself)\b/i,
];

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

function detectClientCrisis(text) {
  const normalized = String(text ?? '').trim();
  if (!normalized) return false;
  const cleaned = normalized.replace(CLIENT_BENIGN_SLANG, '');
  return CLIENT_CRISIS_PATTERNS.some((pattern) => pattern.test(cleaned));
}

function buildClientCrisisItem(isFollowUp) {
  const lead = isFollowUp
    ? '当前会话仍处于安全暂停状态。为了你的安全，我将继续暂停心理学大师的角色扮演，不围绕轻生或自伤念头展开理论探讨。'
    : '我注意到你刚刚提到了可能涉及伤害自己或不想继续活下去的念头。在这个时刻，我暂停心理学大师的角色扮演，先认真地陪伴并提醒你：你的生命和安全比任何理论讨论都重要。';
  return {
    role: 'crisis',
    content: [
      lead,
      '',
      '如果你此刻感到非常痛苦、孤独或快要撑不住了，请立刻联系身边的亲友，或拨打下方免费、保密的专业心理危机援助热线；如果已有紧迫危险，请直接拨打当地急救电话（中国大陆 120 / 韩国与台湾 119 / 香港 999 / 北美 911）或前往最近的医院急诊。',
      '',
      '你不必一个人硬扛这一刻，专业的人愿意现在就听你说。若之后你已处于安全状态并希望回到日常思想讨论，请点击左侧「+ 新对话」开启新的沙龙。',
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
  masters: [],
  serverConfig: {
    hasServerGeminiKey: false,
    hasServerOpenAiKey: false,
    defaultGeminiModel: 'gemini-3.5-flash-lite',
    defaultOpenAiModel: 'gpt-4o-mini',
    defaultOpenAiBaseUrl: 'https://api.openai.com/v1',
    requiresPasscode: false,
    isPublicDeployment: false,
    disclaimer: '',
  },
  activeMasterIds: ['freud', 'jung', 'adler'],
  mode: 'roundtable',
  provider: 'demo',
  providerExplicitlyChosen: false,
  // Empty string means "use server default from /api/masters"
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
  isStreaming: false,
  abortController: null,
};

const el = {
  menuToggleBtn: document.getElementById('menuToggleBtn'),
  sidebar: document.getElementById('sidebar'),
  drawerBackdrop: document.getElementById('drawerBackdrop'),
  modeRoundtableBtn: document.getElementById('modeRoundtableBtn'),
  modeParallelBtn: document.getElementById('modeParallelBtn'),
  providerBadgeBtn: document.getElementById('providerBadgeBtn'),
  providerBadgeLabel: document.getElementById('providerBadgeLabel'),
  exportBtn: document.getElementById('exportBtn'),
  activeCountLabel: document.getElementById('activeCountLabel'),
  masterRoster: document.getElementById('masterRoster'),
  newSessionBtn: document.getElementById('newSessionBtn'),
  sessionList: document.getElementById('sessionList'),
  disclaimerText: document.getElementById('disclaimerText'),
  chatScroll: document.getElementById('chatScroll'),
  welcomeView: document.getElementById('welcomeView'),
  starterGrid: document.getElementById('starterGrid'),
  messageList: document.getElementById('messageList'),
  debateBar: document.getElementById('debateBar'),
  debateBtn: document.getElementById('debateBtn'),
  passcodeBar: document.getElementById('passcodeBar'),
  passcodeQuickInput: document.getElementById('passcodeQuickInput'),
  passcodeStatus: document.getElementById('passcodeStatus'),
  mentionBar: document.getElementById('mentionBar'),
  chatForm: document.getElementById('chatForm'),
  messageInput: document.getElementById('messageInput'),
  sendBtn: document.getElementById('sendBtn'),
  stopBtn: document.getElementById('stopBtn'),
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

function getCurrentSession() {
  return state.sessions.find((s) => s.id === state.currentSessionId) ?? null;
}

function normalizeAndCapSessions() {
  state.sessions.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  if (state.sessions.length > MAX_SESSIONS) {
    state.sessions = state.sessions.slice(0, MAX_SESSIONS);
  }
  if (state.currentSessionId && !state.sessions.some((s) => s.id === state.currentSessionId)) {
    state.currentSessionId = state.sessions[0]?.id ?? null;
  }
}

function touchSession(session) {
  session.updatedAt = Date.now();
  normalizeAndCapSessions();
  persistSessions();
}

function ensureSession() {
  let session = getCurrentSession();
  if (!session) {
    session = {
      id: createId(),
      title: '新的心理沙龙',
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
      if (Array.isArray(prefs.activeMasterIds) && prefs.activeMasterIds.length > 0) {
        state.activeMasterIds = prefs.activeMasterIds;
      }
      if (prefs.mode === 'roundtable' || prefs.mode === 'parallel') {
        state.mode = prefs.mode;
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
        state.currentSessionId = state.sessions[0]?.id ?? null;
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
        activeMasterIds: state.activeMasterIds,
        mode: state.mode,
        provider: state.provider,
        geminiModel: state.geminiModel,
        openaiModel: state.openaiModel,
        openaiBaseUrl: sanitizeClientBaseUrl(state.openaiBaseUrl),
      }),
    );
  } catch {
    // ignore quota errors for small prefs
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
    // Try pruning older non-current sessions to fit within browser storage quota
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
        createTransientErrorElement('提示：浏览器本地存储空间已满，较新内容暂未能持久化，建议先点击右上角「导出」备份 Markdown。'),
      );
    }
    return false;
  }
}

/**
 * Safely renders plain text paragraphs and **bold** spans without innerHTML.
 */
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

function scrollToBottom() {
  el.chatScroll.scrollTop = el.chatScroll.scrollHeight;
}

function updateModeButtons() {
  const isRoundtable = state.mode === 'roundtable';
  el.modeRoundtableBtn.classList.toggle('active', isRoundtable);
  el.modeRoundtableBtn.setAttribute('aria-pressed', String(isRoundtable));
  el.modeParallelBtn.classList.toggle('active', !isRoundtable);
  el.modeParallelBtn.setAttribute('aria-pressed', String(!isRoundtable));
}

function updateProviderBadge() {
  const dot = el.providerBadgeBtn.querySelector('.status-dot');
  if (state.provider === 'demo') {
    el.providerBadgeLabel.textContent = '离线演示';
    dot?.classList.remove('live');
  } else if (state.provider === 'gemini') {
    el.providerBadgeLabel.textContent = `Gemini · ${getEffectiveGeminiModel()}`;
    dot?.classList.add('live');
  } else {
    el.providerBadgeLabel.textContent = `OpenAI · ${getEffectiveOpenAiModel()}`;
    dot?.classList.add('live');
  }
}

function renderRoster() {
  el.masterRoster.textContent = '';
  el.activeCountLabel.textContent = `已选 ${state.activeMasterIds.length}/${state.masters.length}`;

  for (const master of state.masters) {
    const isActive = state.activeMasterIds.includes(master.id);
    const card = document.createElement('div');
    card.className = `master-card${isActive ? ' active' : ''}`;
    card.style.setProperty('--master-accent', master.accentColor);

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'master-toggle-area';
    toggleBtn.setAttribute('aria-pressed', String(isActive));
    toggleBtn.setAttribute('aria-label', `${isActive ? '移出' : '邀请'}${master.name}`);

    const avatar = document.createElement('span');
    avatar.className = 'avatar';
    avatar.textContent = master.monogram;

    const meta = document.createElement('div');
    meta.className = 'master-meta';

    const nameRow = document.createElement('div');
    nameRow.className = 'master-name-row';
    const nameEl = document.createElement('span');
    nameEl.className = 'master-name';
    nameEl.textContent = master.shortName;
    nameRow.appendChild(nameEl);

    const schoolEl = document.createElement('div');
    schoolEl.className = 'master-school';
    schoolEl.textContent = master.school;

    meta.appendChild(nameRow);
    meta.appendChild(schoolEl);

    const check = document.createElement('span');
    check.className = 'master-check';
    check.setAttribute('aria-hidden', 'true');
    check.textContent = isActive ? '✓' : '';

    toggleBtn.appendChild(avatar);
    toggleBtn.appendChild(meta);
    toggleBtn.appendChild(check);

    toggleBtn.addEventListener('click', () => {
      if (state.isStreaming) return;
      if (isActive) {
        if (state.activeMasterIds.length <= 1) return;
        state.activeMasterIds = state.activeMasterIds.filter((id) => id !== master.id);
      } else {
        state.activeMasterIds = [...state.activeMasterIds, master.id];
      }
      persistPrefs();
      renderRoster();
      updateDebateBarVisibility();
    });

    const infoBtn = document.createElement('button');
    infoBtn.type = 'button';
    infoBtn.className = 'master-info-btn';
    infoBtn.textContent = 'ⓘ';
    infoBtn.title = `查看 ${master.shortName} 的核心思想`;
    infoBtn.setAttribute('aria-label', `查看 ${master.name} 介绍`);
    infoBtn.addEventListener('click', () => openProfileModal(master));

    card.appendChild(toggleBtn);
    card.appendChild(infoBtn);
    el.masterRoster.appendChild(card);
  }
}

function renderMentionBar() {
  el.mentionBar.textContent = '';
  const label = document.createElement('span');
  label.className = 'mention-label';
  label.textContent = '快捷点名：';
  el.mentionBar.appendChild(label);

  for (const master of state.masters) {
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
}

function renderSessions() {
  el.sessionList.textContent = '';
  if (state.sessions.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'section-hint';
    empty.textContent = '暂无历史记录';
    el.sessionList.appendChild(empty);
    return;
  }

  for (const session of state.sessions) {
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
    metaSpan.textContent = `${session.items.length} 条记录`;
    selectBtn.appendChild(titleSpan);
    selectBtn.appendChild(metaSpan);
    selectBtn.addEventListener('click', () => {
      if (state.isStreaming) return;
      state.currentSessionId = session.id;
      renderSessions();
      renderMessages();
      closeMobileDrawer();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'session-delete-btn';
    delBtn.textContent = '✕';
    delBtn.title = '删除此会话';
    delBtn.setAttribute('aria-label', `删除会话 ${session.title}`);
    delBtn.addEventListener('click', () => {
      if (state.isStreaming) return;
      state.sessions = state.sessions.filter((s) => s.id !== session.id);
      if (state.currentSessionId === session.id) {
        state.currentSessionId = state.sessions[0]?.id ?? null;
      }
      persistSessions();
      renderSessions();
      renderMessages();
    });

    row.appendChild(selectBtn);
    row.appendChild(delBtn);
    el.sessionList.appendChild(row);
  }
}

function createMasterCardElement(turn) {
  const card = document.createElement('article');
  card.className = 'msg-master-card';
  card.style.setProperty('--master-accent', turn.accentColor || '#c9a66b');

  const header = document.createElement('div');
  header.className = 'msg-master-header';

  const identity = document.createElement('div');
  identity.className = 'msg-master-identity';

  const avatar = document.createElement('span');
  avatar.className = 'avatar';
  avatar.textContent = turn.monogram || 'Ψ';

  const name = document.createElement('span');
  name.className = 'msg-master-name';
  name.textContent = turn.masterName;

  const badge = document.createElement('span');
  badge.className = 'msg-school-badge';
  badge.textContent = turn.school;

  identity.appendChild(avatar);
  identity.appendChild(name);
  identity.appendChild(badge);
  header.appendChild(identity);

  if (Array.isArray(turn.respondingTo) && turn.respondingTo.length > 0) {
    const tag = document.createElement('span');
    tag.className = 'msg-crosstalk-tag';
    tag.textContent = `回应 ${turn.respondingTo.join(' · ')}`;
    header.appendChild(tag);
  }

  const body = document.createElement('div');
  body.className = 'msg-master-body';
  renderSafeParagraphs(body, turn.content);

  card.appendChild(header);
  card.appendChild(body);
  return card;
}

function createSpeakingPlaceholder(masterId, shortName) {
  const master = state.masters.find((m) => m.id === masterId);
  const card = document.createElement('article');
  card.className = 'msg-master-card speaking';
  card.dataset.speakingId = masterId;
  card.style.setProperty('--master-accent', master?.accentColor || '#c9a66b');

  const header = document.createElement('div');
  header.className = 'msg-master-header';

  const identity = document.createElement('div');
  identity.className = 'msg-master-identity';

  const avatar = document.createElement('span');
  avatar.className = 'avatar';
  avatar.textContent = master?.monogram || 'Ψ';

  const name = document.createElement('span');
  name.className = 'msg-master-name';
  name.textContent = master?.name || shortName;

  identity.appendChild(avatar);
  identity.appendChild(name);
  header.appendChild(identity);

  const dots = document.createElement('div');
  dots.className = 'typing-dots';
  dots.appendChild(document.createTextNode(`${shortName} 正在思索并组织回应`));
  for (let i = 0; i < 3; i += 1) {
    dots.appendChild(document.createElement('span'));
  }

  card.appendChild(header);
  card.appendChild(dots);
  return card;
}

function createTransientErrorElement(message) {
  const box = document.createElement('div');
  box.className = 'transient-notice';
  box.setAttribute('role', 'status');
  box.textContent = message;
  return box;
}

function createCrisisElement(item) {
  const card = document.createElement('section');
  card.className = 'crisis-card';

  const title = document.createElement('h3');
  title.className = 'crisis-title';
  title.textContent = '暂停角色扮演 · 心理危机支持信息';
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

function updateDebateBarVisibility() {
  const session = getCurrentSession();
  const isCrisisPaused = Boolean(session && session.items.some((i) => i.role === 'crisis'));
  const hasMasterReplies = Boolean(session && session.items.some((i) => i.role === 'master'));
  const hasEnoughMasters = state.activeMasterIds.length >= 2;
  const shouldShow = !isCrisisPaused && hasMasterReplies && hasEnoughMasters;
  el.debateBar.classList.toggle('hidden', !shouldShow);
  el.debateBtn.disabled = state.isStreaming || !shouldShow;
}

function renderMessages() {
  const session = getCurrentSession();
  el.messageList.textContent = '';

  if (!session || session.items.length === 0) {
    el.welcomeView.classList.remove('hidden');
    updateDebateBarVisibility();
    return;
  }

  el.welcomeView.classList.add('hidden');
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
      el.messageList.appendChild(createCrisisElement(item));
    } else if (item.role === 'master') {
      el.messageList.appendChild(createMasterCardElement(item));
    }
  }

  updateDebateBarVisibility();
  scrollToBottom();
}

function setStreamingUI(streaming) {
  state.isStreaming = streaming;
  el.sendBtn.disabled = streaming;
  el.stopBtn.classList.toggle('hidden', !streaming);
  updateDebateBarVisibility();
}

function syncPasscodeUI() {
  const required = Boolean(state.serverConfig.requiresPasscode);
  el.passcodeBar?.classList.toggle('hidden', !required);
  el.passcodeFieldGroup?.classList.toggle('hidden', !required);
  if (el.passcodeQuickInput && el.passcodeQuickInput.value !== state.passcode) {
    el.passcodeQuickInput.value = state.passcode;
  }
  if (el.passcodeStatus) {
    el.passcodeStatus.textContent = state.passcode.trim() ? '已填写（仅存内存）' : '未填写';
  }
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

/**
 * Bounds history by both item count and UTF-8 byte length so escaped/multibyte sessions
 * never breach the server 100 KiB limit, while always preserving any prior crisis pause marker.
 */
function extractHistoryForApi(session) {
  const hasCrisis = session.items.some((i) => i.role === 'crisis');
  const recent = session.items
    .filter((i) => i.role === 'user' || i.role === 'master' || i.role === 'crisis')
    .slice(-MAX_HISTORY_FOR_API)
    .map((i) => ({
      role: i.role,
      masterId: i.masterId,
      masterName: i.shortName || i.masterName,
      content: String(i.content ?? '').slice(0, MAX_HISTORY_ITEM_CHARS),
    }));

  if (hasCrisis && !recent.some((i) => i.role === 'crisis')) {
    recent.unshift({ role: 'crisis', content: '危机安全暂停' });
  }

  const encoder = new TextEncoder();
  while (recent.length > 1 && encoder.encode(JSON.stringify(recent)).length > MAX_HISTORY_BYTES) {
    const dropIdx = recent.findIndex((item) => item.role !== 'crisis');
    if (dropIdx === -1) break;
    recent.splice(dropIdx, 1);
  }

  return recent;
}

async function consumeNdjsonStream(response, session) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('浏览器不支持流式读取响应。');

  const decoder = new TextDecoder();
  let buffer = '';
  const speakingNodes = new Map();

  const processLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const event = JSON.parse(trimmed);

    if (event.type === 'meta') {
      if (event.isDebate) {
        const divider = { role: 'divider', content: '圆桌交锋 · 大师互相回应' };
        session.items.push(divider);
        const divEl = document.createElement('div');
        divEl.className = 'round-divider';
        divEl.textContent = divider.content;
        el.messageList.appendChild(divEl);
      } else if (Array.isArray(event.mentionedMasters) && event.mentionedMasters.length > 0) {
        const names = event.mentionedMasters
          .map((id) => state.masters.find((m) => m.id === id)?.shortName || id)
          .join('、');
        const divider = { role: 'divider', content: `已点名邀请 ${names} 发言` };
        session.items.push(divider);
        const divEl = document.createElement('div');
        divEl.className = 'round-divider';
        divEl.textContent = divider.content;
        el.messageList.appendChild(divEl);
      }
      scrollToBottom();
    } else if (event.type === 'speaker_start') {
      const placeholder = createSpeakingPlaceholder(event.masterId, event.shortName);
      speakingNodes.set(event.masterId, placeholder);
      el.messageList.appendChild(placeholder);
      scrollToBottom();
    } else if (event.type === 'speaker_done') {
      const turn = event.turn;
      const item = { role: 'master', ...turn };
      session.items.push(item);
      touchSession(session);

      const card = createMasterCardElement(item);
      const placeholder = speakingNodes.get(turn.masterId);
      if (placeholder && placeholder.parentNode) {
        placeholder.replaceWith(card);
        speakingNodes.delete(turn.masterId);
      } else {
        el.messageList.appendChild(card);
      }
      renderSessions();
      scrollToBottom();
    } else if (event.type === 'crisis') {
      const item = { role: 'crisis', content: event.content, resources: event.resources };
      session.items.push(item);
      touchSession(session);
      el.messageList.appendChild(createCrisisElement(item));
      renderSessions();
      updateDebateBarVisibility();
      scrollToBottom();
    } else if (event.type === 'error') {
      // Transient UI notice only — never persisted into localStorage or Markdown export
      const noticeEl = createTransientErrorElement(`连接提示：${event.message}`);
      const placeholder = event.masterId ? speakingNodes.get(event.masterId) : null;
      if (placeholder && placeholder.parentNode) {
        placeholder.replaceWith(noticeEl);
        speakingNodes.delete(event.masterId);
      } else {
        el.messageList.appendChild(noticeEl);
      }
      scrollToBottom();
    }
  };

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
    for (const node of speakingNodes.values()) {
      node.remove();
    }
    speakingNodes.clear();
  }
}

async function sendUserMessage(rawText) {
  const message = rawText.trim();
  if (!message || state.isStreaming) return;

  const session = ensureSession();
  const historyBeforeSend = extractHistoryForApi(session);

  if (session.items.length === 0) {
    session.title = message.replace(/@[^\s]+/g, '').trim().slice(0, 18) || '心理沙龙对话';
  }
  const alreadyPausedForCrisis = session.items.some((i) => i.role === 'crisis');
  const isDirectCrisis = detectClientCrisis(message);

  session.lastTopic = message;
  session.debateCount = 0;
  session.items.push({ role: 'user', content: message });
  touchSession(session);

  el.messageInput.value = '';
  renderSessions();
  renderMessages();

  // Safety-first: never let 401 passcode gate, 429 rate limit, or network failure block crisis support
  if (isDirectCrisis || alreadyPausedForCrisis) {
    const crisisItem = buildClientCrisisItem(!isDirectCrisis);
    session.items.push(crisisItem);
    touchSession(session);
    renderSessions();
    renderMessages();
    return;
  }

  const controller = new AbortController();
  state.abortController = controller;
  setStreamingUI(true);

  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: buildRequestHeaders(),
      signal: controller.signal,
      body: JSON.stringify({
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
        syncPasscodeUI();
        el.passcodeQuickInput?.focus();
      }
      throw new Error(errData.error || `请求失败（HTTP ${response.status}）`);
    }

    await consumeNdjsonStream(response, session);
  } catch (err) {
    if (err.name !== 'AbortError') {
      el.messageList.appendChild(createTransientErrorElement(`连接提示：${err.message}`));
      scrollToBottom();
    }
  } finally {
    state.abortController = null;
    setStreamingUI(false);
  }
}

async function triggerDebateRound() {
  if (state.isStreaming) return;
  const session = getCurrentSession();
  if (!session || session.items.length === 0 || state.activeMasterIds.length < 2) return;

  const currentDebateRound = Number.isInteger(session.debateCount) ? session.debateCount : 0;
  const fallbackTopic = [...session.items].reverse().find((i) => i.role === 'user')?.content || '';
  const debateTopic = session.lastTopic || fallbackTopic;

  const controller = new AbortController();
  state.abortController = controller;
  setStreamingUI(true);

  try {
    const response = await fetch('/api/debate', {
      method: 'POST',
      headers: buildRequestHeaders(),
      signal: controller.signal,
      body: JSON.stringify({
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
        syncPasscodeUI();
        el.passcodeQuickInput?.focus();
      }
      throw new Error(errData.error || `请求失败（HTTP ${response.status}）`);
    }

    await consumeNdjsonStream(response, session);
    session.debateCount = currentDebateRound + 1;
    touchSession(session);
  } catch (err) {
    if (err.name !== 'AbortError') {
      el.messageList.appendChild(createTransientErrorElement(`交锋提示：${err.message}`));
      scrollToBottom();
    }
  } finally {
    state.abortController = null;
    setStreamingUI(false);
  }
}

function exportCurrentSessionMarkdown() {
  const session = getCurrentSession();
  if (!session || session.items.length === 0) {
    return;
  }
  const lines = [
    `# 维也纳圆桌 · ${session.title}`,
    '',
    `> ${state.serverConfig.disclaimer}`,
    '',
  ];
  for (const item of session.items) {
    if (item.role === 'user') {
      lines.push(`## 我\n\n${item.content}\n`);
    } else if (item.role === 'master') {
      const extra = item.respondingTo?.length ? `（回应：${item.respondingTo.join('、')}）` : '';
      lines.push(`### ${item.masterName} · ${item.school}${extra}\n\n${item.content}\n`);
    } else if (item.role === 'divider') {
      lines.push(`---\n*${item.content}*\n`);
    } else if (item.role === 'crisis') {
      const quoted = String(item.content ?? '')
        .split('\n')
        .map((line) => (line ? `> ${line}` : '>'))
        .join('\n');
      lines.push(`> **心理危机支持提示**\n>\n${quoted}\n`);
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
  a.download = `psych-roundtable-${session.id}.md`;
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
  el.settingsModal.classList.add('hidden');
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
    el.serverKeyHint.textContent = '离线演示模式内置了 5 位大师针对常见议题的多视角模拟与圆桌交锋，开箱即用。';
  }
}

function openProfileModal(master) {
  el.profileModalTitle.textContent = master.name;
  el.profileModalMeta.textContent = `${master.englishName} (${master.years}) · ${master.school}`;
  el.profileModalBody.textContent = '';

  const tagline = document.createElement('p');
  tagline.style.margin = '0';
  tagline.textContent = master.tagline;
  el.profileModalBody.appendChild(tagline);

  const conceptsTitle = document.createElement('div');
  conceptsTitle.className = 'muted-meta';
  conceptsTitle.textContent = '核心概念';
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
  qTitle.textContent = '标志性追问';
  el.profileModalBody.appendChild(qTitle);

  const ul = document.createElement('ul');
  ul.className = 'profile-questions';
  for (const q of master.signatureQuestions) {
    const li = document.createElement('li');
    li.textContent = q;
    ul.appendChild(li);
  }
  el.profileModalBody.appendChild(ul);

  el.profileModal.classList.remove('hidden');
  el.closeProfileBtn.focus();
}

function closeProfileModal() {
  el.profileModal.classList.add('hidden');
}

function openMobileDrawer() {
  el.sidebar.classList.add('open');
  el.drawerBackdrop.classList.remove('hidden');
  el.menuToggleBtn.setAttribute('aria-expanded', 'true');
}

function closeMobileDrawer() {
  el.sidebar.classList.remove('open');
  el.drawerBackdrop.classList.add('hidden');
  el.menuToggleBtn.setAttribute('aria-expanded', 'false');
}

function bindEvents() {
  el.modeRoundtableBtn.addEventListener('click', () => {
    state.mode = 'roundtable';
    persistPrefs();
    updateModeButtons();
  });

  el.modeParallelBtn.addEventListener('click', () => {
    state.mode = 'parallel';
    persistPrefs();
    updateModeButtons();
  });

  el.providerBadgeBtn.addEventListener('click', openSettingsModal);
  el.closeSettingsBtn.addEventListener('click', closeSettingsModal);
  el.cancelSettingsBtn.addEventListener('click', closeSettingsModal);
  el.providerSelect.addEventListener('change', syncSettingsFieldsVisibility);

  el.settingsForm.addEventListener('submit', (e) => {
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

  el.passcodeQuickInput?.addEventListener('input', (e) => {
    state.passcode = e.target.value.trim();
    if (el.passcodeStatus) {
      el.passcodeStatus.textContent = state.passcode ? '已填写（仅存内存）' : '未填写';
    }
  });

  el.closeProfileBtn.addEventListener('click', closeProfileModal);

  el.settingsModal.addEventListener('click', (e) => {
    if (e.target === el.settingsModal) closeSettingsModal();
  });
  el.profileModal.addEventListener('click', (e) => {
    if (e.target === el.profileModal) closeProfileModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeSettingsModal();
      closeProfileModal();
      closeMobileDrawer();
    }
  });

  el.menuToggleBtn.addEventListener('click', () => {
    if (el.sidebar.classList.contains('open')) {
      closeMobileDrawer();
    } else {
      openMobileDrawer();
    }
  });
  el.drawerBackdrop.addEventListener('click', closeMobileDrawer);

  el.newSessionBtn.addEventListener('click', () => {
    if (state.isStreaming) return;
    const session = {
      id: createId(),
      title: '新的心理沙龙',
      updatedAt: Date.now(),
      items: [],
    };
    state.sessions.unshift(session);
    state.currentSessionId = session.id;
    persistSessions();
    renderSessions();
    renderMessages();
    closeMobileDrawer();
    el.messageInput.focus();
  });

  el.exportBtn.addEventListener('click', exportCurrentSessionMarkdown);
  el.debateBtn.addEventListener('click', triggerDebateRound);

  el.starterGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('.starter-card');
    if (!btn) return;
    const prompt = btn.dataset.prompt;
    if (prompt) {
      sendUserMessage(prompt);
    }
  });

  el.chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    sendUserMessage(el.messageInput.value);
  });

  el.messageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendUserMessage(el.messageInput.value);
    }
  });

  el.stopBtn.addEventListener('click', () => {
    state.abortController?.abort();
  });
}

async function init() {
  loadLocalState();
  bindEvents();

  const res = await fetch('/api/masters');
  const data = await res.json();
  state.masters = data.masters;
  state.serverConfig = data.config;

  // Auto-select live provider on fresh sessions when the server has an API key configured
  if (!state.providerExplicitlyChosen) {
    if (state.serverConfig.hasServerGeminiKey) {
      state.provider = 'gemini';
    } else if (state.serverConfig.hasServerOpenAiKey) {
      state.provider = 'openai';
    }
  }

  const validIds = state.activeMasterIds.filter((id) => state.masters.some((m) => m.id === id));
  if (validIds.length === 0) {
    state.activeMasterIds = state.masters.filter((m) => m.defaultActive).map((m) => m.id);
  } else {
    state.activeMasterIds = validIds;
  }

  el.disclaimerText.textContent = state.serverConfig.disclaimer;

  syncPasscodeUI();
  updateModeButtons();
  updateProviderBadge();
  renderRoster();
  renderMentionBar();
  renderSessions();
  renderMessages();
}

init().catch((err) => {
  console.error('初始化失败:', err);
});
