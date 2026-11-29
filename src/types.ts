export type DomainId = 'psychology' | 'philosophy' | 'literature';

export type RoomId = DomainId | 'crossover';

export type MasterId = string;

export type ChatMode = 'roundtable' | 'parallel';

export type ThinkingTier = 'quick' | 'balanced' | 'deep';

export type ProviderKind = 'demo' | 'gemini' | 'openai';

export type SpeakerRoleTag = 'lead' | 'chime' | 'direct' | 'parallel' | 'expand';

export type SafetyTier = 'safe' | 'clarify' | 'crisis';

export type RoundStatus = 'complete' | 'partial' | 'failed' | 'blocked';

export interface ReplyQuoteRef {
  shortName: string;
  excerpt: string;
  turnId?: string;
}

export interface PinnedQuoteInput {
  turnId?: string;
  speakerName: string;
  content: string;
  note?: string;
}

export interface TargetTurnRef {
  turnId: string;
  masterId?: MasterId;
  shortName: string;
  content: string;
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

export interface HistoryItem {
  role: 'user' | 'master' | 'crisis' | 'clarify';
  turnId?: string;
  masterId?: MasterId;
  masterName?: string;
  content: string;
}

export interface ProviderConfig {
  provider: ProviderKind;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}

export interface MasterTurnResult {
  turnId: string;
  masterId: MasterId;
  masterName: string;
  shortName: string;
  school: string;
  domain: DomainId;
  livingAuthor?: boolean;
  accentColor: string;
  monogram: string;
  avatar?: string;
  content: string;
  respondingTo: string[];
  replyTo?: ReplyQuoteRef;
  roleTag?: SpeakerRoleTag;
  stanceLabel?: string;
  providerUsed: ProviderKind;
  isFallback?: boolean;
  error?: string;
}

export interface CrisisResource {
  region: string;
  label: string;
  contact: string;
}

export interface SafetyAssessment {
  tier: SafetyTier;
  isFollowUp: boolean;
  reason?: string;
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
      turn: MasterTurnResult;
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
