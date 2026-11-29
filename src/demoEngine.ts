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
  if (/意义|空虚|迷茫|工作|职业|倦怠|辞职|体面|成功|meaning|burnout|career/.test(t)) return 'career_meaning';
  if (/自卑|不如|嫉妒|比较|羞耻|不够好|配不上|inferior|shame/.test(t)) return 'inferiority';
  if (/愤怒|生气|火大|爆发|不甘|anger|angry/.test(t)) return 'anger';
  return 'general';
}

const LEAD_REPLIES: Partial<Record<MasterId, Record<Theme, string>>> = {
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
    general: '你心里像有两个人在拔河，一个讲道理，一个不肯点头。别急着让谁赢，先听听不肯点头那个说什么。',
  },
  adler: {
    sleep_phone: '两点还不肯入睡，往往是在延迟明天的开始——至少此刻，时间还完全由你支配。今晚不妨试试把手机放在床边触手不及的地方。',
    dream: '梦常是白日情绪的排演，不必在其中过度停留。醒来之后，眼下你最希望处理好的是哪一件现实事务？',
    procrastination: '迟迟不开始，确实能替你保住「若认真做一定能做好」的体面。试着先交出一份坦诚的初稿，不必等自己毫无瑕疵。',
    relationship: '他人是否因为你的拒绝而不快，那是他的课题；把自己的边界温和而清楚地表达出来，才是你能负责的部分。',
    anxiety: '过度盯着他人的目光，关系就会变成考场。把注意力放回眼前能为合作做出的那一步，心里会踏实许多。',
    career_meaning: '只把目光放在与人比较高下上，人很快就会疲惫。最近有没有哪件事，完成后让你觉得切实帮到了别人？',
    inferiority: '感到自己尚有欠缺是人之常情，唯有把它当作退场的理由才会困住自己。带着不完美参与进来，本身就需要勇气。',
    anger: '动怒有时是因为觉得平心静气难以奏效，想借声势稳住局面。若不靠发火，你最想在关系里确立哪条界线？',
    general: '过去的经历已无法改写，重要的是你打算如何运用此刻手里的条件。今天在关系或工作里，你愿意先迈出哪一步？',
  },
  rogers: {
    sleep_phone: '困得不行还强撑着划屏幕，听起来你今天真的太累了，只是舍不得连这点安静时间也交出去。',
    dream: '刚醒来心里空落落的那一下一定挺不好受。先别急着找答案，此刻最明显的感受是什么？',
    procrastination: '一边催自己快点动，一边又实在提不起劲，自己跟自己打架才最耗神。今晚先别苛责自己了。',
    relationship: '那么在意别人舒不舒服，却把自己的委屈一再往后排，这样久了谁都会疲惫。',
    anxiety: '整个人像一直绷着一根弦，一定很累。先慢半拍，此刻最让你放不下的担心是哪一件？',
    career_meaning: '外面看着一切正常，里面却越来越觉得「这不是我」，这种错位感其实挺孤单的。',
    inferiority: '你对自己太苛刻了。如果换作你最好的朋友这样跟你说，你会怎么回他？',
    anger: '能把这股委屈和火气直接说出来挺难得的，平时憋着一定更难受。',
    general: '听得出这件事让你来回拉扯了挺久。在这不必急着表现得理性，先把最真实的感受说出来就行。',
  },
  frankl: {
    sleep_phone: '越逼自己「赶紧睡」越清醒。不如换个问法：明天醒来，有没有哪怕一件小事是你有点期待的？',
    dream: '夜晚反复冒出来的画面，有时是在提醒你：白天的忙碌里，是不是漏掉了某个真正在乎的人或事？',
    procrastination: '一件事只剩「不得不做」，谁都会拖。要是做成它能帮到某个人，或者照亮以后的自己，感觉会不一样。',
    relationship: '别人怎么反应你控制不了，但你完全可以决定自己用什么姿态站在对方对面，既清醒又不失体面。',
    anxiety: '别跟紧张硬碰硬，哪怕带着手心出汗照样把眼前该做的事做完，焦虑反而会自己退后。',
    career_meaning: '忙却发空最磨人。意义很少是空想出来的，往往是在你认真为某件具体的事负责时浮现出来的。',
    inferiority: '人的分量不在比别人强多少，而在眼前这份责任和善意，只有你能按你的方式去承接。',
    anger: '会生气说明你心里还有是非感。别让别人的失态，反过来决定你接下来要成为什么样的人。',
    general: '处境未必能立刻改掉，但怎么回应这一刻，方向盘仍在你手里。你希望半年后的自己怎么看今天这一步？',
  },
};

const CHIME_REPLIES: Partial<Record<MasterId, Partial<Record<MasterId, string[]>>>> = {
  freud: {
    adler: [
      '阿德勒又急着谈下一步行动了。可如果不看清心里真正反复阻抗的那一点，换个场合还是会原地停步。',
      '道理听起来干脆，但人迟疑往往不是不懂怎么做，而是迈出那一步就会碰到最不愿承认的脆弱。',
    ],
    jung: [
      '荣格的画面很有韵味，不过我想拉回眼前的现实：你最不想面对其评价的那个人，究竟是谁？',
      '象征固然迷人，可真正刺痛你的那个具体念头，其实离话头并不远。',
    ],
  },
  jung: {
    freud: [
      '弗洛伊德习惯回到过去寻找原因。可眼下的不适未必只是旧伤，它也可能在提醒你换一种更完整的生活方式。',
      '弗洛伊德看得很准，不过我更愿意把它视作一个信号：被日常角色遮蔽的那一半，正在请求被听见。',
    ],
    adler: [
      '阿德勒给出的现实步骤很清晰，但夜深人静时的空落感，往往不是一张待办清单能填平的。',
    ],
  },
  adler: {
    freud: [
      '弗洛伊德总是把视线停留在顾虑的来历上。不妨换个角度问：此刻维持现状，其实替你避开了什么风险？',
      '看清顾虑当然有益，但真正松动局面的，往往是你此刻愿意迈出的那一步。',
    ],
    jung: [
      '荣格的比喻很耐人寻味，不过若只停留在内在意象里，现实中的关系并不会自己松动。',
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
  const { master } = options;
  const theme = detectTheme(options.userMessage);
  const round = options.debateRound ?? 0;

  // Chime or debate reply targeting previous speaker
  if ((options.roleTag === 'chime' || options.isDebate) && options.previousSpeakers.length > 0) {
    const prev = options.previousSpeakers[options.previousSpeakers.length - 1]!;
    const pool = CHIME_REPLIES[master.id]?.[prev.id];
    if (pool && pool.length > 0) {
      return pool[round % pool.length]!;
    }
    const tension = master.tensions[prev.id];
    if (tension) {
      const q = master.signatureQuestions[round % master.signatureQuestions.length] ?? '';
      return `${prev.shortName}刚才的判断很有意思，不过换作我的视角会多留意另一面：${tension}${q ? ` ${q}` : ''}`;
    }
    const example = master.chatExamples[round % master.chatExamples.length];
    if (example) {
      return `接着${prev.shortName}刚才的话补一句：${example}`;
    }
  }

  if (options.isDebate) {
    const q = master.signatureQuestions[round % master.signatureQuestions.length];
    const ex = master.chatExamples[(round + 1) % master.chatExamples.length];
    if (round % 2 === 0 && ex) return ex;
    if (q) return q;
  }

  const themed = LEAD_REPLIES[master.id]?.[theme];
  if (themed) return themed;

  // Tailored offline fallback for all 35 newly added figures across psychology, philosophy, and literature
  const examples = master.chatExamples;
  const questions = master.signatureQuestions;
  const seed = (options.userMessage.length + round) % Math.max(1, examples.length);
  if (examples[seed]) return examples[seed]!;
  if (questions[0]) return questions[0]!;
  return `${master.tagline}。`;
}
