export type VisualizerTheme =
  | 'beacon'
  | 'cosmic'
  | 'botanical'
  | 'harmonic'
  | 'lattice'
  | 'sanctuary'
  | 'lotus';

export type AudioCueType =
  | 'create'
  | 'use'
  | 'pin'
  | 'list'
  | 'delete'
  | 'remember'
  | 'visualizer'
  | 'call_start'
  | 'call_end'
  | 'command';

export type MemoryCategory =
  | 'fact'
  | 'preference'
  | 'goal'
  | 'person'
  | 'event'
  | 'pinned';

export type CompanionTone =
  | 'warm_best_friend'
  | 'playful_energetic'
  | 'calm_grounding'
  | 'sharp_strategist';

export interface ProgramDoc {
  id: string;
  ownerId: string;
  name: string;
  slug: string;
  description: string;
  instructions: string;
  pinnedFromText: string;
  visualizerTheme: VisualizerTheme;
  usageCount: number;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MemoryDoc {
  id: string;
  ownerId: string;
  content: string;
  category: MemoryCategory;
  importance: number;
  pinned: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MessageDoc {
  id: string;
  ownerId: string;
  role: 'user' | 'nang';
  text: string;
  visualizerTheme: VisualizerTheme;
  visualizerLabel: string;
  programName: string;
  audioCue: string;
  isPinned: boolean;
  pinnedProgramId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TrainingConfigDoc {
  ownerId: string;
  companionName: string;
  tone: CompanionTone;
  coreDirectives: string;
  traits: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TrainingExampleDoc {
  id: string;
  ownerId: string;
  userPrompt: string;
  idealResponse: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EffectBubble {
  id: string;
  label: string;
  cue: AudioCueType;
  theme: VisualizerTheme;
  iconName:
    | 'sparkles'
    | 'pin'
    | 'play'
    | 'trash'
    | 'list'
    | 'brain'
    | 'phone'
    | 'waveform'
    | 'plus';
  createdAt: number;
}

export interface NangChatApiResponse {
  reply: string;
  visualizerTheme: VisualizerTheme;
  visualizerLabel: string;
  newMemories: Array<{
    content: string;
    category: MemoryCategory;
    importance: number;
  }>;
}
