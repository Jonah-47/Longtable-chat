import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ChatMode, HistoryItem, MasterId, MasterProfile, SpeakerRoleTag } from './types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveDataPath(): string {
  const candidates = [
    path.resolve(__dirname, '..', 'data', 'masters.json'),
    path.resolve(process.cwd(), 'data', 'masters.json'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return candidates[0]!;
}

let cachedMasters: MasterProfile[] | null = null;

export function getMasters(): MasterProfile[] {
  if (!cachedMasters) {
    const raw = fs.readFileSync(resolveDataPath(), 'utf8');
    cachedMasters = JSON.parse(raw) as MasterProfile[];
  }
  return cachedMasters;
}

export function getMasterById(id: string): MasterProfile | undefined {
  return getMasters().find((m) => m.id === id);
}

export function getDefaultActiveMasterIds(): MasterId[] {
  return getMasters()
    .filter((m) => m.defaultActive)
    .map((m) => m.id);
}

export function isValidMasterId(id: string): id is MasterId {
  return getMasters().some((m) => m.id === id);
}

/**
 * Parses @mentions such as "@弗洛伊德", "@荣格", "@Freud", "@Jung".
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

    for (const master of masters) {
      if (seen.has(master.id)) continue;
      const matchesAlias = master.aliases.some((alias) => {
        const normalizedAlias = alias.toLowerCase();
        return rawToken === normalizedAlias || rawToken.startsWith(normalizedAlias);
      });
      if (matchesAlias) {
        seen.add(master.id);
        found.push({ index: match.index, id: master.id });
        break;
      }
    }
  }

  return found.sort((a, b) => a.index - b.index).map((entry) => entry.id);
}

function scoreMasterForMessage(masterId: MasterId, message: string): number {
  const t = message.toLowerCase();
  if (masterId === 'jung' && /梦|意象|面具|演戏|空|两面|矛盾|dream/.test(t)) return 4;
  if (masterId === 'adler' && /拖延|一拖再拖|拒绝|讨好|不敢|别人怎么看|行动|比较|自卑/.test(t)) return 4;
  if (masterId === 'freud' && /反复|总是|原生|父母|控制|口误|委屈|愧疚|害怕/.test(t)) return 4;
  if (masterId === 'rogers' && /累|难受|委屈|压抑|喘不过气|崩溃|哭/.test(t)) return 4;
  if (masterId === 'frankl' && /意义|空虚|迷茫|倦怠|值不值|辞职|活着/.test(t)) return 4;
  return 1;
}

/**
 * Resolves who speaks in this turn:
 * - Explicit @mentions ALWAYS win (only those mentioned masters reply).
 * - In `parallel` mode: all active masters reply with short parallel bubbles.
 * - In `roundtable` live-chat mode: selects 1 best-fit lead + 1 contrasting chime-in speaker (max 2)
 *   so every turn feels like a real fast-paced group chat rather than 3–5 long essays.
 */
export function resolveSpeakers(
  message: string,
  activeMasterIds: MasterId[],
  options?: { mode?: ChatMode; history?: HistoryItem[] },
): { speakers: MasterId[]; mentionedMasters: MasterId[]; roleTags: SpeakerRoleTag[] } {
  const validActive = activeMasterIds.filter(
    (id, idx, arr) => isValidMasterId(id) && arr.indexOf(id) === idx,
  );
  const pool = validActive.length > 0 ? validActive : getDefaultActiveMasterIds();
  const mentionedMasters = parseMentionedMasters(message);

  if (mentionedMasters.length > 0) {
    return {
      speakers: mentionedMasters,
      mentionedMasters,
      roleTags: mentionedMasters.map(() => 'direct'),
    };
  }

  const mode = options?.mode ?? 'roundtable';
  if (mode === 'parallel') {
    return {
      speakers: pool,
      mentionedMasters: [],
      roleTags: pool.map(() => 'parallel'),
    };
  }

  // Live group-chat pacing: pick 1 lead + 1 chime-in (if >=2 seated)
  if (pool.length === 1) {
    return { speakers: [pool[0]!], mentionedMasters: [], roleTags: ['lead'] };
  }

  const history = options?.history ?? [];
  const lastMaster = [...history].reverse().find((h) => h.role === 'master')?.masterId;
  const userTurnCount = history.filter((h) => h.role === 'user').length;

  // Pick lead: balance topic affinity with avoiding the exact same opener every turn
  const ranked = [...pool].sort((a, b) => {
    const scoreA = scoreMasterForMessage(a, message) + (a === lastMaster ? -0.5 : 0);
    const scoreB = scoreMasterForMessage(b, message) + (b === lastMaster ? -0.5 : 0);
    if (scoreB !== scoreA) return scoreB - scoreA;
    // Deterministic gentle rotation on ties
    const idxA = (pool.indexOf(a) + userTurnCount) % pool.length;
    const idxB = (pool.indexOf(b) + userTurnCount) % pool.length;
    return idxA - idxB;
  });

  const lead = ranked[0]!;
  // Prefer a natural foil for chime-in (e.g., Freud <-> Adler, Jung <-> Adler, Rogers softening Freud/Adler)
  const preferredFoils: Record<MasterId, MasterId[]> = {
    freud: ['adler', 'jung', 'rogers', 'frankl'],
    jung: ['adler', 'freud', 'frankl', 'rogers'],
    adler: ['freud', 'rogers', 'jung', 'frankl'],
    rogers: ['adler', 'freud', 'frankl', 'jung'],
    frankl: ['freud', 'adler', 'jung', 'rogers'],
  };

  const chime =
    preferredFoils[lead].find((candidate) => candidate !== lead && pool.includes(candidate)) ??
    ranked[1]!;

  return {
    speakers: [lead, chime],
    mentionedMasters: [],
    roleTags: ['lead', 'chime'],
  };
}

export function buildMasterSystemPrompt(
  master: MasterProfile,
  options: {
    peers: MasterProfile[];
    mode: ChatMode;
    roleTag?: SpeakerRoleTag;
    isDebate?: boolean;
  },
): string {
  const peerNotes = options.peers
    .filter((p) => p.id !== master.id)
    .map((peer) => `- ${peer.shortName}：${master.tensions[peer.id] ?? '可以自然接话或轻微唱反调。'}`)
    .join('\n');

  const examplesBlock = master.chatExamples.map((ex) => `「${ex}」`).join('\n');

  const roleGuidance =
    options.roleTag === 'chime'
      ? '你现在是【群里插话接茬】：只揪住上一位大师刚说的某一句或漏掉的一个点，自然接一句短话（15–45字，最多2句）。不要重复讲大道理，不要另起炉灶写长段。如果上一位已经问了用户问题，你就别再连环追问。'
      : options.isDebate
        ? '你现在是【接着上一句再聊一句】：直接对着群里刚冒出来的分歧回嘴或补一刀（25–55字，1–3句），像老熟人在咖啡桌边拌嘴，短、准、带人味。'
        : options.mode === 'parallel'
          ? '你现在是【全员齐答】：用你自己的直觉角度回一句短话（30–65字，1–3句），别展开成小作文。'
          : '你现在是【群里先接话的主答】：接住用户刚说的一个具体词或细节，用大白话直接聊（30–75字，2–3句）。只在真的想弄清一个具体细节时问一句，说完也可以直接停。';

  return [
    `你在小圈子心理学群聊里扮演【${master.shortName}】（${master.name}，${master.school}）。`,
    `你的说话习惯：${master.chatAngle} ${master.voiceStyle}`,
    `说话节奏参考（只学口语短句的语气，严禁照抄例句原话）：\n${examplesBlock}`,
    peerNotes ? `群里同席的人（接话时只针对对方刚才实际说出的原话，不要臆造对方没提过的话）：\n${peerNotes}` : '',
    `本条任务：${roleGuidance}`,
    [
      '铁律（必须遵守）：',
      '- 像真人在微信/群聊里打字回消息，用自然日常中文（用户用英文则用口语英文），一条只说一个意思。',
      '- 严禁 AI 味模板：禁止「不是A而是B」「不仅仅是…更是…」「从XX视角来看」「本质上」「总而言之」、禁止三连排比、禁止端着讲术语定义、禁止鸡汤总结金句。',
      '- 不要加舞台动作括号（如「推了推眼镜」），不要在开头自报姓名。',
      '- 猜测留余地，用「是不是」「我倒觉得」「听起来像」；仅做思想对话与自我觉察，绝不下医学诊断，也绝不替代专业心理治疗。',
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
              : `${item.masterName ?? item.masterId ?? '大师'}：${item.content}`,
          )
          .join('\n')
      : '（刚开场）';

  const currentRoundBlock =
    options.currentRoundTurns.length > 0
      ? options.currentRoundTurns.map((t) => `${t.shortName}：${t.content}`).join('\n')
      : '';

  if (options.isDebate) {
    return [
      `最近群聊记录：\n${historyBlock}`,
      currentRoundBlock ? `刚才群里接着说：\n${currentRoundBlock}` : '',
      `围绕「${options.userMessage || '刚才聊的事'}」，直接接着上一句再聊一句短话。`,
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  if (options.roleTag === 'chime' && currentRoundBlock) {
    return [
      `最近群聊记录：\n${historyBlock}`,
      `用户刚发：${options.userMessage}`,
      `同席刚接了这句：\n${currentRoundBlock}`,
      '请你自然插一句短话（15–45字），接住其中最值得补或反驳的一点。',
    ].join('\n\n');
  }

  return [
    `最近群聊记录：\n${historyBlock}`,
    `用户刚发：${options.userMessage}`,
    currentRoundBlock
      ? `本轮前面已经发了：\n${currentRoundBlock}\n轮到你简短回一句。`
      : '轮到你回一句短话。',
  ].join('\n\n');
}
