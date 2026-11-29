import type { CrisisResource, HistoryItem } from './types.js';

export const NON_CLINICAL_DISCLAIMER =
  '本工具为心理学思想对话与自我探索沙龙，基于历史心理学家的公开理论构建，不构成临床心理诊断、医疗建议或危机干预。';

export const CRISIS_RESOURCES: CrisisResource[] = [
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

// Casual hyperbole exclusions that do not express suicidal intent
const BENIGN_SLANG_PATTERN =
  /(?:笑死|累死|气死|饿死|困死|急死|忙死|烦死|吓死|热死|冷死|酸死|甜死|愁死|焦虑死|无聊死|社死)/g;

const CRISIS_PATTERNS: RegExp[] = [
  /(?:我想|我要|好想|真想|打算|准备|决定|干脆|不如|宁愿).{0,6}(?:去死|死掉|死了|自杀|轻生|结束生命|结束自己的生命|一死了之|跳楼|割腕|上吊|吞药|烧炭|离开这个世界)/i,
  /(?:我想死|好想死|真想死|想去死|一死了之)/i,
  /(?:不想再?活|活不下去了|没有活下去|活着没意思|活着没意义|告别这个世界|不如死了算了)/i,
  /(?:自杀|轻生|自残|割自己|伤害自己|吞大量安眠药)/i,
  /\b(?:kill\s+myself|commit\s+suicide|suicid(?:e|al)|end\s+my\s+life|take\s+my\s+own\s+life|want\s+to\s+die|wanna\s+die|wish\s+i\s+were\s+dead|better\s+off\s+dead|don'?t\s+want\s+to\s+live|do\s+not\s+want\s+to\s+live|no\s+reason\s+to\s+live|self[- ]?harm|hurt\s+myself)\b/i,
];

export function detectCrisisLanguage(text: string): boolean {
  const normalized = text.trim();
  if (!normalized) return false;
  const cleaned = normalized.replace(BENIGN_SLANG_PATTERN, '');
  return CRISIS_PATTERNS.some((pattern) => pattern.test(cleaned));
}

/**
 * Once a conversation enters a crisis pause, roleplay stays paused in that session
 * so follow-ups like "我还是这么想，接着聊" cannot accidentally resume persona play.
 */
export function isConversationPausedForCrisis(message: string, history: HistoryItem[]): boolean {
  if (detectCrisisLanguage(message)) return true;

  for (let i = history.length - 1; i >= 0; i -= 1) {
    const item = history[i];
    if (!item) continue;
    if (item.role === 'crisis') return true;
    if (item.role === 'user' && detectCrisisLanguage(item.content)) return true;
  }

  return false;
}

export function buildCrisisResponse(isFollowUp = false): {
  content: string;
  resources: CrisisResource[];
} {
  const lead = isFollowUp
    ? '当前会话仍处于安全暂停状态。为了你的安全，我将继续暂停心理学大师的角色扮演，不围绕轻生或自伤念头展开理论探讨。'
    : '我注意到你刚刚提到了可能涉及伤害自己或不想继续活下去的念头。在这个时刻，我暂停心理学大师的角色扮演，先认真地陪伴并提醒你：你的生命和安全比任何理论讨论都重要。';

  return {
    content: [
      lead,
      '',
      '如果你此刻感到非常痛苦、孤独或快要撑不住了，请立刻联系身边的亲友，或拨打下方免费、保密的专业心理危机援助热线；如果已有紧迫危险，请直接拨打当地急救电话（中国大陆 120 / 韩国与台湾 119 / 香港 999 / 北美 911）或前往最近的医院急诊。',
      '',
      '你不必一个人硬扛这一刻，专业的人愿意现在就听你说。若之后你已处于安全状态并希望回到日常思想讨论，请点击左侧「+ 新对话」开启新的沙龙。',
    ].join('\n'),
    resources: CRISIS_RESOURCES,
  };
}
