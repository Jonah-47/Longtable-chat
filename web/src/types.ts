export type DomainId = 'psychology' | 'philosophy' | 'literature';
export type RoomId = DomainId | 'crossover';
export type MasterId = string;
export type ChatMode = 'roundtable' | 'parallel';
export type ThinkingTier = 'quick' | 'balanced' | 'deep';
export type ThemeChoice = 'paper' | 'vienna';
export type ProviderKind = 'demo' | 'gemini' | 'openai';
export type SafetyState = 'none' | 'clarify' | 'crisis';
export type RoundStatus = 'complete' | 'partial' | 'failed' | 'blocked';
export type SpeakerRoleTag = 'lead' | 'chime' | 'direct' | 'parallel' | 'expand';

export interface ReplyQuoteRef {
  shortName: string;
  excerpt: string;
  turnId?: string;
}

export interface AvatarCredit {
  author: string;
  year: string;
  license: string;
  sourceUrl: string;
  modifications: string;
}

export interface RoomPreset {
  id: string;
  label: string;
  masterIds: MasterId[];
}

export interface RoomProfile {
  id: RoomId;
  name: string;
  englishName: string;
  subtitle: string;
  description: string;
  domain: RoomId;
  defaultMasterIds: MasterId[];
  starterPrompts: string[];
  disclaimer: string;
  presets?: RoomPreset[];
}

export interface SalonProfile {
  id: string;
  roomId: RoomId;
  featured?: boolean;
  title: string;
  subtitle: string;
  masterIds: MasterId[];
  openingQuestion: string;
  followUpHint?: string;
  tensionNote?: string;
}

export interface MasterProfile {
  id: MasterId;
  domain: DomainId;
  name: string;
  shortName: string;
  englishName: string;
  years: string;
  school: string;
  tagline: string;
  defaultActive: boolean;
  livingAuthor?: boolean;
  notableWorks: string[];
  monogram: string;
  avatar: string;
  avatarCredit?: AvatarCredit;
  accentColor: string;
  aliases: string[];
  coreConcepts: string[];
  signatureQuestions: string[];
  voiceStyle: string;
  chatAngle: string;
  chatExamples: string[];
  tensions: Partial<Record<string, string>>;
  antiPatterns: string[];
}

export interface CrisisResource {
  region: string;
  label: string;
  contact: string;
}

export interface SessionItem {
  id?: string;
  role: 'user' | 'master' | 'divider' | 'crisis' | 'clarify';
  turnId?: string;
  masterId?: MasterId;
  masterName?: string;
  shortName?: string;
  school?: string;
  domain?: DomainId;
  livingAuthor?: boolean;
  accentColor?: string;
  monogram?: string;
  avatar?: string;
  content: string;
  respondingTo?: string[];
  replyTo?: ReplyQuoteRef;
  roleTag?: SpeakerRoleTag;
  stanceLabel?: string;
  resources?: CrisisResource[];
  interrupted?: boolean;
}

export interface PinnedQuote {
  id: string;
  turnId: string;
  masterId?: MasterId;
  speakerName: string;
  school?: string;
  avatar?: string;
  monogram?: string;
  content: string;
  note?: string;
  pinnedAt: number;
}

export interface PartialRecoveryState {
  lastMessage: string;
  missingSpeakers: MasterId[];
  targetTurnId?: string;
  isDebate?: boolean;
}

export interface ChatSession {
  id: string;
  roomId: RoomId;
  title: string;
  updatedAt: number;
  seatedMasterIds: MasterId[];
  salonId?: string;
  salonTitle?: string;
  lastTopic?: string;
  debateCount?: number;
  pinnedQuotes: PinnedQuote[];
  sessionSummary?: string;
  partialRecovery?: PartialRecoveryState | null;
  items: SessionItem[];
}

export interface AppPreferences {
  currentRoomId: RoomId;
  roomActiveMasterIds: Record<RoomId, MasterId[]>;
  mode: ChatMode;
  thinkingTier: ThinkingTier;
  theme: ThemeChoice;
  browserSafetyState: SafetyState;
  provider: ProviderKind;
  providerExplicitlyChosen: boolean;
  geminiModel: string;
  openaiModel: string;
  openaiBaseUrl: string;
}

export interface ServerConfig {
  hasServerGeminiKey: boolean;
  hasServerOpenAiKey: boolean;
  defaultGeminiModel: string;
  defaultOpenAiModel: string;
  defaultOpenAiBaseUrl: string;
  requiresPasscode: boolean;
  isPublicDeployment: boolean;
  disclaimer: string;
}

export interface LiveStreamingTurn {
  turnId: string;
  masterId: MasterId;
  shortName: string;
  roleTag?: SpeakerRoleTag;
  stanceLabel?: string;
  replyTo?: ReplyQuoteRef;
  text: string;
}

export type StreamEvent =
  | {
      type: 'meta';
      roomId?: RoomId;
      speakers: MasterId[];
      mode: ChatMode;
      isDebate?: boolean;
      mentionedMasters?: MasterId[];
      thinkingTier?: ThinkingTier;
      expandTurn?: boolean;
    }
  | {
      type: 'speaker_start';
      turnId: string;
      masterId: MasterId;
      shortName: string;
      roleTag?: SpeakerRoleTag;
      replyTo?: ReplyQuoteRef;
      stanceLabel?: string;
    }
  | {
      type: 'speaker_delta';
      turnId: string;
      masterId: MasterId;
      text: string;
    }
  | {
      type: 'speaker_done';
      turnId: string;
      turn: SessionItem & { turnId: string; masterId: MasterId };
    }
  | {
      type: 'safety_clarify';
      content: string;
      resources: CrisisResource[];
    }
  | {
      type: 'crisis';
      content: string;
      resources: CrisisResource[];
    }
  | {
      type: 'error';
      message: string;
      turnId?: string;
      masterId?: MasterId;
      shortName?: string;
    }
  | {
      type: 'done';
      roundStatus?: RoundStatus;
      missingSpeakers?: MasterId[];
    };
