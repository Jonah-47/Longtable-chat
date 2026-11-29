export type MasterId = 'freud' | 'jung' | 'adler' | 'rogers' | 'frankl';

export type ChatMode = 'roundtable' | 'parallel';

export type ProviderKind = 'demo' | 'gemini' | 'openai';

export type SpeakerRoleTag = 'lead' | 'chime' | 'direct' | 'parallel';

export interface ReplyQuoteRef {
  shortName: string;
  excerpt: string;
  turnId?: string;
}

export interface MasterProfile {
  id: MasterId;
  name: string;
  shortName: string;
  englishName: string;
  years: string;
  school: string;
  tagline: string;
  defaultActive: boolean;
  monogram: string;
  accentColor: string;
  aliases: string[];
  coreConcepts: string[];
  signatureQuestions: string[];
  voiceStyle: string;
  chatAngle: string;
  chatExamples: string[];
  tensions: Partial<Record<MasterId, string>>;
  antiPatterns: string[];
}

export interface HistoryItem {
  role: 'user' | 'master' | 'crisis';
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
  accentColor: string;
  monogram: string;
  content: string;
  respondingTo: string[];
  replyTo?: ReplyQuoteRef;
  roleTag?: SpeakerRoleTag;
  providerUsed: ProviderKind;
  isFallback?: boolean;
  error?: string;
}

export interface CrisisResource {
  region: string;
  label: string;
  contact: string;
}

export type StreamEvent =
  | {
      type: 'meta';
      speakers: MasterId[];
      mode: ChatMode;
      isDebate?: boolean;
      mentionedMasters?: MasterId[];
    }
  | {
      type: 'speaker_start';
      turnId: string;
      masterId: MasterId;
      shortName: string;
      roleTag?: SpeakerRoleTag;
      replyTo?: ReplyQuoteRef;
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
    };
