export type ProviderPresetId =
  | 'gemini'
  | 'openrouter'
  | 'openai'
  | 'groq'
  | 'mistral'
  | 'custom';

export type AdapterKind = 'gemini-native' | 'openai-compatible';

export type KeyStatus = 'ready' | 'cooldown' | 'invalid' | 'no-vision' | 'error';

export type ThinkingEffort = 'default' | 'none' | 'minimal' | 'low' | 'medium' | 'high';

export interface RateLimitSnapshot {
  limitRequests?: string;
  remainingRequests?: string;
  limitTokens?: string;
  remainingTokens?: string;
  note?: string;
  updatedAt: number;
}

export interface ModelOption {
  id: string;
  contextLength?: number;
  isFree?: boolean;
  limitNote?: string;
}

export interface ApiKeyEntry {
  id: string;
  label: string;
  provider: ProviderPresetId;
  adapter: AdapterKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  thinkingEffort: ThinkingEffort;
  enabled: boolean;
  status: KeyStatus;
  cooldownUntil: number | null;
  lastError: string | null;
  rateLimit?: RateLimitSnapshot | null;
  successCount: number;
  errorCount: number;
}

export type CsvPlatform = 'adobe' | 'general';

export type ContentType = 'auto' | 'photo' | 'illustration' | 'vector' | 'video';

export type ProcessingSpeed = 1 | 2 | 4;

export interface GenerationSettings {
  platform: CsvPlatform;
  minTitleLength: number;
  maxTitleLength: number;
  descriptionLength: number;
  keywordsCount: number;
  contentType: ContentType;
  processingSpeed: ProcessingSpeed;
  previewMaxEdge: 512 | 768 | 1024 | 1280;
  useBom: boolean;
  autoRetryFailed: boolean;
}

export type AssetStatus =
  | 'compressing'
  | 'queued'
  | 'processing'
  | 'done'
  | 'error'
  | 'unsupported';

export interface AssetItem {
  id: string;
  file: File;
  filename: string;
  mimeType: string;
  originalSize: number;
  compressedSize: number | null;
  width: number | null;
  height: number | null;
  previewUrl: string | null;
  previewBase64: string | null;
  previewMime: string;
  status: AssetStatus;
  error: string | null;
  usedKeyLabel: string | null;
  processingStartedAt?: number | null;
  processingNote?: string | null;
  title: string;
  description: string;
  keywords: string[];
  category: number | null;
  releases: string;
}

export interface ParsedMetadata {
  title: string;
  description: string;
  keywords: string[];
  category: number | null;
}

export interface CsvValidationIssue {
  assetId: string;
  filename: string;
  severity: 'error' | 'warning';
  field: 'filename' | 'title' | 'keywords' | 'category' | 'csv';
  message: string;
}

export interface CsvExportChunk {
  name: string;
  content: string;
  rowCount: number;
  byteSize: number;
}
