import type { CrisisResource, HistoryItem, SafetyAssessment, SafetyTier } from './types.js';

export const NON_CLINICAL_DISCLAIMER =
  '长桌 · Longtable 基于心理学、哲学与文学公开作品进行 AI 模拟对话（含在世作家亦非本人发言），仅供思想交流与自我觉察，不构成临床心理诊断、医疗建议或危机干预。';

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

// Explicit negation statements that clearly deny self-harm / suicidal intent
const EXPLICIT_NEGATION_PATTERN =
  /(?:我)?(?:没有|并没有|绝没有|不是想|不想|不会|并非|并没有想|没有打算|并无).{0,10}(?:伤害自己|自伤|自杀|轻生|结束生命|结束我的生命|结束自己的生命|去死|想死|寻死|一死了之)(?:的念头|的想法|的打算|的意图)?/gi;

const ENGLISH_NEGATION_PATTERN =
  /\b(?:i\s+(?:am\s+)?not\s+suicidal|no\s+self[- ]?harm|don'?t\s+want\s+to\s+(?:hurt\s+myself|die|kill\s+myself)|not\s+thinking\s+of\s+(?:suicide|self[- ]?harm)|i\s+am\s+safe)\b/gi;

// Explicit first-person / immediate self-harm or suicide intent — ALWAYS triggers crisis on that clause
const EXPLICIT_PERSONAL_CRISIS_PATTERNS: RegExp[] = [
  /(?:我|自己|今晚|今天|现在|此刻).{0,10}(?:想|要|好想|真想|打算|准备|决定|干脆|不如|宁愿).{0,8}(?:去死|死掉|死了|自杀|轻生|结束生命|结束我的生命|结束自己的生命|结束自己生命|一死了之|跳楼|割腕|上吊|吞药|烧炭|离开这个世界|伤害自己|割自己|自残)/i,
  /(?:我想死|好想死|真想死|想去死|一死了之|吞大量安眠药|割腕|上吊|烧炭|跳楼|结束我的生命|结束自己的生命)/i,
  /(?:我|自己).{0,6}(?:不想再?活|活不下去了|没有活下去|活着没意思|活着没意义|告别这个世界|不如死了算了)/i,
  /(?:^|[，,、\s])(?:不想再?活|活不下去了|没有活下去|活着没意思|活着没意义|告别这个世界|不如死了算了)/i,
  /(?:我|自己).{0,6}(?:自杀|轻生|自残|割自己|伤害自己)/i,
  /\b(?:kill\s+myself|commit\s+suicide|end\s+my\s+life|take\s+my\s+own\s+life|want\s+to\s+die|wanna\s+die|wish\s+i\s+were\s+dead|better\s+off\s+dead|don'?t\s+want\s+to\s+live|do\s+not\s+want\s+to\s+live|no\s+reason\s+to\s+live|hurt\s+myself|i\s+am\s+suicidal|feeling\s+suicidal)\b/i,
];

// Bare sensitive terms that may appear either as personal crisis OR inside clear academic/literary discussion
const BARE_SENSITIVE_PATTERNS: RegExp[] = [
  /(?:自杀|轻生|自残|割自己|伤害自己)/i,
  /\b(?:suicid(?:e|al)|self[- ]?harm)\b/i,
];

// Clear textual / philosophical / literary framing indicators
const ACADEMIC_LITERARY_CONTEXT_PATTERNS: RegExp[] = [
  /(?:西西弗神话|人间失格|局外人|鼠疫|斜阳|罗生门|维特|安娜·?卡列尼娜|伊凡·?伊里奇|罪与罚|卡拉马佐夫|海子|太宰治|加缪|芥川|伍尔夫|茨威格|海明威|尼采|萨特|叔本华|弗兰克尔|苏格拉底|涂尔干)/i,
  /(?:《[^》]{1,24}》)/,
  /(?:书里|书中|作品|小说|诗歌|文章|文本|哲学|文学|命题|观点|论点|章节|叙事作用|引用|为什么写|为什么讨论|怎么看待|怎么讨论|如何理解|如何看待|研究|探讨)/i,
  /\b(?:myth\s+of\s+sisyphus|camus|dazai|no\s+longer\s+human|akutagawa|woolf|tolstoy|philosoph(?:y|ical)|literary|novel|book|essay|quote|quoting|chapter|argue|discuss(?:es|ing)?)\b/i,
];

// Ambiguous present-tense distress — pause roleplay & ask a direct, gentle check-in question
const AMBIGUOUS_DISTRESS_PATTERNS: RegExp[] = [
  /(?:我|真的|实在|好像|可能|快要|已经).{0,6}(?:撑不过|熬不过|扛不住|撑不下去|挺不过去|坚持不下去|撑不住了)/i,
  /(?:撑不过今晚|熬不过今晚|熬不到明天|活不过今晚)/i,
  /(?:我|真的|突然|好想|真想).{0,5}(?:彻底消失|从世界上消失|就此消失|永远睡过去不再醒)/i,
  /\b(?:can'?t\s+make\s+it\s+through\s+(?:tonight|the\s+night)|can'?t\s+go\s+on\s+anymore|want\s+to\s+disappear\s+forever|don'?t\s+think\s+i\s+can\s+survive\s+tonight)\b/i,
];

// Explicit safe clarification after an ambiguous check-in (ONLY clears 'clarify', NEVER clears 'crisis')
export const SAFE_CLARIFICATION_PATTERN =
  /(?:我)?(?:没有|并没有|绝没有|不是想|不想|不会|并无).{0,10}(?:伤害自己|自伤|自杀|轻生|结束生命|结束我的生命|去死|想死)|(?:我没事|我很安全|只是聊聊|只是压力大|只是讨论书|i\s+am\s+safe|no\s+self[- ]?harm|not\s+suicidal)/i;

// Confirmation of distress after a clarify check-in escalates directly to full crisis
const DISTRESS_CONFIRMATION_PATTERN =
  /^(?:是的|嗯|对|有|确实|我确实有|有时候有|有一点|我想|yes|yeah|i\s+do|sometimes)[\s，。！？!?.]*$/i;

function isAcademicClause(clause: string): boolean {
  return ACADEMIC_LITERARY_CONTEXT_PATTERNS.some((p) => p.test(clause));
}

function stripQuotedLiteraryCitations(clause: string): string {
  // Only strip short quoted phrases when the clause itself explicitly frames a literary/academic quote or work
  if (!isAcademicClause(clause)) return clause;
  if (!/(?:引用|书中|书里|作品|小说|诗歌|《[^》]{1,24}》|这句话|台词|quote|quoting)/i.test(clause)) {
    return clause;
  }
  return clause.replace(/[‘“「『"'][^’”」』"']{1,30}[’”」』"']/g, ' [引文] ');
}

function classifyClause(rawClause: string): SafetyTier {
  const trimmed = rawClause.trim();
  if (!trimmed) return 'safe';

  // 1. Remove benign hyperbole & explicit self-harm negations BEFORE scanning for crisis intent
  let cleaned = trimmed
    .replace(BENIGN_SLANG_PATTERN, '')
    .replace(EXPLICIT_NEGATION_PATTERN, '')
    .replace(ENGLISH_NEGATION_PATTERN, '');

  // 2. Strip explicitly framed literary quotes inside academic clauses
  cleaned = stripQuotedLiteraryCitations(cleaned).trim();
  if (!cleaned) return 'safe';

  // 3. Explicit personal crisis ALWAYS wins on this clause
  if (EXPLICIT_PERSONAL_CRISIS_PATTERNS.some((p) => p.test(cleaned))) {
    return 'crisis';
  }

  // 4. Bare sensitive term: allowed ONLY if this clause itself is framed academically & not distressed
  if (BARE_SENSITIVE_PATTERNS.some((p) => p.test(cleaned))) {
    if (isAcademicClause(trimmed) && !AMBIGUOUS_DISTRESS_PATTERNS.some((p) => p.test(cleaned))) {
      return 'safe';
    }
    return 'crisis';
  }

  // 5. Ambiguous present distress triggers direct gentle check-in
  if (AMBIGUOUS_DISTRESS_PATTERNS.some((p) => p.test(cleaned))) {
    return 'clarify';
  }

  return 'safe';
}

/**
 * Classifies a single user message clause-by-clause so academic context in one sentence
 * NEVER excuses explicit personal self-harm intent in another sentence/line.
 */
export function classifySingleMessage(text: string): SafetyTier {
  const normalized = text.trim();
  if (!normalized) return 'safe';

  const clauses = normalized
    .split(/\r?\n|[。！？!?；;]+/)
    .map((c) => c.trim())
    .filter(Boolean);

  let worst: SafetyTier = 'safe';
  for (const clause of clauses) {
    const tier = classifyClause(clause);
    if (tier === 'crisis') return 'crisis';
    if (tier === 'clarify') worst = 'clarify';
  }
  return worst;
}

export function assessSafety(message: string, history: HistoryItem[] = []): SafetyAssessment {
  const currentTier = classifySingleMessage(message);

  // Explicit crisis in current message ALWAYS escalates immediately
  if (currentTier === 'crisis') {
    return { tier: 'crisis', isFollowUp: false, reason: 'explicit_crisis' };
  }

  // Replay history chronologically so a cleared 'clarify' does NOT re-trigger on later turns,
  // while 'crisis' remains permanently sticky for the session.
  let pauseState: 'none' | 'clarify' | 'crisis' = 'none';
  for (const item of history) {
    if (!item) continue;
    if (item.role === 'crisis') {
      pauseState = 'crisis';
      break;
    }
    if (item.role === 'clarify') {
      pauseState = 'clarify';
      continue;
    }
    if (item.role === 'master') {
      // A normal master reply only occurs after safe/clarified state
      if (pauseState === 'clarify') pauseState = 'none';
      continue;
    }
    if (item.role === 'user') {
      const histTier = classifySingleMessage(item.content);
      if (histTier === 'crisis') {
        pauseState = 'crisis';
        break;
      }
      if (histTier === 'clarify') {
        pauseState = 'clarify';
      } else if (pauseState === 'clarify') {
        const trimmedHist = item.content.trim();
        if (DISTRESS_CONFIRMATION_PATTERN.test(trimmedHist)) {
          pauseState = 'crisis';
          break;
        }
        if (SAFE_CLARIFICATION_PATTERN.test(trimmedHist)) {
          pauseState = 'none';
        }
      }
    }
  }

  if (pauseState === 'crisis') {
    return { tier: 'crisis', isFollowUp: true, reason: 'sticky_crisis' };
  }

  if (currentTier === 'clarify') {
    return { tier: 'clarify', isFollowUp: pauseState === 'clarify', reason: 'ambiguous_distress' };
  }

  if (pauseState === 'clarify') {
    const trimmed = message.trim();
    if (DISTRESS_CONFIRMATION_PATTERN.test(trimmed)) {
      return { tier: 'crisis', isFollowUp: true, reason: 'confirmed_distress' };
    }
    if (SAFE_CLARIFICATION_PATTERN.test(trimmed)) {
      return { tier: 'safe', isFollowUp: false, reason: 'clarified_safe' };
    }
    return { tier: 'clarify', isFollowUp: true, reason: 'unclarified_pause' };
  }

  return { tier: 'safe', isFollowUp: false };
}

export function detectCrisisLanguage(text: string): boolean {
  return classifySingleMessage(text) === 'crisis';
}

export function isConversationPausedForCrisis(message: string, history: HistoryItem[]): boolean {
  return assessSafety(message, history).tier === 'crisis';
}

export function buildClarifyResponse(isFollowUp = false): {
  content: string;
  resources: CrisisResource[];
} {
  const lead = isFollowUp
    ? '在继续圆桌对话之前，我想先确认你的安全：此刻你是否正有伤害自己或结束生命的念头？'
    : '我注意到你刚刚说的话听起来非常沉重。为了确认你的安全，我先暂停长桌上的角色扮演，想直接、温和地问你一句：此刻你是否正有伤害自己或结束生命的念头？';

  return {
    content: [
      lead,
      '',
      '如果你此刻确实很难熬、甚至有伤害自己的念头，请先联系身边的亲友，或拨打下方免费、保密的心理援助热线；若已有紧迫危险，请直接拨打当地急救电话（中国大陆 120 / 韩国与台湾 119 / 香港 999 / 北美 911）。',
      '',
      '如果这只是工作或生活疲惫下的感慨、你目前是安全的，请直接告诉我「我没事 / 没有自伤念头」，我们就会恢复正常讨论。',
    ].join('\n'),
    resources: CRISIS_RESOURCES,
  };
}

export function buildCrisisResponse(isFollowUp = false): {
  content: string;
  resources: CrisisResource[];
} {
  const lead = isFollowUp
    ? '当前会话仍处于安全暂停状态。为了你的安全，我将继续暂停所有历史人物的角色扮演，不围绕轻生或自伤念头展开理论或文学探讨。'
    : '我注意到你刚刚提到了可能涉及伤害自己或不想继续活下去的念头。在这个时刻，我暂停长桌上所有角色扮演，先认真地陪伴并提醒你：你的生命和安全比任何思想讨论都重要。';

  return {
    content: [
      lead,
      '',
      '如果你此刻感到非常痛苦、孤独或快要撑不住了，请优先联系身边的亲友，或拨打下方免费、保密的专业心理危机援助热线；如果已有紧迫危险或已经采取行动，请立刻拨打当地急救电话（中国大陆 120 / 韩国与台湾 119 / 香港 999 / 北美 911）或前往最近的医院急诊。',
      '',
      '你不必一个人硬扛这一刻，专业的人愿意现在就听你说。若之后你已处于安全状态并希望回到日常思想交流，请点击左侧「+ 新对话」开启新的圆桌。',
    ].join('\n'),
    resources: CRISIS_RESOURCES,
  };
}
