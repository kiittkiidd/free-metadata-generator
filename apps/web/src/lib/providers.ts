import type { AdapterKind, ApiKeyEntry, ProviderPresetId, ThinkingEffort } from '../types';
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
    corsNote: 'Works directly from browser.',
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
    corsNote: 'openrouter/free auto-picks an available free vision model.',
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
    defaultModel: 'meta-llama/llama-4-scout-17b-16e-instruct',
    suggestedModels: [
      'meta-llama/llama-4-scout-17b-16e-instruct',
      'meta-llama/llama-4-maverick-17b-128e-instruct',
    ],
    keyHint: 'gsk_...',
    keyPortalUrl: 'https://console.groq.com/keys',
    corsNote: 'Use a vision-capable model.',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'pixtral-12b-2409',
    suggestedModels: ['pixtral-12b-2409', 'mistral-small-latest'],
    keyHint: 'API key...',
    keyPortalUrl: 'https://console.mistral.ai/api-keys',
    corsNote: 'Pixtral models accept images.',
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

export class ProviderRequestError extends Error {
  statusCode?: number;
  retryAfterMs?: number;

  constructor(message: string, statusCode?: number, retryAfterMs?: number) {
    super(message);
    this.name = 'ProviderRequestError';
    this.statusCode = statusCode;
    this.retryAfterMs = retryAfterMs;
  }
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
  const { key, prompt, imageBase64, imageMime, expectJson, signal } = params;
  const baseUrl = normalizeBaseUrl(key.baseUrl);
  const model = key.model.trim();

  if (!baseUrl || !model) {
    throw new ProviderRequestError('Base URL and model are required.');
  }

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
      signal,
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new ProviderRequestError(
        extractApiErrorMessage(errText, res.status),
        res.status,
        parseRetryAfterMs(res.headers.get('retry-after')),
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
    signal,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new ProviderRequestError(
      extractApiErrorMessage(errText, res.status),
      res.status,
      parseRetryAfterMs(res.headers.get('retry-after')),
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
    return /llama-4-scout|llama-4-maverick/.test(lower);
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
      if (lower.includes('llama-4-scout')) return 0;
      if (lower.includes('llama-4-maverick')) return 1;
      return 2;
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

export async function fetchAvailableModels(params: {
  provider: ProviderPresetId;
  adapter: AdapterKind;
  baseUrl: string;
  apiKey: string;
}): Promise<{ ok: boolean; models: string[]; message: string }> {
  const baseUrl = normalizeBaseUrl(params.baseUrl);
  const apiKey = params.apiKey.trim();
  if (!baseUrl) {
    return { ok: false, models: [], message: 'Enter a Base URL first.' };
  }

  try {
    if (params.adapter === 'gemini-native') {
      if (!apiKey) {
        return { ok: false, models: [], message: 'Enter an API key (or save one) to fetch models.' };
      }
      const res = await fetch(
        `${baseUrl}/models?key=${encodeURIComponent(apiKey)}&pageSize=100`,
      );
      if (!res.ok) {
        return {
          ok: false,
          models: [],
          message: extractApiErrorMessage(await res.text(), res.status),
        };
      }
      const data = (await res.json()) as {
        models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
      };
      const models = (data.models ?? [])
        .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
        .map((m) => (m.name ?? '').replace(/^models\//, ''))
        .filter(Boolean)
        .filter((id) => !/(tts|transcribe|robotics|computer-use|lyria|deep-research|antigravity)/i.test(id));
      const sorted = sortModelsFreeFirst(params.provider, models);
      return {
        ok: true,
        models: sorted,
        message: `Loaded ${sorted.length} models.`,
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
        message: extractApiErrorMessage(await res.text(), res.status),
      };
    }
    const data = (await res.json()) as { data?: Array<{ id?: string }> };
    const models = (data.data ?? []).map((m) => m.id ?? '').filter(Boolean);
    const sorted = sortModelsFreeFirst(params.provider, models);
    return {
      ok: true,
      models: sorted,
      message: `Loaded ${sorted.length} models.`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network or CORS error.';
    return { ok: false, models: [], message: `${msg} (check CORS or Base URL)` };
  }
}

export async function testApiKey(key: ApiKeyEntry): Promise<{ ok: boolean; message: string; statusCode?: number }> {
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
        return {
          ok: false,
          statusCode: res.status,
          message: extractApiErrorMessage(await res.text(), res.status),
        };
      }
      return { ok: true, message: 'Connected.' };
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
      return {
        ok: false,
        statusCode: res.status,
        message: extractApiErrorMessage(await res.text(), res.status),
      };
    }
    return { ok: true, message: 'Connected.' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network or CORS error.';
    return { ok: false, message: `${msg} (check CORS or Base URL)` };
  }
}
