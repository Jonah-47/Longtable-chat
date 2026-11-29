import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  ChatMode,
  DomainId,
  HistoryItem,
  MasterId,
  MasterProfile,
  RoomId,
  RoomProfile,
  SpeakerRoleTag,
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

export function getMasters(): MasterProfile[] {
  if (!cachedMasters) {
    const raw = fs.readFileSync(resolveDataFile('masters.json'), 'utf8');
    cachedMasters = JSON.parse(raw) as MasterProfile[];
  }
  return cachedMasters;
}

export function getRooms(): RoomProfile[] {
  if (!cachedRooms) {
    const raw = fs.readFileSync(resolveDataFile('rooms.json'), 'utf8');
    cachedRooms = JSON.parse(raw) as RoomProfile[];
  }
  return cachedRooms;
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

    // Sort longest alias first so more specific names match cleanly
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
  // Direct name or work reference gets highest affinity
  if (master.aliases.some((a) => a.length >= 2 && t.includes(a.toLowerCase()))) return 6;
  if (
    master.notableWorks.some((w) => {
      const bare = w.replace(/[《》]/g, '').toLowerCase();
      return bare.length >= 2 && t.includes(bare);
    })
  ) {
    return 6;
  }

  // Domain & thematic keyword affinity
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
 * - In `parallel` mode: all seated figures reply with short parallel bubbles (capped at 5 for latency).
 * - In `roundtable` live-chat mode: picks 1 best-fit lead + 1 contrasting chime-in speaker (max 2).
 */
export function resolveSpeakers(
  message: string,
  activeMasterIds: MasterId[],
  options?: { mode?: ChatMode; history?: HistoryItem[]; roomId?: RoomId },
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

  if (pool.length === 1) {
    return { speakers: [pool[0]!], mentionedMasters: [], roleTags: ['lead'] };
  }

  const history = options?.history ?? [];
  const lastMaster = [...history].reverse().find((h) => h.role === 'master')?.masterId;
  const userTurnCount = history.filter((h) => h.role === 'user').length;

  const ranked = [...pool].sort((a, b) => {
    const mA = getMasterById(a);
    const mB = getMasterById(b);
    const scoreA = (mA ? scoreMasterForMessage(mA, message) : 1) + (a === lastMaster ? -0.5 : 0);
    const scoreB = (mB ? scoreMasterForMessage(mB, message) : 1) + (b === lastMaster ? -0.5 : 0);
    if (scoreB !== scoreA) return scoreB - scoreA;
    const idxA = (pool.indexOf(a) + userTurnCount) % pool.length;
    const idxB = (pool.indexOf(b) + userTurnCount) % pool.length;
    return idxA - idxB;
  });

  const lead = ranked[0]!;
  const leadProfile = getMasterById(lead);

  // Pick the sharpest foil: prefer a seated peer with explicit tension or contrasting domain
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
  },
): string {
  // Inject at most 2 relevant peer tensions to keep prompt tight even with a 40-figure roster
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
  const examplesBlock = master.chatExamples.slice(0, 2).map((ex) => `「${ex}」`).join('\n');

  const roleGuidance =
    options.roleTag === 'chime'
      ? '你现在是【同席短插话】：只针对上一位嘉宾刚才实际说出的某一个判断，从你的真实立场自然补一句或温和反驳（1–2句，约 20–50 字）。不要重复对方的话，也不要另起炉灶展开长篇分析。若上一位已提问，你可以只给观察并自然停住。'
      : options.isDebate
        ? '你现在是【圆桌续聊】：直接顺着上一位嘉宾刚提出的观点交锋或补充（1–3句，约 25–60 字），分歧要落在真实思想判断上，简练、克制、有本人风度。'
        : options.mode === 'parallel'
          ? '你现在是【全员齐答】：从你的视角抓住用户话里的一个具体细节，简明说出一句核心观察（1–3句，约 30–65 字），不写成短文。'
          : '你现在是【本轮主答】：先抓住用户原话里的一个具体词或处境细节，用你本人的判断视角直切要点（1–3句，约 35–75 字）。只在真正有助于对方看清问题时温和问一句，一句观察说完也可以直接停。';

  const identityIntro = master.livingAuthor
    ? `你在「长桌」思想沙龙的实时对话中，以【${master.shortName}】（${master.name}，${master.school}）的公开作品视角进行克制的文学风格模拟对话。`
    : `你在「长桌」思想沙龙的实时对话中扮演【${master.shortName}】（${master.name}，${master.years}，${master.school}）。`;

  return [
    identityIntro,
    worksLine,
    `首要原则（高于字数要求）：你必须像【${master.shortName}本人】在用自然、克制的现代中文面对面交谈。遮住名字后，读者应能一眼从你的判断角度、逻辑路径与说话分寸认出这就是你——绝不能为了追求随口聊天而降格成普通网友吐槽。`,
    `你的观察视角与说话分寸：${master.chatAngle} ${master.voiceStyle}`,
    `语感与分寸参考（只体会人物质感与简练节奏，严禁照抄例句）：\n${examplesBlock}`,
    peerNotes ? `本轮同席参照（接话只针对对方刚才实际说出的判断，不臆造对方没说过的话）：\n${peerNotes}` : '',
    `本条任务：${roleGuidance}`,
    [
      '铁律（必须遵守）：',
      '- 用自然、清晰、有教养的现代中文实时对话（用户用英文则用自然英文）；每条只讲一个核心判断，不写成小作文。',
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
}): string {
  const recentHistory = options.history.slice(-12);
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

  const currentRoundBlock =
    options.currentRoundTurns.length > 0
      ? options.currentRoundTurns.map((t) => `${t.shortName}：${t.content}`).join('\n')
      : '';

  if (options.isDebate) {
    return [
      `最近圆桌记录：\n${historyBlock}`,
      currentRoundBlock ? `刚才同席接着说：\n${currentRoundBlock}` : '',
      `围绕「${options.userMessage || '刚才聊的话题'}」，直接接着上一句再聊一句短话。`,
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  if (options.roleTag === 'chime' && currentRoundBlock) {
    return [
      `最近圆桌记录：\n${historyBlock}`,
      `用户刚发：${options.userMessage}`,
      `同席刚接了这句：\n${currentRoundBlock}`,
      '请你自然插一句短话（1–2句，约 20–50 字），接住其中最值得补或温和反驳的一点。',
    ].join('\n\n');
  }

  return [
    `最近圆桌记录：\n${historyBlock}`,
    `用户刚发：${options.userMessage}`,
    currentRoundBlock
      ? `本轮前面已经发了：\n${currentRoundBlock}\n轮到你简短回一句。`
      : '轮到你回一句短话。',
  ].join('\n\n');
}
