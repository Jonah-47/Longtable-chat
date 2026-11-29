export type MasterId = 'freud' | 'jung' | 'adler' | 'rogers' | 'frankl';

export type ChatMode = 'roundtable' | 'parallel';

export type ProviderKind = 'demo' | 'gemini' | 'openai';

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
  tensions: Partial<Record<MasterId, string>>;
  antiPatterns: string[];
}

export interface HistoryItem {
  role: 'user' | 'master' | 'crisis';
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
  masterId: MasterId;
  masterName: string;
  shortName: string;
  school: string;
  accentColor: string;
  monogram: string;
  content: string;
  respondingTo: string[];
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
      masterId: MasterId;
      shortName: string;
    }
  | {
      type: 'speaker_done';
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
      masterId?: MasterId;
      shortName?: string;
    }
  | {
      type: 'done';
    };
