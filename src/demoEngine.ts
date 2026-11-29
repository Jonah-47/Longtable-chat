import type { ChatMode, MasterId, MasterProfile, SpeakerRoleTag } from './types.js';

type Theme =
  | 'dream'
  | 'procrastination'
  | 'relationship'
  | 'anxiety'
  | 'career_meaning'
  | 'inferiority'
  | 'anger'
  | 'sleep_phone'
  | 'general';

function detectTheme(text: string): Theme {
  const t = text.toLowerCase();
  if (/熬夜|刷手机|睡不着|舍不得睡|两点|失眠/.test(t)) return 'sleep_phone';
  if (/梦|梦到|噩梦|意象|dream|nightmare/.test(t)) return 'dream';
  if (/拖延|一拖再拖|拖到|不想动|完美主义|逃避|迟迟|procrastinat/.test(t)) return 'procrastination';
  if (/关系|伴侣|父母|讨好|拒绝|控制|委屈|朋友|同事|开会|relationship/.test(t)) return 'relationship';
  if (/焦虑|害怕|恐惧|紧张|内耗|心慌|anxiety|anxious|fear/.test(t)) return 'anxiety';
  if (/意义|空虚|迷茫|工作|职业|倦怠|辞职|meaning|burnout|career/.test(t)) return 'career_meaning';
  if (/自卑|不如|嫉妒|比较|羞耻|不够好|配不上|inferior|shame/.test(t)) return 'inferiority';
  if (/愤怒|生气|火大|爆发|不甘|anger|angry/.test(t)) return 'anger';
  return 'general';
}

const LEAD_REPLIES: Record<MasterId, Record<Theme, string>> = {
  freud: {
    sleep_phone: '困成那样还舍不得闭眼，白天是不是一直按别人的节奏在转，只有半夜这两小时才觉得算自己的？',
    dream: '梦里最让你尴尬或者急着忘掉的那个小细节，其实往往最贴近真话。醒来那一秒你先想到了谁？',
    procrastination: '拖着不动的时候，你躲的真是任务本身，还是做完之后被人挑刺那一刻？',
    relationship: '你总忍不住先照顾别人，这种憋屈感是不是很熟？以前在谁面前你也这样小心过？',
    anxiety: '这股莫名心慌，倒像在替你拦着某个更不想面对的念头。安静十秒，你最怕接下来发生哪件事？',
    career_meaning: '嘴上说提不起劲，心里是不是憋着一股没处发的火——一直按「应该」活，早就烦了？',
    inferiority: '你挑自己毛病挑得这么狠，那个在耳边念叨「不够好」的声音，听着像以前哪个人？',
    anger: '压着火其实最耗人。这句一直咽下去的「不」，你最想直接对谁说出来？',
    general: '听你刚才那句话，我总觉得你一边想往前凑，一边又在暗地里缩手。你最顾忌的是哪一点？',
  },
  jung: {
    sleep_phone: '白天那个懂事靠谱的你太累了，到了半夜，被关了一整天的另一半终于跑出来透口气。',
    dream: '先别急着查解梦词典。如果把梦里那个让你心慌的画面留在眼前，它像在提醒你别忘了什么？',
    procrastination: '理智一直在催你往前推，心里另一半却压根不想演这个角色。',
    relationship: '我们最容易把不敢露出来的脆弱交给别人保管，对方接不住，就特别委屈。',
    anxiety: '旧的那套活法有点勒身了，心慌常常是提醒你该换一件合身的衣服。',
    career_meaning: '头衔和体面撑得住前半段，撑不住心里发空。抛开履历，最近哪件小事让你觉得「像自己」？',
    inferiority: '你拿别人的尺子量自己，当然哪哪都别扭。把「完美」先放一边，其实你最在意的是完整。',
    anger: '平时太温和的人，火气攒久了才吓人。这股劲如果不用来生闷气，正好能替你立个边界。',
    general: '你心里像有两个人在拔河，一个讲道理，一个不肯点头。别急着让谁赢，先听听不肯点头那个说啥。',
  },
  adler: {
    sleep_phone: '两点还不肯睡，多半是不想一闭眼就直接跳到明天上班吧？今晚先试着把手机放客厅充十分钟。',
    dream: '梦其实是白天情绪的彩排。别光琢磨梦，醒来之后你眼下最不想面对的是哪件实事？',
    procrastination: '一直不开工，就能保住「我要是认真肯定能做好」的面子。今天只写个 60 分的烂开头，敢不敢？',
    relationship: '别人会不会因为你拒绝而不高兴，那是他的事；你把底线说清楚，才是你的事。',
    anxiety: '太盯着「别人怎么看我」，世界就变成考场了。把注意力挪回眼前能做的一件小事，马上轻一半。',
    career_meaning: '天天只跟人比谁爬得高，确实越干越累。最近有没有哪件小事，做完让你觉得真的帮到了谁？',
    inferiority: '觉得自己还有欠缺很正常，拿它当借口躲在场边才亏。不完美也可以先上场。',
    anger: '发火有时候是觉得讲道理没用，想一下子压住局面。如果不靠发火，你最想把哪条界线划清楚？',
    general: '先别管以前怎么变成这样，就看手里现有的牌，今天你能自己决定的一小步是什么？',
  },
  rogers: {
    sleep_phone: '困得不行还强撑着划屏幕，听起来你今天真的太累了，只是舍不得连这点安静时间也交出去。',
    dream: '刚醒来心里空落落的那一下一定挺不好受。先别急着找答案，此刻最明显的感受是什么？',
    procrastination: '一边催自己快点动，一边又实在提不起劲，自己跟自己打架才最耗神。今晚先别骂自己了。',
    relationship: '那么在意别人舒不舒服，却把自己的委屈一再往后排，这样久了谁都会想逃。',
    anxiety: '整个人像一直绷着一根弦，一定很累。先慢半拍，此刻最让你放不下的担心是哪一件？',
    career_meaning: '外面看着一切正常，里面却越来越觉得「这不是我」，这种错位感其实挺孤单的。',
    inferiority: '你对自己太苛刻了。如果换作你最好的朋友这样跟你说，你会怎么回他？',
    anger: '能把这股委屈和火气直接说出来挺难得的，平时憋着一定更难受。',
    general: '听得出这件事让你来回拉扯了挺久。在这不用急着表现得理性，先把最真实的感受说出来就行。',
  },
  frankl: {
    sleep_phone: '越逼自己「赶紧睡」越清醒。不如换个问法：明天醒来，有没有哪怕一件小事是你有点期待的？',
    dream: '夜晚反复冒出来的画面，有时是在提醒你：白天的忙碌里，是不是漏掉了某个真正在乎的人或事？',
    procrastination: '一件事只剩「不得不做」，谁都会拖。要是做成它能帮到某个人，或者照亮以后的自己，感觉会不一样。',
    relationship: '别人怎么反应你控制不了，但你完全可以决定自己用什么姿态站在对方对面，既清醒又不失体面。',
    anxiety: '别跟紧张硬碰硬，干脆跟自己说「行吧，手心出汗我也照样做完」，焦虑反而泄气了。',
    career_meaning: '忙却发空最磨人。意义很少是空想出来的，往往是在你认真为某件具体的事负责时冒出来的。',
    inferiority: '人的分量不在比别人强多少，而在眼前这份责任和善意，只有你能按你的方式去接。',
    anger: '会生气说明你心里还有是非感。别让别人的失态，反过来决定你接下来要成为什么样的人。',
    general: '处境未必能立刻改掉，但怎么回应这一刻，方向盘还在你手里。你希望半年后的自己怎么看今天这一步？',
  },
};

const CHIME_REPLIES: Record<MasterId, Partial<Record<MasterId, string[]>>> = {
  freud: {
    adler: [
      '老阿德勒又急着开行动清单了。要是不弄明白心里到底在别扭什么，明天换个壳还得卡住。',
      '说得轻巧。很多时候人不是不懂那一步，是一迈出去就碰到心里最不愿承认的脆弱。',
    ],
    jung: [
      '荣格讲得挺有画面感，但我还是想拉回现实问一句：你最想避开的那个人，到底是谁？',
      '别光看意象美，刺痛你的那个具体念头其实就在嘴边。',
    ],
    rogers: [
      '先缓口气没错，不过等稍微松下来，还是得诚实看看自己到底在躲什么。',
    ],
    frankl: [
      '谈意义很提气，但心里那股憋屈没说完，人很难真往前迈。',
    ],
  },
  jung: {
    freud: [
      '老弗总爱往回翻旧账。其实这种不舒服不一定是坏事，倒像你被压着的那一半在催你换种活法。',
      '弗洛伊德抓得准，不过我觉得不必只盯着创伤，它更像在提醒你别再一直戴着面具硬撑。',
    ],
    adler: [
      '阿德勒的小步骤很实用，但夜里发空的时候，人缺的往往不是一张待办清单。',
      '动起来当然好，前提是别动着动着又是在演别人眼里的「标准答案」。',
    ],
    rogers: [
      '同意罗杰斯，先别急着修好自己，有时候陪那股别扭坐一会儿，答案自己会露头。',
    ],
    frankl: [
      '弗兰克尔说到点子上了，不过真正在乎的东西，往往先从心里隐约的不甘冒出来。',
    ],
  },
  adler: {
    freud: [
      '老弗又把重点放在反复琢磨顾虑上了。与其一直追问在怕什么，不如看看你现在不动，其实顺手躲掉了什么麻烦？',
      '分析得挺细，但光看清顾虑还不够——今天这一步跨不跨出去，决定权还是在你此刻手里。',
    ],
    jung: [
      '荣格的比喻很好听，可聊完比喻如果不挑一件 5 分钟能干的小事试一下，明天还是原地打转。',
      '听起来挺有画面感，但落地一句话：你打算先替自己划清哪一条界线？',
    ],
    rogers: [
      '先接住情绪我赞成，不过缓过气来以后，迈出一小步其实比一直想更能让人踏实。',
    ],
    frankl: [
      '这点我跟弗兰克尔很合拍——把眼睛从自己身上移开一寸，看看能帮到谁，马上就不内耗了。',
    ],
  },
  rogers: {
    freud: [
      '弗洛伊德拆得很犀利，但我怕听完你会更紧绷。其实你没做错什么，只是这段时间太耗神了。',
    ],
    adler: [
      '阿德勒给的办法挺干脆，只是如果此刻你连一小步都迈不动，先允许自己停一晚也没关系。',
    ],
    jung: [
      '荣格说得挺贴切，戴着面具撑一天，夜里想做回自己太正常了。',
    ],
    frankl: [
      '弗兰克尔看得远，但我更想先确认：你现在心里有没有稍微松一点？',
    ],
  },
  frankl: {
    freud: [
      '弗洛伊德看清了背后的拉扯，但我觉得只盯住过去还不够——哪怕带着这点顾虑，你依然能决定接下来站在哪一边。',
    ],
    adler: [
      '阿德勒说的行动我举双手赞成，再补半句：挑那件对你真正有分量的小事去做，别为了忙而忙。',
    ],
    jung: [
      '向内看见自己很好，只是有时候推开门去做一件具体的事，心里的结松得更快。',
    ],
    rogers: [
      '罗杰斯给了你喘息的空间，等站稳了，不妨想想眼下哪件事值得你认真回它一句。',
    ],
  },
};

export function generateDemoReply(options: {
  master: MasterProfile;
  userMessage: string;
  mode: ChatMode;
  roleTag?: SpeakerRoleTag;
  previousSpeakers: Array<{ id: MasterId; shortName: string }>;
  isDebate?: boolean;
  debateRound?: number;
}): string {
  const theme = detectTheme(options.userMessage);
  const round = options.debateRound ?? 0;

  if ((options.roleTag === 'chime' || options.isDebate) && options.previousSpeakers.length > 0) {
    const prev = options.previousSpeakers[options.previousSpeakers.length - 1]!;
    const pool = CHIME_REPLIES[options.master.id][prev.id];
    if (pool && pool.length > 0) {
      return pool[round % pool.length]!;
    }
  }

  if (options.isDebate) {
    const debateLines: Record<MasterId, string[]> = {
      freud: [
        '我还是那句话：不把真正别扭的地方说透，换多少新方法过两天还是会打回原形。',
        '你看，越是急着翻篇的话题，心里往往越没过去。刚才哪句最让你想反驳？',
      ],
      jung: [
        '其实咱们谁也不用说服谁。白天讲效率、夜里讲感受，把两边都请上桌才不至于老内耗。',
        '别急着找标准答案，刚才聊的几句里，哪一句在你脑子里留了个画面？',
      ],
      adler: [
        '理论吵再多也没用，最简单的检验：关掉屏幕后十分钟，你愿意先动哪一件小事？',
        '分清楚哪块归别人、哪块归自己，省下来的精力够你干成不少事了。',
      ],
      rogers: [
        '几位争得挺热闹，我倒是更关心当事人：听了一圈，哪句话让你觉得「哎，说到我心里了」？',
        '别被这么多观点压着走，你自己的直觉其实比我们谁都靠谱。',
      ],
      frankl: [
        '说到底，分析过去和拆解步骤都是工具，真正推着人往前的还是那句「我觉得这事值得」。',
        '不用等想通全部再出发，挑一件你认领的小事认真做完，答案常在半路上出现。',
      ],
    };
    const arr = debateLines[options.master.id];
    return arr[round % arr.length]!;
  }

  return LEAD_REPLIES[options.master.id][theme];
}
