import type { ApiKeyEntry, GenerationSettings, ModelOption, ProviderPresetId } from '../types';

const KEYS_STORAGE_KEY = 'stockmeta.apiKeys.v1';
const SETTINGS_STORAGE_KEY = 'stockmeta.settings.v1';
const MODELS_CACHE_KEY = 'stockmeta.fetchedModels.v1';

export const DEFAULT_SETTINGS: GenerationSettings = {
  platform: 'adobe',
  minTitleLength: 40,
  maxTitleLength: 70,
  descriptionLength: 160,
  keywordsCount: 49,
  contentType: 'auto',
  processingSpeed: 2,
  previewMaxEdge: 768,
  useBom: true,
  autoRetryFailed: false,
};

export function loadApiKeys(): ApiKeyEntry[] {
  try {
    const raw = localStorage.getItem(KEYS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => {
      const rec = item as Partial<ApiKeyEntry>;
      const status =
        rec.status === 'invalid' || rec.status === 'no-vision' ? rec.status : 'ready';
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
        status,
        cooldownUntil: null,
        lastError: status === 'no-vision' ? (rec.lastError ?? null) : null,
        rateLimit: rec.rateLimit ?? null,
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

export function loadFetchedModels(): Partial<Record<ProviderPresetId, ModelOption[]>> {
  try {
    const raw = localStorage.getItem(MODELS_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Partial<Record<ProviderPresetId, ModelOption[]>> = {};
    for (const [provider, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue;
      result[provider as ProviderPresetId] = list
        .map((entry): ModelOption | null => {
          if (typeof entry === 'string') return entry.trim() ? { id: entry.trim() } : null;
          if (entry && typeof entry === 'object' && typeof (entry as ModelOption).id === 'string') {
            const opt = entry as ModelOption;
            return {
              id: opt.id.trim(),
              contextLength: typeof opt.contextLength === 'number' ? opt.contextLength : undefined,
              isFree: typeof opt.isFree === 'boolean' ? opt.isFree : undefined,
              limitNote: typeof opt.limitNote === 'string' ? opt.limitNote : undefined,
            };
          }
          return null;
        })
        .filter((entry): entry is ModelOption => entry !== null && entry.id.length > 0);
    }
    return result;
  } catch {
    return {};
  }
}

export function saveFetchedModels(cache: Partial<Record<ProviderPresetId, ModelOption[]>>): void {
  localStorage.setItem(MODELS_CACHE_KEY, JSON.stringify(cache));
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '(no key)';
  if (trimmed.length <= 10) return `${trimmed.slice(0, 3)}...`;
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
}
