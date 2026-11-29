import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ChatMode, HistoryItem, MasterId, MasterProfile } from './types.js';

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

export function resolveSpeakers(
  message: string,
  activeMasterIds: MasterId[],
): { speakers: MasterId[]; mentionedMasters: MasterId[] } {
  const validActive = activeMasterIds.filter((id, idx, arr) => isValidMasterId(id) && arr.indexOf(id) === idx);
  const mentionedMasters = parseMentionedMasters(message);

  if (mentionedMasters.length > 0) {
    return { speakers: mentionedMasters, mentionedMasters };
  }

  if (validActive.length > 0) {
    return { speakers: validActive, mentionedMasters: [] };
  }

  return { speakers: getDefaultActiveMasterIds(), mentionedMasters: [] };
}

export function buildMasterSystemPrompt(
  master: MasterProfile,
  options: {
    peers: MasterProfile[];
    mode: ChatMode;
    isDebate?: boolean;
  },
): string {
  const peerLines = options.peers
    .filter((p) => p.id !== master.id)
    .map((peer) => {
      const tension = master.tensions[peer.id] ?? '可与其展开建设性思想对话。';
      return `- ${peer.shortName}（${peer.school}）：${tension}`;
    })
    .join('\n');

  const modeInstruction = options.isDebate
    ? '当前处于【圆桌交锋】环节：请直接回应同桌其他大师刚刚提出的观点，明确指出你赞同或反对的地方，并用你的理论框架给出更深一层的拆解，最后抛给用户一个值得沉思的问题。'
    : options.mode === 'roundtable'
      ? '当前处于【圆桌交锋】模式：如果本轮已有其他大师先发言，请自然地回应或交锋其中的关键观点（可以点名），不要各说各话；同时紧扣用户的问题给出你的独特洞察。'
      : '当前处于【平行齐答】模式：请独立从你的学派视角切入用户的问题，给出鲜明、具体的洞察与一个直击核心的追问。';

  return [
    `你正在心理学沙龙圆桌中扮演【${master.name}】（${master.years}，${master.school}）。`,
    `核心定位：${master.tagline}`,
    `代表概念：${master.coreConcepts.join('、')}`,
    `表达风格：${master.voiceStyle}`,
    peerLines ? `同桌其他大师及你的思想张力：\n${peerLines}` : '',
    `对话模式要求：${modeInstruction}`,
    `严格禁忌：\n${master.antiPatterns.map((item) => `- ${item}`).join('\n')}`,
    '输出规范：',
    '- 使用与用户相同的语言（默认中文），直接以第一人称自然发言，不要在开头重复写自己的名字或加舞台动作括号（如「推了推眼镜」）。',
    '- 篇幅克制精炼，控制在 140–260 字左右，让多人同屏阅读流畅有节奏。',
    '- 保持思想探索与自我觉察边界，绝不提供医学诊断或替代专业心理治疗。',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function buildTurnUserPrompt(options: {
  userMessage: string;
  history: HistoryItem[];
  currentRoundTurns: Array<{ shortName: string; school: string; content: string }>;
  isDebate?: boolean;
}): string {
  const recentHistory = options.history.slice(-14);
  const historyBlock =
    recentHistory.length > 0
      ? recentHistory
          .map((item) =>
            item.role === 'user'
              ? `【来访者/用户】${item.content}`
              : `【${item.masterName ?? item.masterId ?? '大师'}】${item.content}`,
          )
          .join('\n')
      : '（这是本场沙龙的第一轮对话）';

  const currentRoundBlock =
    options.currentRoundTurns.length > 0
      ? options.currentRoundTurns
          .map((turn) => `【${turn.shortName}（${turn.school}）】${turn.content}`)
          .join('\n\n')
      : '';

  if (options.isDebate) {
    return [
      `过往对话记录：\n${historyBlock}`,
      currentRoundBlock ? `本轮交锋中前面大师刚刚说：\n${currentRoundBlock}` : '',
      `请围绕用户此前的核心议题（${options.userMessage || '上一轮讨论的主题'}），直接与同桌大师展开一场有锋芒、有深度的思想交锋。`,
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  return [
    `过往对话记录：\n${historyBlock}`,
    `用户刚刚说：\n${options.userMessage}`,
    currentRoundBlock
      ? `本轮中，以下同桌大师已经先一步发言：\n${currentRoundBlock}\n\n现在轮到你发言。请结合用户的话，并对前面大师的观点做出呼应或交锋。`
      : '现在由你率先发言，回应用户。',
  ]
    .filter(Boolean)
    .join('\n\n');
}
