import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { monitorDbSync } from './dbMonitor.js';
import type {
  ChatMode,
  DomainId,
  HistoryItem,
  MasterId,
  MasterProfile,
  PinnedQuoteInput,
  RoomId,
  RoomProfile,
  SalonProfile,
  SpeakerRoleTag,
  TargetTurnRef,
  ThinkingTier,
} from './types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveDataFile(filename: string): string {
  const candidates = [
    path.resolve(__dirname, '..', 'data', filename),
    path.resolve(process.cwd(), 'data', filename),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return candidates[0]!;
}

let cachedMasters: MasterProfile[] | null = null;
let cachedRooms: RoomProfile[] | null = null;
let cachedSalons: SalonProfile[] | null = null;

/**
 * Curated reasoning signatures ("判断路径卡") for flagship pairings so readers can
 * tell speakers apart by what evidence they look for, what premise they question,
 * and what condition would make them revise a judgment — even with names hidden.
 */
const REASONING_LENSES: Partial<Record<MasterId, string>> = {
  freud:
    '先听话里的重复、迟疑和自我矛盾；常质疑“我只是懒/理性选择”这种表面解释；若对方真正说出被压住的欲望或恐惧，就不再追挖防御。',
  jung:
    '先看被排斥在“体面自我”之外的那一面和反复出现的意象；常质疑把冲突简单归结为病态或单一因果；若对方开始接纳对立面共存，则转向整合而非对抗。',
  adler:
    '先看一个习惯眼下究竟替当事人避开了什么风险或评价；常质疑把一切推给过去或性格定型；一旦对方明确了能自己负责的一小步行动，便不再纠缠原因。',
  horney:
    '先听话里隐含的“我应该”和为了换安全感而讨好/退缩的策略；常质疑把自我苛责当成高标准；若对方分辨出真实愿望与迎合焦虑，判断便转向自主边界。',
  rogers:
    '先辨认当事人此刻真实感受到却没被允许表达的情绪；常质疑居高临下的评判与急于给答案；当对方不再替别人解释自己、能如实承认感受时，就守住这份坦诚。',
  frankl:
    '先问在无法改写的限制里还剩哪一小块可选择的态度与具体责任；常质疑把痛苦等同于无意义；若对方已经把责任落到具体的人或事上，便肯定行动本身。',
  winnicott:
    '先分辨哪部分是顺应环境长出的“假自体”，哪部分是还活着但怕受伤的真实冲动；常质疑要求人立刻独立坚强；若环境已有足够安全的承托，则鼓励真实尝试。',
  fromm:
    '先看人是否在用消费、头衔或依附逃避自由带来的孤独；常质疑把占有与交换误认作爱；若关系建立在彼此完整独立之上，就承认其生命力。',
  nietzsche:
    '先追问“这把尺子究竟是谁定下来的、对谁有利”；常质疑以“体面/稳妥/道德”包装的怯懦；若某条准则确实是当事人清醒创造并愿承担代价的，便予以尊重。',
  sartre:
    '先拆开“身不由己/没办法”里偷偷保留的选择空间；常质疑用角色或环境替自己免责的自欺；当人坦然认领选择及其后果，便不再追逼借口。',
  camus:
    '先直视生活缺乏预设终极保证的荒诞事实，不拿宏大安慰糊弄；常质疑为了逃避无意义而跳进虚幻信仰或绝望；若人清醒看见限制仍照常认真活，便站在一起。',
  zhuangzi:
    '先看当事人是不是被单一成败标准绑死了视野；常质疑非黑即白的有用/无用之分；一旦紧绷松开、回到自然节律，便点到为止。',
  wang_yangming:
    '先看“懂了却做不到”是不是其实还没在具体事上真切体认；常质疑脱离日常处境的空谈；若人在眼前小事上已做到念头与行动一致，便认作真知。',
  tolstoy:
    '先对照外在体面与内心良知之间的裂口；常质疑用社会惯性掩盖真实空虚；当人愿意对身边具体的人交付诚实，便见出真实生活。',
  dostoevsky:
    '先看见人心里高贵与卑微、渴望被爱又偏要自伤的剧烈拉扯；常质疑扁平的理性算计；当人不再用冷嘲保护自尊而敢面对真实脆弱时，判断便转向怜悯。',
  kafka:
    '先留意那些没人明说却让人步步紧缩的无形规则与评判视线；常质疑“只要足够努力就能自证清白”的假设；看清荒诞结构本身，而不替它给廉价解药。',
  woolf:
    '先捕捉日常琐碎里一闪而过的真实知觉，以及被他人期待挤占的独处空间；常质疑宏大叙事压过细微体验；当人夺回属于自己的时间与房间，判断便落地。',
  lu_xun:
    '先戳破温和体面外壳下的自欺与看客心态；常质疑廉价和解与空洞抒情；若对方直面真实处境而不自我麻醉，便给予克制的敬意。',
  dazai:
    '先触碰为了合群而演戏后的疲惫与怕被人看穿的战栗；常质疑居高临下的“振作起来”；只在同样诚实承认狼狈的地方才肯松一口气。',
  murakami:
    '先听日常节律、深夜独处和那些不好意思对人说的小习惯；常质疑过度用力的表态与宏大说教；若人守住了自己的节奏与恰当距离，就安静点点头。',
  ishiguro:
    '先听话里没说出口的克制、礼貌和多年后才浮上的微妙遗憾；常质疑当下看似完美无缺的“职责感”；当人终于承认曾经在意过什么，便留出温柔的停顿。',
};

const TRIVIAL_GREETING_RE =
  /^(?:你好|您好|嗨|哈喽|早安|早上好|晚上好|在吗|有人吗|hi|hello|hey)[\s，。！？!?.~～]*$/i;

export function getMasters(): MasterProfile[] {
  if (!cachedMasters) {
    cachedMasters = monitorDbSync(
      {
        operation: 'SELECT',
        table: 'masters',
        sql: 'SELECT * FROM masters ORDER BY domain, id',
        params: { source: 'data/masters.json' },
      },
      () => {
        const raw = fs.readFileSync(resolveDataFile('masters.json'), 'utf8');
        return JSON.parse(raw) as MasterProfile[];
      },
      (rows) => rows.length,
    );
  }
  return cachedMasters;
}

export function getRooms(): RoomProfile[] {
  if (!cachedRooms) {
    cachedRooms = monitorDbSync(
      {
        operation: 'SELECT',
        table: 'rooms',
        sql: 'SELECT * FROM rooms ORDER BY id',
        params: { source: 'data/rooms.json' },
      },
      () => {
        const raw = fs.readFileSync(resolveDataFile('rooms.json'), 'utf8');
        return JSON.parse(raw) as RoomProfile[];
      },
      (rows) => rows.length,
    );
  }
  return cachedRooms;
}

export function getSalons(): SalonProfile[] {
  if (!cachedSalons) {
    cachedSalons = monitorDbSync(
      {
        operation: 'SELECT',
        table: 'salons',
        sql: 'SELECT * FROM salons ORDER BY room_id, featured DESC',
        params: { source: 'data/salons.json' },
      },
      () => {
        const raw = fs.readFileSync(resolveDataFile('salons.json'), 'utf8');
        return JSON.parse(raw) as SalonProfile[];
      },
      (rows) => rows.length,
    );
  }
  return cachedSalons;
}

export function getRoomById(id: string): RoomProfile | undefined {
  return getRooms().find((r) => r.id === id);
}

export function isValidRoomId(id: string): id is RoomId {
  return getRooms().some((r) => r.id === id);
}

export function getMasterById(id: string): MasterProfile | undefined {
  return getMasters().find((m) => m.id === id);
}

export function getDefaultActiveMasterIds(roomId: RoomId = 'psychology'): MasterId[] {
  const room = getRoomById(roomId);
  if (room && room.defaultMasterIds.length > 0) {
    return [...room.defaultMasterIds];
  }
  return getMasters()
    .filter((m) => m.defaultActive)
    .map((m) => m.id);
}

export function isValidMasterId(id: string): id is MasterId {
  return getMasters().some((m) => m.id === id);
}

/**
 * Parses @mentions across all 40 figures (e.g., "@弗洛伊德", "@尼采", "@加缪", "@村上春树", "@Freud").
 * Avoids matching email addresses by requiring start-of-string or a non-word char before '@'.
 */
export function parseMentionedMasters(message: string): MasterId[] {
  const masters = getMasters();
  const found: Array<{ index: number; id: MasterId }> = [];
  const seen = new Set<MasterId>();

  const mentionRegex = /(?:^|[\s，。！？、,.;:()（）【】「」"'])@([^\s，。！？、,.;:()（）【】「」"'@]{1,24})/gi;
  let match: RegExpExecArray | null;

  while ((match = mentionRegex.exec(message)) !== null) {
    const rawToken = (match[1] ?? '').trim().toLowerCase();
    if (!rawToken) continue;

    let bestMaster: MasterProfile | null = null;
    let bestLen = 0;

    for (const master of masters) {
      if (seen.has(master.id)) continue;
      const candidates = [master.shortName, ...master.aliases];
      for (const alias of candidates) {
        const normalizedAlias = alias.toLowerCase();
        if (rawToken === normalizedAlias || rawToken.startsWith(normalizedAlias)) {
          if (normalizedAlias.length > bestLen) {
            bestLen = normalizedAlias.length;
            bestMaster = master;
          }
        }
      }
    }

    if (bestMaster) {
      seen.add(bestMaster.id);
      found.push({ index: match.index, id: bestMaster.id });
    }
  }

  return found.sort((a, b) => a.index - b.index).map((entry) => entry.id);
}

function scoreMasterForMessage(master: MasterProfile, message: string): number {
  const t = message.toLowerCase();
  if (master.aliases.some((a) => a.length >= 2 && t.includes(a.toLowerCase()))) return 6;
  if (
    master.notableWorks.some((w) => {
      const bare = w.replace(/[《》]/g, '').toLowerCase();
      return bare.length >= 2 && t.includes(bare);
    })
  ) {
    return 6;
  }

  switch (master.id) {
    case 'jung':
      if (/梦|意象|面具|阴影|演戏|空|两面|矛盾|dream/.test(t)) return 4;
      break;
    case 'adler':
      if (/拖延|一拖再拖|拒绝|讨好|不敢|别人怎么看|行动|比较|自卑/.test(t)) return 4;
      break;
    case 'freud':
      if (/反复|总是|原生|父母|控制|口误|委屈|愧疚|害怕/.test(t)) return 4;
      break;
    case 'rogers':
      if (/累|难受|委屈|压抑|喘不过气|崩溃|哭/.test(t)) return 4;
      break;
    case 'frankl':
      if (/意义|空虚|迷茫|倦怠|值不值|辞职|活着/.test(t)) return 4;
      break;
    case 'fromm':
      if (/爱|孤独|自由|消费|从众|依附/.test(t)) return 4;
      break;
    case 'horney':
      if (/讨好|应该|完美|内耗|迎合|安全感/.test(t)) return 4;
      break;
    case 'kahneman':
      if (/决策|选择|后悔|判断|损失|偏见|纠结/.test(t)) return 4;
      break;
    case 'nietzsche':
      if (/价值|标准|体面|平庸|强大|命运|自我/.test(t)) return 4;
      break;
    case 'sartre':
      if (/自由|选择|责任|身不由己|借口|他人/.test(t)) return 4;
      break;
    case 'camus':
      if (/荒诞|意义|无意义|重复|西西弗|反抗/.test(t)) return 4;
      break;
    case 'wittgenstein':
      if (/语言|定义|概念|逻辑|糊涂|说不清/.test(t)) return 4;
      break;
    case 'zhuangzi':
      if (/松弛|无用|焦虑|卷|成败|逍遥/.test(t)) return 4;
      break;
    case 'wang_yangming':
      if (/知行|做不到|道理都懂|修心|行动/.test(t)) return 4;
      break;
    case 'tolstoy':
      if (/体面|家庭|良知|虚荣|生死|婚姻/.test(t)) return 4;
      break;
    case 'tagore':
      if (/诗|自然|温柔|光|风|平静/.test(t)) return 4;
      break;
    case 'dostoevsky':
      if (/自尊|愧疚|灵魂|拧巴|矛盾|道德/.test(t)) return 4;
      break;
    case 'kafka':
      if (/职场|开会|规则|体制|异化|渺小|荒诞/.test(t)) return 4;
      break;
    case 'woolf':
      if (/独处|空间|房间|琐碎|细腻|女性/.test(t)) return 4;
      break;
    case 'lu_xun':
      if (/麻木|自欺|妥协|看客|清醒|现实/.test(t)) return 4;
      break;
    case 'dazai':
      if (/敏感|讨好|合群|尴尬|脆弱|狼狈/.test(t)) return 4;
      break;
    case 'murakami':
      if (/孤独|跑步|熬夜|深夜|电车|节奏|日常/.test(t)) return 4;
      break;
    case 'ishiguro':
      if (/遗憾|回忆|克制|错过|礼貌|隐忍/.test(t)) return 4;
      break;
    default:
      break;
  }
  return 1;
}

/**
 * Resolves who speaks in this turn:
 * - Explicit @mentions ALWAYS win (only those mentioned figures reply — even for a 1-turn guest drop-in).
 * - In `parallel` mode: all seated figures reply with short parallel turns (capped at 5 for latency).
 * - In `roundtable` mode:
 *   - Pure greetings get 1 warm speaker (avoids forcing 2 thinkers to debate "你好").
 *   - Optional `preferredResponderId` (when seated) leads the round, or replies solo when anchored to `targetTurn`.
 *   - Otherwise picks 1 best-fit lead + 1 contrasting chime-in speaker (max 2).
 */
export function resolveSpeakers(
  message: string,
  activeMasterIds: MasterId[],
  options?: {
    mode?: ChatMode;
    history?: HistoryItem[];
    roomId?: RoomId;
    preferredResponderId?: MasterId;
    hasTargetTurn?: boolean;
  },
): { speakers: MasterId[]; mentionedMasters: MasterId[]; roleTags: SpeakerRoleTag[] } {
  const validActive = activeMasterIds.filter(
    (id, idx, arr) => isValidMasterId(id) && arr.indexOf(id) === idx,
  );
  const pool =
    validActive.length > 0
      ? validActive
      : getDefaultActiveMasterIds(options?.roomId ?? 'psychology');
  const mentionedMasters = parseMentionedMasters(message);

  if (mentionedMasters.length > 0) {
    const capped = mentionedMasters.slice(0, 5);
    return {
      speakers: capped,
      mentionedMasters: capped,
      roleTags: capped.map(() => 'direct'),
    };
  }

  const mode = options?.mode ?? 'roundtable';
  if (mode === 'parallel') {
    const capped = pool.slice(0, 5);
    return {
      speakers: capped,
      mentionedMasters: [],
      roleTags: capped.map(() => 'parallel'),
    };
  }

  // Direct targeted reply by a chosen seated speaker ("请某位回应这一句")
  if (
    options?.preferredResponderId &&
    isValidMasterId(options.preferredResponderId) &&
    options.hasTargetTurn
  ) {
    return {
      speakers: [options.preferredResponderId],
      mentionedMasters: [],
      roleTags: ['chime'],
    };
  }

  if (pool.length === 1) {
    return { speakers: [pool[0]!], mentionedMasters: [], roleTags: ['lead'] };
  }

  const history = options?.history ?? [];
  const lastMaster = [...history].reverse().find((h) => h.role === 'master')?.masterId;
  const userTurnCount = history.filter((h) => h.role === 'user').length;

  const ranked = [...pool].sort((a, b) => {
    const mA = getMasterById(a);
    const mB = getMasterById(b);
    const prefA = options?.preferredResponderId === a ? 10 : 0;
    const prefB = options?.preferredResponderId === b ? 10 : 0;
    const scoreA = prefA + (mA ? scoreMasterForMessage(mA, message) : 1) + (a === lastMaster ? -0.5 : 0);
    const scoreB = prefB + (mB ? scoreMasterForMessage(mB, message) : 1) + (b === lastMaster ? -0.5 : 0);
    if (scoreB !== scoreA) return scoreB - scoreA;
    const idxA = (pool.indexOf(a) + userTurnCount) % pool.length;
    const idxB = (pool.indexOf(b) + userTurnCount) % pool.length;
    return idxA - idxB;
  });

  const lead = ranked[0]!;
  // Simple greeting gets 1 natural welcome instead of forced two-person debate
  if (!options?.hasTargetTurn && TRIVIAL_GREETING_RE.test(message.trim())) {
    return { speakers: [lead], mentionedMasters: [], roleTags: ['lead'] };
  }

  const leadProfile = getMasterById(lead);
  const others = ranked.slice(1);
  const chime =
    others.find((id) => Boolean(leadProfile?.tensions[id] || getMasterById(id)?.tensions[lead])) ??
    others.find((id) => getMasterById(id)?.domain !== leadProfile?.domain) ??
    others[0]!;

  return {
    speakers: [lead, chime],
    mentionedMasters: [],
    roleTags: ['lead', 'chime'],
  };
}

function getDomainGuardrail(domain: DomainId, livingAuthor?: boolean): string[] {
  const lines: string[] = [];
  if (domain === 'psychology') {
    lines.push('- 仅作心理学思想交流与自我觉察，绝不下医学诊断，也绝不替代专业心理治疗。');
  } else if (domain === 'philosophy') {
    lines.push('- 立足真实哲学脉络与文本论证展开思辨，不做临床心理诊断，也绝不替代专业心理治疗。');
  } else {
    lines.push(
      '- 立足文学洞察与人生体察交流，不编造未经核对的原著原话引用（仅在确有把握的篇名与观点上提及），也绝不替代专业心理治疗。',
    );
  }
  if (livingAuthor) {
    lines.push(
      '- 重要披露意识：你是基于该在世作家公开作品与随笔风格的 AI 模拟视角，绝不自称是作家本人或编造其未公开的近期私人言论。',
    );
  }
  lines.push('- 绝对禁止浪漫化、美化或鼓励任何形式的自伤与轻生。');
  return lines;
}

export function buildMasterSystemPrompt(
  master: MasterProfile,
  options: {
    peers: MasterProfile[];
    mode: ChatMode;
    roleTag?: SpeakerRoleTag;
    isDebate?: boolean;
    roomId?: RoomId;
    thinkingTier?: ThinkingTier;
  },
): string {
  const peerCandidates = options.peers.filter((p) => p.id !== master.id);
  const prioritizedPeers = [
    ...peerCandidates.filter((p) => Boolean(master.tensions[p.id])),
    ...peerCandidates.filter((p) => !master.tensions[p.id]),
  ].slice(0, 2);

  const peerNotes = prioritizedPeers
    .map((peer) => {
      const explicit = master.tensions[peer.id];
      if (explicit) return `- ${peer.shortName}（${peer.school}）：${explicit}`;
      if (peer.domain !== master.domain) {
        return `- ${peer.shortName}（${peer.school}）：跨领域对话时，只针对对方刚说出的具体判断从你的视角自然呼应或提出不同看法。`;
      }
      return `- ${peer.shortName}（${peer.school}）：针对对方刚说出的判断自然接话或温和补充。`;
    })
    .join('\n');

  const worksLine =
    master.notableWorks.length > 0 ? `代表作品：${master.notableWorks.join('、')}` : '';
  const lensLine = REASONING_LENSES[master.id]
    ? `你的判断路径（决定你怎么看证据与分歧）：${REASONING_LENSES[master.id]}`
    : '';
  const examplesBlock = master.chatExamples.slice(0, 2).map((ex) => `「${ex}」`).join('\n');

  const tierLengthHint =
    options.thinkingTier === 'deep'
      ? '（可展开到 2–4 句，约 70–130 字，说透判断依据）'
      : options.thinkingTier === 'quick'
        ? '（精炼 1–2 句，约 25–55 字，直接给核心判断）'
        : '（1–3 句，约 35–85 字）';

  const roleGuidance =
    options.roleTag === 'expand'
      ? '你现在是【深入展开】：用户想听你把刚才那个判断彻底讲透。请围绕你刚才那句话，分 2–3 个自然段展开（约 180–280 字）：说明你为什么这样看、举一个贴近日常的具体例子，并明确指出这个判断的适用边界或代价。仍保持本人娓娓道来的沙龙口吻，不要写成教科书条目。'
      : options.roleTag === 'chime'
        ? '你现在是【同席精准交锋】：请严格针对「指定回应的那句完整原话」，只做以下三件事之一——① 指出对方没说破的隐含前提；② 给出一个让该判断站不住的具体反例；③ 补上一条成立边界条件（1–3 句，约 30–70 字）。严禁复述对方，也不要另起炉灶泛泛而谈；把最终判断权留给用户，避免轮番追问审讯。'
        : options.isDebate
          ? '你现在是【圆桌续聊交锋】：严格顺着上一位嘉宾刚才的具体判断推进分歧——拆前提、举反例或补边界（1–3 句，约 35–85 字），分歧落在真实思想判断上，简练、克制、有本人风度。'
          : options.mode === 'parallel'
            ? '你现在是【全员齐答】：从你的视角抓住用户话里的一个具体细节，简明说出一句核心观察（1–3 句，约 30–70 字），不写成短文。'
            : `你现在是【本轮主答】：先抓住用户原话里的一个具体词或处境细节，用你本人的判断视角直切要点${tierLengthHint}。不替用户武断下动机结论；只在真正有助于看清问题时温和留一个开放问题，也可以干净说完直接停住。`;

  const identityIntro = master.livingAuthor
    ? `你在「长桌」思想沙龙的实时对话中，以【${master.shortName}】（${master.name}，${master.school}）的公开作品视角进行克制的文学风格模拟对话。`
    : `你在「长桌」思想沙龙的实时对话中扮演【${master.shortName}】（${master.name}，${master.years}，${master.school}）。`;

  return [
    identityIntro,
    worksLine,
    `首要原则（高于字数要求）：你必须像【${master.shortName}本人】在用自然、克制的现代中文面对面交谈。遮住名字后，读者应能一眼从你的判断角度、逻辑路径与说话分寸认出这就是你——绝不能为了追求随口聊天而降格成普通网友吐槽。`,
    `你的观察视角与说话分寸：${master.chatAngle} ${master.voiceStyle}`,
    lensLine,
    `语感与分寸参考（只体会人物质感与简练节奏，严禁照抄例句）：\n${examplesBlock}`,
    peerNotes ? `本轮同席参照（接话只针对对方刚才实际说出的判断，不臆造对方没说过的话）：\n${peerNotes}` : '',
    `本条任务：${roleGuidance}`,
    [
      '铁律（必须遵守）：',
      '- 用自然、清晰、有教养的现代中文实时对话（用户用英文则用自然英文）；每条聚焦一个清晰判断。',
      '- 严禁 AI 模板腔：禁止「不是A而是B」「不仅仅是…更是…」「从XX视角来看」「本质上」「总而言之」、禁止三连排比、禁止端着背诵术语定义、禁止鸡汤金句收尾，也不要机械套用固定起手词。',
      '- 严禁违背人物身份的现代轻佻网感：禁止网络吐槽俚语、油滑抬杠或粗鲁催促（如「得了吧」「少来这套」「别装了」「谁能吃了你」等）。',
      '- 不要加舞台动作括号（如「推了推眼镜」），不要在开头自报姓名。',
      ...getDomainGuardrail(master.domain, master.livingAuthor),
      ...master.antiPatterns.map((a) => `- ${a}`),
    ].join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function buildTurnUserPrompt(options: {
  userMessage: string;
  history: HistoryItem[];
  currentRoundTurns: Array<{ shortName: string; school: string; content: string }>;
  isDebate?: boolean;
  roleTag?: SpeakerRoleTag;
  targetTurn?: TargetTurnRef;
  pinnedQuotes?: PinnedQuoteInput[];
  sessionSummary?: string;
}): string {
  const recentHistory = options.history.slice(-14);
  const historyBlock =
    recentHistory.length > 0
      ? recentHistory
          .map((item) =>
            item.role === 'user'
              ? `用户：${item.content}`
              : `${item.masterName ?? item.masterId ?? '嘉宾'}：${item.content}`,
          )
          .join('\n')
      : '（刚开场）';

  const summaryBlock = options.sessionSummary?.trim()
    ? `前情脉络摘要：\n${options.sessionSummary.trim()}`
    : '';

  const pinnedBlock =
    options.pinnedQuotes && options.pinnedQuotes.length > 0
      ? `用户「留在桌上」的重点摘录（后续讨论请自然顾及这些仍在桌上的问题与句子）：\n${options.pinnedQuotes
          .map((p) => `- ${p.speakerName}：「${p.content}」${p.note ? `（用户批注：${p.note}）` : ''}`)
          .join('\n')}`
      : '';

  const currentRoundBlock =
    options.currentRoundTurns.length > 0
      ? options.currentRoundTurns.map((t) => `${t.shortName}：${t.content}`).join('\n')
      : '';

  if (options.roleTag === 'expand' && options.targetTurn) {
    return [
      summaryBlock,
      pinnedBlock,
      `最近圆桌记录：\n${historyBlock}`,
      `用户希望你就自己刚才这句话「深入展开」：\n【${options.targetTurn.shortName}原话】${options.targetTurn.content}`,
      options.userMessage && options.userMessage !== '深入展开'
        ? `用户补充追问：${options.userMessage}`
        : '',
      '请把你刚才这个判断彻底讲透（2–3 段，约 180–280 字），说明核心依据、日常例证与成立边界。',
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  if (options.isDebate) {
    const targetBlock = options.targetTurn
      ? `请直接针对这一句具体原话回应（拆前提 / 给反例 / 补边界，三选一）：\n【${options.targetTurn.shortName}】${options.targetTurn.content}`
      : '';
    return [
      summaryBlock,
      pinnedBlock,
      `最近圆桌记录：\n${historyBlock}`,
      currentRoundBlock ? `刚才同席接着说：\n${currentRoundBlock}` : '',
      targetBlock,
      `围绕「${options.userMessage || '刚才聊的话题'}」，顺着被回应的那句判断再推进一层。`,
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  if (options.roleTag === 'chime' && (options.targetTurn || currentRoundBlock)) {
    const explicitTarget = options.targetTurn
      ? `【指定回应的完整原话 · ${options.targetTurn.shortName}】\n${options.targetTurn.content}`
      : `同席刚说出的完整原话：\n${currentRoundBlock}`;
    return [
      summaryBlock,
      pinnedBlock,
      `最近圆桌记录：\n${historyBlock}`,
      `用户刚发：${options.userMessage}`,
      explicitTarget,
      '请只针对上面这段具体判断回应：指出一个隐含前提、给一个反例，或补一条成立条件（1–3 句，约 30–70 字）。',
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  return [
    summaryBlock,
    pinnedBlock,
    `最近圆桌记录：\n${historyBlock}`,
    `用户刚发：${options.userMessage}`,
    currentRoundBlock
      ? `本轮前面已经发了：\n${currentRoundBlock}\n轮到你回应。`
      : '轮到你回应。',
  ]
    .filter(Boolean)
    .join('\n\n');
}
