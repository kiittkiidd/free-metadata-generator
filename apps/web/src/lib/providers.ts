import type {
  AdapterKind,
  ApiKeyEntry,
  ModelOption,
  ProviderPresetId,
  RateLimitSnapshot,
  ThinkingEffort,
} from '../types';
import { parseRetryAfterMs } from './keyPool';

export const THINKING_EFFORT_OPTIONS: readonly { value: ThinkingEffort; label: string }[] = [
  { value: 'default', label: 'Default (auto)' },
  { value: 'none', label: 'None' },
  { value: 'minimal', label: 'Minimal' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

export interface ProviderPreset {
  id: ProviderPresetId;
  label: string;
  adapter: AdapterKind;
  defaultBaseUrl: string;
  defaultModel: string;
  suggestedModels: string[];
  keyHint: string;
  keyPortalUrl?: string;
  limitsUrl?: string;
  corsNote: string;
}

export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'gemini',
    label: 'Gemini',
    adapter: 'gemini-native',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-3.5-flash-lite',
    suggestedModels: [
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-flash-lite-latest',
      'gemini-3.5-flash',
      'gemma-4-26b-a4b-it',
      'gemini-flash-latest',
    ],
    keyHint: 'AQ.... or AIza...',
    keyPortalUrl: 'https://aistudio.google.com/app/apikey',
    corsNote: 'Works directly from browser. Vision models only on Fetch.',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openrouter/free',
    suggestedModels: [
      'openrouter/free',
      'google/gemini-2.5-flash-lite',
      'google/gemini-2.5-flash',
      'openai/gpt-4o-mini',
      'qwen/qwen2.5-vl-72b-instruct',
    ],
    keyHint: 'sk-or-v1-...',
    keyPortalUrl: 'https://openrouter.ai/keys',
    corsNote: 'openrouter/free auto-picks a free vision model. Text-only models are filtered out.',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o'],
    keyHint: 'sk-...',
    keyPortalUrl: 'https://platform.openai.com/api-keys',
    corsNote: 'Requires billing-enabled OpenAI key.',
  },
  {
    id: 'groq',
    label: 'Groq',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'qwen/qwen3.8-27b',
    suggestedModels: [
      'qwen/qwen3.8-27b',
      'meta-models/muse-spark-open',
    ],
    keyHint: 'gsk_...',
    keyPortalUrl: 'https://console.groq.com/keys',
    limitsUrl: 'https://console.groq.com/settings/limits',
    corsNote: 'Free quota is shared per organization across all keys. Vision models only.',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'pixtral-12b-2409',
    suggestedModels: ['pixtral-12b-2409'],
    keyHint: 'API key...',
    keyPortalUrl: 'https://console.mistral.ai/api-keys',
    corsNote: 'Fetch keeps only models with vision enabled.',
  },
  {
    id: 'custom',
    label: 'Custom',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'http://localhost:11434/v1',
    defaultModel: 'gemma3:4b',
    suggestedModels: [],
    keyHint: 'Optional or provider key',
    corsNote: 'Any OpenAI-compatible chat/completions URL with CORS enabled.',
  },
];

export function getProviderPreset(id: ProviderPresetId): ProviderPreset {
  return PROVIDER_PRESETS.find((p) => p.id === id) ?? PROVIDER_PRESETS[0];
}

export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

export class ProviderRequestError extends Error {
  statusCode?: number;
  retryAfterMs?: number;
  isModelIncompatible?: boolean;
  isTimeout?: boolean;
  rateLimit?: RateLimitSnapshot | null;

  constructor(
    message: string,
    opts?: {
      statusCode?: number;
      retryAfterMs?: number;
      isModelIncompatible?: boolean;
      isTimeout?: boolean;
      rateLimit?: RateLimitSnapshot | null;
    },
  ) {
    super(message);
    this.name = 'ProviderRequestError';
    this.statusCode = opts?.statusCode;
    this.retryAfterMs = opts?.retryAfterMs;
    this.isModelIncompatible = opts?.isModelIncompatible;
    this.isTimeout = opts?.isTimeout;
    this.rateLimit = opts?.rateLimit;
  }
}

export function extractRetryAfterMsFromMessage(message: string): number | undefined {
  const match = message.match(/try again in\s+(\d+(?:\.\d+)?)\s*(ms|s|m)\b/i);
  if (!match) return undefined;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return undefined;
  const unit = match[2].toLowerCase();
  const rawMs = unit === 'm' ? value * 60_000 : unit === 'ms' ? value : value * 1000;
  return Math.min(Math.max(Math.ceil(rawMs) + 500, 1_000), 120_000);
}

function createRequestSignal(outerSignal: AbortSignal | undefined, timeoutMs: number) {
  const controller = new AbortController();
  let timedOut = false;

  const onOuterAbort = () => {
    controller.abort(outerSignal?.reason);
  };

  if (outerSignal) {
    if (outerSignal.aborted) {
      controller.abort(outerSignal.reason);
    } else {
      outerSignal.addEventListener('abort', onOuterAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  return {
    signal: controller.signal,
    isTimedOut: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      if (outerSignal) outerSignal.removeEventListener('abort', onOuterAbort);
    },
  };
}

export function isModelIncompatibleError(statusCode: number | undefined, message: string): boolean {
  if (statusCode !== undefined && statusCode !== 400 && statusCode !== 422 && statusCode !== 404) {
    return false;
  }
  return (
    /messages\[\d+\]\.content must be a string/i.test(message) ||
    /content must be a string/i.test(message) ||
    /expected (?:a )?string.*content/i.test(message) ||
    /does not support image/i.test(message) ||
    /image[s]? (?:input )?(?:are |is )?not supported/i.test(message) ||
    /not (?:a )?(?:vision|multimodal) model/i.test(message) ||
    /no endpoints found.*image/i.test(message) ||
    /unknown variant.*image_url/i.test(message) ||
    /cannot process image/i.test(message)
  );
}

export function extractRateLimitSnapshot(
  headers: Headers | null,
  errorText?: string,
  now = Date.now(),
): RateLimitSnapshot | null {
  const limitRequests = headers?.get('x-ratelimit-limit-requests') ?? undefined;
  const remainingRequests = headers?.get('x-ratelimit-remaining-requests') ?? undefined;
  const limitTokens = headers?.get('x-ratelimit-limit-tokens') ?? undefined;
  const remainingTokens = headers?.get('x-ratelimit-remaining-tokens') ?? undefined;

  let note: string | undefined;
  if (errorText) {
    const groqLimitMatch = errorText.match(/\(([A-Z]+)\):\s*Limit\s+(\d+)(?:,\s*Used\s+(\d+))?/i);
    if (groqLimitMatch) {
      const metric = groqLimitMatch[1].toUpperCase();
      const limit = groqLimitMatch[2];
      const used = groqLimitMatch[3];
      note = used ? `${metric} ${used}/${limit}` : `${metric} limit ${limit}`;
    }
  }

  if (!limitRequests && !remainingRequests && !limitTokens && !remainingTokens && !note) {
    return null;
  }
  return {
    limitRequests,
    remainingRequests,
    limitTokens,
    remainingTokens,
    note,
    updatedAt: now,
  };
}

function compactNumber(raw: string | undefined): string {
  if (!raw) return '';
  const num = Number(raw);
  if (!Number.isFinite(num)) return raw;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(num % 1_000_000 === 0 ? 0 : 1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(num % 1_000 === 0 ? 0 : 1)}k`;
  return String(num);
}

export function formatContextLength(contextLength?: number): string {
  if (!contextLength || !Number.isFinite(contextLength)) return '';
  if (contextLength >= 1_000_000) {
    const m = contextLength / 1_000_000;
    return `${Number.isInteger(m) ? m : Math.round(m * 10) / 10}M ctx`;
  }
  if (contextLength >= 1_000) {
    return `${Math.round(contextLength / 1_000)}k ctx`;
  }
  return `${contextLength} ctx`;
}

export function formatRateLimitSummary(rl?: RateLimitSnapshot | null): string {
  if (!rl) return '';
  const parts: string[] = [];
  if (rl.limitRequests) {
    parts.push(
      rl.remainingRequests
        ? `req ${compactNumber(rl.remainingRequests)}/${compactNumber(rl.limitRequests)}`
        : `req ${compactNumber(rl.limitRequests)}`,
    );
  }
  if (rl.limitTokens) {
    parts.push(
      rl.remainingTokens
        ? `tok ${compactNumber(rl.remainingTokens)}/${compactNumber(rl.limitTokens)}`
        : `tok ${compactNumber(rl.limitTokens)}`,
    );
  }
  if (parts.length === 0 && rl.note) {
    return rl.note;
  }
  if (rl.note) parts.push(rl.note);
  return parts.join(' / ');
}

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function extractApiErrorMessage(bodyText: string, status: number): string {
  try {
    const json = JSON.parse(bodyText) as { error?: { message?: string } | string; message?: string };
    if (typeof json.error === 'string') return json.error;
    if (json.error && typeof json.error.message === 'string') return json.error.message;
    if (typeof json.message === 'string') return json.message;
  } catch {
    // Fall through to trimmed raw text.
  }
  const compact = bodyText.replace(/\s+/g, ' ').trim().slice(0, 180);
  return compact || `HTTP ${status}`;
}

export interface VisionCallParams {
  key: ApiKeyEntry;
  prompt: string;
  imageBase64: string;
  imageMime: string;
  expectJson: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
  onRateLimit?: (snapshot: RateLimitSnapshot) => void;
}

export function buildGeminiThinkingConfig(
  model: string,
  effort: ThinkingEffort | undefined,
): Record<string, unknown> | null {
  if (!effort || effort === 'default') return null;
  if (/gemini-2\.5/i.test(model)) {
    const budgetByEffort: Record<Exclude<ThinkingEffort, 'default'>, number> = {
      none: 0,
      minimal: 256,
      low: 1024,
      medium: 4096,
      high: 8192,
    };
    return { thinkingBudget: budgetByEffort[effort] };
  }
  // Gemini 3+ models use discrete thinkingLevel strings and reject budget 0.
  const level = effort === 'none' ? 'MINIMAL' : effort.toUpperCase();
  return { thinkingLevel: level };
}

export async function callVisionProvider(params: VisionCallParams): Promise<string> {
  const {
    key,
    prompt,
    imageBase64,
    imageMime,
    expectJson,
    signal,
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
    onRateLimit,
  } = params;
  const baseUrl = normalizeBaseUrl(key.baseUrl);
  const model = key.model.trim();

  if (!baseUrl || !model) {
    throw new ProviderRequestError('Base URL and model are required.');
  }

  const reqSignal = createRequestSignal(signal, timeoutMs);
  const timeoutSec = Math.max(1, Math.round(timeoutMs / 1000));

  try {
    if (key.adapter === 'gemini-native') {
      const endpoint = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key.apiKey.trim())}`;
      const thinkingConfig = buildGeminiThinkingConfig(model, key.thinkingEffort);
      const body = {
        contents: [
          {
            parts: [
              { text: prompt },
              {
                inline_data: {
                  mime_type: imageMime,
                  data: imageBase64,
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.3,
          ...(expectJson ? { responseMimeType: 'application/json' } : {}),
          ...(thinkingConfig ? { thinkingConfig } : {}),
        },
      };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: reqSignal.signal,
      });

      const headerLimit = extractRateLimitSnapshot(res.headers);
      if (headerLimit && onRateLimit) onRateLimit(headerLimit);

      if (!res.ok) {
        const errText = await res.text();
        const rawMsg = extractApiErrorMessage(errText, res.status);
        const isModelIncompatible = isModelIncompatibleError(res.status, rawMsg);
        const rateLimit = extractRateLimitSnapshot(res.headers, rawMsg);
        throw new ProviderRequestError(
          isModelIncompatible
            ? `Model "${model}" only accepts text, not images. Switch to a vision model.`
            : rawMsg,
          {
            statusCode: res.status,
            retryAfterMs:
              parseRetryAfterMs(res.headers.get('retry-after')) ??
              extractRetryAfterMsFromMessage(rawMsg),
            isModelIncompatible,
            rateLimit,
          },
        );
      }

      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim();
      if (!text) {
        throw new ProviderRequestError('Gemini returned an empty response.');
      }
      return text;
    }

    const endpoint = baseUrl.endsWith('/chat/completions')
      ? baseUrl
      : `${baseUrl}/chat/completions`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (key.apiKey.trim()) {
      headers.Authorization = `Bearer ${key.apiKey.trim()}`;
    }
    if (key.provider === 'openrouter') {
      headers['X-Title'] = 'StockMeta';
    }

    const payload: Record<string, unknown> = {
      model,
      temperature: 0.3,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            {
              type: 'image_url',
              image_url: { url: `data:${imageMime};base64,${imageBase64}` },
            },
          ],
        },
      ],
    };

    if (expectJson && key.provider !== 'custom') {
      payload.response_format = { type: 'json_object' };
    }
    if (key.thinkingEffort && key.thinkingEffort !== 'default') {
      payload.reasoning_effort = key.thinkingEffort;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: reqSignal.signal,
    });

    const headerLimit = extractRateLimitSnapshot(res.headers);
    if (headerLimit && onRateLimit) onRateLimit(headerLimit);

    if (!res.ok) {
      const errText = await res.text();
      const rawMsg = extractApiErrorMessage(errText, res.status);
      const isModelIncompatible = isModelIncompatibleError(res.status, rawMsg);
      const rateLimit = extractRateLimitSnapshot(res.headers, rawMsg);
      throw new ProviderRequestError(
        isModelIncompatible
          ? `Model "${model}" only accepts text, not images. Switch to a vision model.`
          : rawMsg,
        {
          statusCode: res.status,
          retryAfterMs:
            parseRetryAfterMs(res.headers.get('retry-after')) ??
            extractRetryAfterMsFromMessage(rawMsg),
          isModelIncompatible,
          rateLimit,
        },
      );
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    const text = Array.isArray(content)
      ? content.map((part) => part.text ?? '').join('').trim()
      : (content ?? '').trim();

    if (!text) {
      throw new ProviderRequestError('Provider returned an empty response.');
    }
    return text;
  } catch (err) {
    if (reqSignal.isTimedOut()) {
      throw new ProviderRequestError(
        `Request timed out after ${timeoutSec}s (slow or hung upstream).`,
        { statusCode: 504, isTimeout: true },
      );
    }
    throw err;
  } finally {
    reqSignal.cleanup();
  }
}

export function isLikelyFreeModel(provider: ProviderPresetId, modelId: string): boolean {
  const lower = modelId.toLowerCase();
  if (provider === 'openrouter') {
    return lower === 'openrouter/free' || lower.endsWith(':free');
  }
  if (provider === 'gemini') {
    return /flash-lite|gemma-4|gemma-3|flash-latest/.test(lower) && !/pro-preview|image|tts|audio/.test(lower);
  }
  if (provider === 'groq') {
    return /qwen3\.8-27b|llama-4-scout|llama-4-maverick/.test(lower);
  }
  if (provider === 'mistral') {
    return /pixtral/.test(lower);
  }
  return false;
}

export function sortModelsFreeFirst(provider: ProviderPresetId, models: string[]): string[] {
  const unique = [...new Set(models.map((m) => m.trim()).filter(Boolean))];
  const priorityIndex = (id: string): number => {
    const lower = id.toLowerCase();
    if (provider === 'openrouter') {
      if (lower === 'openrouter/free') return 0;
      if (lower.endsWith(':free')) return 1;
      return 2;
    }
    if (provider === 'gemini') {
      if (lower === 'gemini-3.5-flash-lite') return 0;
      if (lower === 'gemini-3.1-flash-lite') return 1;
      if (lower === 'gemini-flash-lite-latest') return 2;
      if (lower === 'gemini-3.5-flash') return 3;
      if (isLikelyFreeModel('gemini', id)) return 4;
      if (/flash/.test(lower)) return 5;
      return 6;
    }
    if (provider === 'groq') {
      if (lower.includes('qwen3.8-27b')) return 0;
      if (lower.includes('muse-spark')) return 1;
      if (lower.includes('llama-4-scout')) return 2;
      return 3;
    }
    if (provider === 'mistral') {
      if (lower.includes('pixtral-12b')) return 0;
      if (lower.includes('pixtral')) return 1;
      return 2;
    }
    return 0;
  };

  return unique.sort((a, b) => {
    const pa = priorityIndex(a);
    const pb = priorityIndex(b);
    if (pa !== pb) return pa - pb;
    return a.localeCompare(b);
  });
}

export function sortModelOptionsFreeFirst(
  provider: ProviderPresetId,
  options: ModelOption[],
): ModelOption[] {
  const byId = new Map<string, ModelOption>();
  for (const item of options) {
    const id = item.id.trim();
    if (!id) continue;
    const prev = byId.get(id);
    if (!prev) {
      byId.set(id, { ...item, id });
    } else {
      byId.set(id, {
        id,
        contextLength: prev.contextLength ?? item.contextLength,
        isFree: prev.isFree ?? item.isFree,
        limitNote: prev.limitNote ?? item.limitNote,
      });
    }
  }
  const orderedIds = sortModelsFreeFirst(provider, [...byId.keys()]);
  return orderedIds.map((id) => byId.get(id)!);
}

interface RawModelRecord {
  id?: string;
  name?: string;
  supportedGenerationMethods?: string[];
  inputTokenLimit?: number;
  context_length?: number;
  context_window?: number;
  max_context_length?: number;
  architecture?: {
    modality?: string;
    input_modalities?: string[];
  };
  pricing?: {
    prompt?: string | number;
    completion?: string | number;
  };
  capabilities?: {
    vision?: boolean;
  };
}

function isKnownVisionModelId(provider: ProviderPresetId, id: string): boolean {
  const lower = id.toLowerCase();
  if (provider === 'groq') {
    if (/(gpt-oss|llama-3\.3|llama-3\.1|whisper|playai|orpheus|guard|compound|deepseek|mixtral)/i.test(lower)) {
      return false;
    }
    return /(qwen3\.8|qwen3\.6|qwen.*vl|muse-spark|llama-4-scout|llama-4-maverick|llama-3\.2.*vision|vision|llava|pixtral)/i.test(lower);
  }
  if (provider === 'gemini') {
    return !/(tts|transcribe|robotics|computer-use|lyria|deep-research|antigravity|embedding|aqa|imagen|veo|audio|live|learnlm)/i.test(lower);
  }
  if (provider === 'openai') {
    return !/(whisper|tts|dall-e|gpt-image|embedding|moderation|sora|audio|realtime|babbage|davinci|codex|transcribe|o1-mini|o3-mini|gpt-3\.5|instruct)/i.test(lower);
  }
  if (provider === 'mistral') {
    return /(pixtral|ministral|mistral-small-3|mistral-medium-3)/i.test(lower);
  }
  return true;
}

export function filterAndMapVisionModels(
  provider: ProviderPresetId,
  rawList: RawModelRecord[],
): { models: ModelOption[]; filteredOutCount: number } {
  const mapped: ModelOption[] = [];
  let filteredOutCount = 0;

  for (const item of rawList) {
    const id =
      provider === 'gemini'
        ? (item.name ?? item.id ?? '').replace(/^models\//, '').trim()
        : (item.id ?? '').trim();
    if (!id) continue;

    if (provider === 'gemini' && item.supportedGenerationMethods) {
      if (!item.supportedGenerationMethods.includes('generateContent')) {
        filteredOutCount += 1;
        continue;
      }
    }

    let isVision = true;
    if (provider === 'openrouter') {
      if (id.toLowerCase() === 'openrouter/free') {
        isVision = true;
      } else if (Array.isArray(item.architecture?.input_modalities)) {
        isVision = item.architecture.input_modalities.includes('image');
      } else if (typeof item.architecture?.modality === 'string') {
        isVision = /image(?:\+|->)/i.test(item.architecture.modality);
      } else {
        isVision = /(vl|vision|gemini|gpt-4o|gpt-4\.1|claude-3|claude-4|pixtral|llama-4)/i.test(id);
      }
    } else if (provider === 'mistral') {
      if (typeof item.capabilities?.vision === 'boolean') {
        isVision = item.capabilities.vision;
      } else {
        isVision = isKnownVisionModelId(provider, id);
      }
    } else if (provider !== 'custom') {
      isVision = isKnownVisionModelId(provider, id);
    }

    if (!isVision) {
      filteredOutCount += 1;
      continue;
    }

    const contextLength =
      typeof item.inputTokenLimit === 'number'
        ? item.inputTokenLimit
        : typeof item.context_length === 'number'
          ? item.context_length
          : typeof item.context_window === 'number'
            ? item.context_window
            : typeof item.max_context_length === 'number'
              ? item.max_context_length
              : undefined;

    let isFree: boolean | undefined;
    if (provider === 'openrouter' && item.pricing) {
      const promptCost = Number(item.pricing.prompt);
      const completionCost = Number(item.pricing.completion);
      isFree =
        id.toLowerCase() === 'openrouter/free' ||
        id.toLowerCase().endsWith(':free') ||
        (Number.isFinite(promptCost) && promptCost === 0 && Number.isFinite(completionCost) && completionCost === 0);
    } else {
      isFree = isLikelyFreeModel(provider, id) ? true : undefined;
    }

    const limitNote =
      provider === 'groq' && /qwen3\.8-27b/i.test(id)
        ? 'low free TPM'
        : undefined;

    mapped.push({ id, contextLength, isFree, limitNote });
  }

  return {
    models: sortModelOptionsFreeFirst(provider, mapped),
    filteredOutCount,
  };
}

export async function fetchAvailableModels(params: {
  provider: ProviderPresetId;
  adapter: AdapterKind;
  baseUrl: string;
  apiKey: string;
}): Promise<{ ok: boolean; models: ModelOption[]; filteredOutCount: number; message: string }> {
  const baseUrl = normalizeBaseUrl(params.baseUrl);
  const apiKey = params.apiKey.trim();
  if (!baseUrl) {
    return { ok: false, models: [], filteredOutCount: 0, message: 'Enter a Base URL first.' };
  }

  try {
    if (params.adapter === 'gemini-native') {
      if (!apiKey) {
        return {
          ok: false,
          models: [],
          filteredOutCount: 0,
          message: 'Enter an API key (or save one) to fetch models.',
        };
      }
      const res = await fetch(
        `${baseUrl}/models?key=${encodeURIComponent(apiKey)}&pageSize=100`,
      );
      if (!res.ok) {
        return {
          ok: false,
          models: [],
          filteredOutCount: 0,
          message: extractApiErrorMessage(await res.text(), res.status),
        };
      }
      const data = (await res.json()) as { models?: RawModelRecord[] };
      const { models, filteredOutCount } = filterAndMapVisionModels(
        params.provider,
        data.models ?? [],
      );
      const filterSuffix =
        filteredOutCount > 0 ? ` Filtered out ${filteredOutCount} non-vision/unsupported.` : '';
      return {
        ok: true,
        models,
        filteredOutCount,
        message: `Loaded ${models.length} vision model(s).${filterSuffix}`,
      };
    }

    const stripped = baseUrl.replace(/\/chat\/completions$/, '');
    const headers: Record<string, string> = {};
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const res = await fetch(`${stripped}/models`, { headers });
    if (!res.ok) {
      return {
        ok: false,
        models: [],
        filteredOutCount: 0,
        message: extractApiErrorMessage(await res.text(), res.status),
      };
    }
    const data = (await res.json()) as { data?: RawModelRecord[] };
    const { models, filteredOutCount } = filterAndMapVisionModels(
      params.provider,
      data.data ?? [],
    );
    const filterSuffix =
      filteredOutCount > 0 ? ` Filtered out ${filteredOutCount} text-only model(s).` : '';
    const quotaNote =
      params.provider === 'groq'
        ? ' API /models omits rate limits; check Groq Console Limits.'
        : '';
    return {
      ok: true,
      models,
      filteredOutCount,
      message: `Loaded ${models.length} vision model(s).${filterSuffix}${quotaNote}`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network or CORS error.';
    return {
      ok: false,
      models: [],
      filteredOutCount: 0,
      message: `${msg} (check CORS or Base URL)`,
    };
  }
}

export async function testApiKey(
  key: ApiKeyEntry,
): Promise<{
  ok: boolean;
  message: string;
  statusCode?: number;
  rateLimit?: RateLimitSnapshot | null;
}> {
  const baseUrl = normalizeBaseUrl(key.baseUrl);
  const model = key.model.trim();
  if (!baseUrl || !model) {
    return { ok: false, message: 'Base URL and model are required.' };
  }

  try {
    if (key.adapter === 'gemini-native') {
      const endpoint = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key.apiKey.trim())}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Reply with OK' }] }],
          generationConfig: { maxOutputTokens: 8 },
        }),
      });
      if (!res.ok) {
        const msg = extractApiErrorMessage(await res.text(), res.status);
        return {
          ok: false,
          statusCode: res.status,
          rateLimit: extractRateLimitSnapshot(res.headers, msg),
          message: msg,
        };
      }
      return {
        ok: true,
        rateLimit: extractRateLimitSnapshot(res.headers),
        message: 'Connected.',
      };
    }

    const endpoint = baseUrl.endsWith('/chat/completions')
      ? baseUrl
      : `${baseUrl}/chat/completions`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (key.apiKey.trim()) {
      headers.Authorization = `Bearer ${key.apiKey.trim()}`;
    }
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        max_tokens: 8,
        messages: [{ role: 'user', content: 'Reply with OK' }],
      }),
    });
    if (!res.ok) {
      const msg = extractApiErrorMessage(await res.text(), res.status);
      return {
        ok: false,
        statusCode: res.status,
        rateLimit: extractRateLimitSnapshot(res.headers, msg),
        message: msg,
      };
    }
    return {
      ok: true,
      rateLimit: extractRateLimitSnapshot(res.headers),
      message: 'Connected.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network or CORS error.';
    return { ok: false, message: `${msg} (check CORS or Base URL)` };
  }
}
