import type { ApiKeyEntry, GenerationSettings, ProviderPresetId } from '../types';

const KEYS_STORAGE_KEY = 'stockmeta.apiKeys.v1';
const SETTINGS_STORAGE_KEY = 'stockmeta.settings.v1';
const MODELS_CACHE_KEY = 'stockmeta.fetchedModels.v1';

export const DEFAULT_SETTINGS: GenerationSettings = {
  platform: 'adobe',
  minTitleLength: 50,
  maxTitleLength: 90,
  descriptionLength: 160,
  keywordsCount: 49,
  contentType: 'auto',
  processingSpeed: 2,
  previewMaxEdge: 768,
  useBom: true,
};

export function loadApiKeys(): ApiKeyEntry[] {
  try {
    const raw = localStorage.getItem(KEYS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => {
      const rec = item as Partial<ApiKeyEntry>;
      return {
        id: String(rec.id ?? crypto.randomUUID()),
        label: String(rec.label ?? 'Key'),
        provider: rec.provider ?? 'gemini',
        adapter: rec.adapter ?? (rec.provider === 'gemini' ? 'gemini-native' : 'openai-compatible'),
        baseUrl: String(rec.baseUrl ?? ''),
        apiKey: String(rec.apiKey ?? ''),
        model: String(rec.model ?? ''),
        thinkingEffort: rec.thinkingEffort ?? 'default',
        enabled: rec.enabled !== false,
        status: rec.status === 'invalid' ? 'invalid' : 'ready',
        cooldownUntil: null,
        lastError: null,
        successCount: Number(rec.successCount ?? 0),
        errorCount: Number(rec.errorCount ?? 0),
      };
    });
  } catch {
    return [];
  }
}

export function saveApiKeys(keys: ApiKeyEntry[]): void {
  localStorage.setItem(KEYS_STORAGE_KEY, JSON.stringify(keys));
}

export function loadSettings(): GenerationSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<GenerationSettings>;
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: GenerationSettings): void {
  localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
}

export function loadFetchedModels(): Partial<Record<ProviderPresetId, string[]>> {
  try {
    const raw = localStorage.getItem(MODELS_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Partial<Record<ProviderPresetId, string[]>>;
  } catch {
    return {};
  }
}

export function saveFetchedModels(cache: Partial<Record<ProviderPresetId, string[]>>): void {
  localStorage.setItem(MODELS_CACHE_KEY, JSON.stringify(cache));
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '(no key)';
  if (trimmed.length <= 10) return `${trimmed.slice(0, 3)}...`;
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
}
