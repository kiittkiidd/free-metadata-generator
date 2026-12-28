import { describe, expect, it } from 'vitest';
import {
  buildCsvChunks,
  escapeCsvCell,
  formatCsvFilenameBase,
  formatReleasesValue,
  validateAssetsForCsv,
} from './csv';
import { ApiKeyPool, parseRetryAfterMs } from './keyPool';
import { parseMetadataResponse, sanitizeKeywords, sanitizeTitle } from './metadataEngine';
import { DEFAULT_SETTINGS } from './storage';
import {
  buildGeminiThinkingConfig,
  callVisionProvider,
  extractRateLimitSnapshot,
  extractRetryAfterMsFromMessage,
  filterAndMapVisionModels,
  formatRateLimitSummary,
  isLikelyFreeModel,
  isModelIncompatibleError,
  ProviderRequestError,
  sortModelsFreeFirst,
} from './providers';
import { sortAssetsFailedFirst } from './assetOrder';
import type { ApiKeyEntry, AssetItem } from '../types';

function makeAsset(overrides: Partial<AssetItem> = {}): AssetItem {
  return {
    id: 'a1',
    file: new File(['x'], 'sunset_beach.jpg', { type: 'image/jpeg' }),
    filename: 'sunset_beach.jpg',
    mimeType: 'image/jpeg',
    originalSize: 1024,
    compressedSize: 256,
    width: 1000,
    height: 800,
    previewUrl: null,
    previewBase64: null,
    previewMime: 'image/jpeg',
    status: 'done',
    error: null,
    usedKeyLabel: 'Key 1',
    title: 'Golden sunset over calm ocean waves',
    description: 'Calm ocean waves reflecting golden light at sunset.',
    keywords: ['sunset', 'ocean', 'beach', 'waves'],
    category: 11,
    releases: '',
    ...overrides,
  };
}

function makeKey(id: string, overrides: Partial<ApiKeyEntry> = {}): ApiKeyEntry {
  return {
    id,
    label: `Key ${id}`,
    provider: 'gemini',
    adapter: 'gemini-native',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiKey: `key-value-${id}`,
    model: 'gemini-3.5-flash-lite',
    thinkingEffort: 'default',
    enabled: true,
    status: 'ready',
    cooldownUntil: null,
    lastError: null,
    successCount: 0,
    errorCount: 0,
    ...overrides,
  };
}

describe('Adobe Stock CSV export', () => {
  it('matches official header and RFC 4180 quoting rules', () => {
    const assets = [
      makeAsset({
        filename: 'image_filename.jpg',
        title: 'A short description of what the asset represents',
        keywords: ['Keyword1', 'Keyword2', 'Keyword3'],
        category: 3,
        releases: 'Haleeq Whitten, Ludovic Hillion, Morgan Greentstreet, Christine Manore',
      }),
    ];
    const chunks = buildCsvChunks(assets, 'adobe', false);
    expect(chunks).toHaveLength(1);
    const lines = chunks[0].content.split('\n');
    expect(lines[0]).toBe('Filename,Title,Keywords,Category,Releases');
    expect(lines[1]).toBe(
      'image_filename.jpg,A short description of what the asset represents,"Keyword1, Keyword2, Keyword3",3,"Haleeq Whitten, Ludovic Hillion, Morgan Greentstreet, Christine Manore"',
    );
  });

  it('escapes double quotes and normalizes release spacing', () => {
    expect(escapeCsvCell('Say "hello" world')).toBe('"Say ""hello"" world"');
    expect(formatReleasesValue(' Alice ,  Bob , ')).toBe('Alice, Bob');
  });

  it('flags Adobe Stock limits before export', () => {
    const issues = validateAssetsForCsv(
      [
        makeAsset({
          filename: 'this_filename_is_way_longer_than_thirty_characters.jpg',
          title: 'a'.repeat(210),
          keywords: Array.from({ length: 50 }, (_, i) => `kw${i}`),
          category: 99,
        }),
      ],
      'adobe',
    );
    expect(issues.some((i) => i.field === 'filename' && i.severity === 'warning')).toBe(true);
    expect(issues.some((i) => i.field === 'title' && i.severity === 'error')).toBe(true);
    expect(issues.some((i) => i.field === 'keywords' && i.severity === 'error')).toBe(true);
    expect(issues.some((i) => i.field === 'category' && i.severity === 'warning')).toBe(true);
  });

  it('includes description in General CSV', () => {
    const asset = makeAsset();
    const general = buildCsvChunks([asset], 'general', false)[0];
    expect(general.content.startsWith('Filename,Title,Description,Keywords,Category,Releases')).toBe(true);
    expect(general.content).toContain('Calm ocean waves reflecting golden light at sunset.');
  });

  it('formats CSV filenames with local date and time', () => {
    const fixed = new Date(2026, 11, 28, 12, 50, 0);
    expect(formatCsvFilenameBase('adobe', fixed)).toBe('28-12-26-12.50-adobe');
    expect(formatCsvFilenameBase('general', fixed)).toBe('28-12-26-12.50-gen');
    expect(buildCsvChunks([makeAsset()], 'adobe', false, fixed)[0].name).toBe(
      '28-12-26-12.50-adobe.csv',
    );
  });
});

describe('ApiKeyPool round-robin & failover', () => {
  it('rotates across enabled keys in round-robin order', () => {
    const pool = new ApiKeyPool([makeKey('1'), makeKey('2'), makeKey('3')]);
    expect(pool.acquireNext(1000)?.id).toBe('1');
    expect(pool.acquireNext(1000)?.id).toBe('2');
    expect(pool.acquireNext(1000)?.id).toBe('3');
    expect(pool.acquireNext(1000)?.id).toBe('1');
  });

  it('cools down 429 keys and skips invalid 401 keys', () => {
    const pool = new ApiKeyPool([makeKey('1'), makeKey('2'), makeKey('3')]);
    pool.markFailure('1', { statusCode: 401, message: 'Unauthorized' }, 1000);
    pool.markFailure('2', { statusCode: 429, retryAfterMs: 30_000, message: 'Rate limited' }, 1000);

    expect(pool.acquireNext(2000)?.id).toBe('3');
    expect(pool.getNextWaitMs(2000)).toBe(29_000);

    // After cooldown expires, key 2 becomes usable again while key 1 stays invalid.
    expect(pool.acquireNext(32_000)?.id).toBe('2');
    expect(pool.acquireNext(32_000)?.id).toBe('3');
  });

  it('parses Retry-After header seconds', () => {
    expect(parseRetryAfterMs('12')).toBe(12_000);
    expect(parseRetryAfterMs(null)).toBeUndefined();
  });
});

describe('metadataEngine sanitization and parsing', () => {
  it('parses fenced JSON, strips commas in title, applies include/exclude & dedupe', () => {
    const raw = `\`\`\`json
    {
      "title": "Warm coffee cup, morning desk, natural light",
      "description": "A ceramic cup resting on a wooden desk.",
      "keywords": ["Coffee", "coffee", "desk", "bannedword", "morning light"],
      "category": 4
    }
    \`\`\``;
    const parsed = parseMetadataResponse(raw, {
      ...DEFAULT_SETTINGS,
      keywordsCount: 4,
      maxTitleLength: 90,
    });
    expect(parsed.title).toBe('Warm coffee cup morning desk natural light');
    expect(parsed.keywords).toEqual(['coffee', 'desk', 'bannedword', 'morning light']);
    expect(parsed.category).toBe(4);
  });

  it('sanitizes keywords with include, exclude, and dedupe', () => {
    const kws = sanitizeKeywords(
      ['Coffee', 'coffee', 'desk', 'bannedword', 'morning light'],
      4,
      'minimal',
      'bannedword',
    );
    expect(kws).toEqual(['minimal', 'coffee', 'desk', 'morning light']);
  });

  it('clamps keywords to Adobe Stock max 49 and truncates title on word boundary', () => {
    const kws = sanitizeKeywords(
      Array.from({ length: 65 }, (_, i) => `tag${i}`),
      49,
      '',
      '',
    );
    expect(kws).toHaveLength(49);
    const title = sanitizeTitle('word '.repeat(60), 70);
    expect(title.length).toBeLessThanOrEqual(70);
  });

  it('maps thinking effort correctly for Gemini 3+ and Gemini 2.5 models', () => {
    expect(buildGeminiThinkingConfig('gemini-3.5-flash-lite', 'default')).toBeNull();
    expect(buildGeminiThinkingConfig('gemini-3.5-flash-lite', 'none')).toEqual({ thinkingLevel: 'MINIMAL' });
    expect(buildGeminiThinkingConfig('gemini-3.5-flash-lite', 'low')).toEqual({ thinkingLevel: 'LOW' });
    expect(buildGeminiThinkingConfig('gemini-2.5-flash', 'none')).toEqual({ thinkingBudget: 0 });
    expect(buildGeminiThinkingConfig('gemini-2.5-flash', 'high')).toEqual({ thinkingBudget: 8192 });
  });

  it('sorts free models to the top for OpenRouter and Gemini', () => {
    const orSorted = sortModelsFreeFirst('openrouter', [
      'openai/gpt-4o-mini',
      'qwen/qwen2.5-vl:free',
      'anthropic/claude-sonnet',
      'openrouter/free',
    ]);
    expect(orSorted[0]).toBe('openrouter/free');
    expect(orSorted[1]).toBe('qwen/qwen2.5-vl:free');
    expect(isLikelyFreeModel('openrouter', 'qwen/qwen2.5-vl:free')).toBe(true);
    expect(isLikelyFreeModel('openrouter', 'openai/gpt-4o-mini')).toBe(false);

    const gemSorted = sortModelsFreeFirst('gemini', [
      'gemini-3.1-pro-preview',
      'gemini-3.5-flash-lite',
      'gemma-4-26b-a4b-it',
      'gemini-3.1-flash-lite',
    ]);
    expect(gemSorted[0]).toBe('gemini-3.5-flash-lite');
    expect(gemSorted[1]).toBe('gemini-3.1-flash-lite');
    expect(gemSorted[2]).toBe('gemma-4-26b-a4b-it');
  });

  it('filters out text-only models across OpenRouter, Mistral, Groq, and Gemini', () => {
    const orRes = filterAndMapVisionModels('openrouter', [
      {
        id: 'openrouter/free',
        context_length: 131072,
        architecture: { input_modalities: ['text'] },
      },
      {
        id: 'meta-llama/text-only:free',
        context_length: 65536,
        architecture: { input_modalities: ['text'] },
      },
      {
        id: 'qwen/qwen2.5-vl-72b:free',
        context_length: 131072,
        architecture: { input_modalities: ['text', 'image'] },
        pricing: { prompt: '0', completion: '0' },
      },
    ]);
    expect(orRes.models.map((m) => m.id)).toEqual([
      'openrouter/free',
      'qwen/qwen2.5-vl-72b:free',
    ]);
    expect(orRes.filteredOutCount).toBe(1);
    expect(orRes.models[1].isFree).toBe(true);
    expect(orRes.models[1].contextLength).toBe(131072);

    const mistralRes = filterAndMapVisionModels('mistral', [
      { id: 'open-mistral-7b', capabilities: { vision: false } },
      { id: 'pixtral-12b-2409', capabilities: { vision: true }, max_context_length: 131072 },
    ]);
    expect(mistralRes.models.map((m) => m.id)).toEqual(['pixtral-12b-2409']);
    expect(mistralRes.filteredOutCount).toBe(1);

    const groqRes = filterAndMapVisionModels('groq', [
      { id: 'openai/gpt-oss-120b', context_window: 131072 },
      { id: 'llama-3.3-70b-versatile', context_window: 131072 },
      { id: 'whisper-large-v3' },
      { id: 'qwen/qwen3.8-27b', context_window: 131072 },
    ]);
    expect(groqRes.models.map((m) => m.id)).toEqual(['qwen/qwen3.8-27b']);
    expect(groqRes.filteredOutCount).toBe(3);
    expect(groqRes.models[0].limitNote).toBe('low free TPM');

    const gemRes = filterAndMapVisionModels('gemini', [
      { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'], inputTokenLimit: 1048576 },
      { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
      { name: 'models/gemini-2.5-flash-tts', supportedGenerationMethods: ['generateContent'] },
    ]);
    expect(gemRes.models.map((m) => m.id)).toEqual(['gemini-3.5-flash-lite']);
    expect(gemRes.filteredOutCount).toBe(2);

    const customRes = filterAndMapVisionModels('custom', [
      { id: 'my-local-model' },
      { id: 'llava:latest' },
    ]);
    expect(customRes.models).toHaveLength(2);
  });

  it('detects text-only errors and pauses the key from round-robin', () => {
    expect(isModelIncompatibleError(400, 'messages[0].content must be a string')).toBe(true);
    expect(isModelIncompatibleError(400, 'This model does not support image inputs')).toBe(true);
    expect(isModelIncompatibleError(429, 'Rate limit exceeded')).toBe(false);

    const pool = new ApiKeyPool([makeKey('1'), makeKey('2')]);
    pool.markFailure('1', {
      statusCode: 400,
      noVision: true,
      message: 'Text-only model',
    });
    expect(pool.snapshot()[0].status).toBe('no-vision');
    expect(pool.getEnabledCount()).toBe(1);
    expect(pool.acquireNext(1000)?.id).toBe('2');
    expect(pool.acquireNext(1000)?.id).toBe('2');

    // Switching the model ID resets the key back to ready.
    const next = pool.snapshot();
    next[0].model = 'qwen/qwen3.8-27b';
    pool.updateEntries(next);
    expect(pool.snapshot()[0].status).toBe('ready');
  });

  it('extracts rate limit info from headers and Groq error messages', () => {
    const headers = new Headers({
      'x-ratelimit-limit-requests': '100',
      'x-ratelimit-remaining-requests': '94',
      'x-ratelimit-limit-tokens': '7000',
      'x-ratelimit-remaining-tokens': '4626',
    });
    const rl = extractRateLimitSnapshot(headers, undefined, 1000);
    expect(formatRateLimitSummary(rl)).toBe('req 94/100 / tok 4.6k/7k');

    const groqRl = extractRateLimitSnapshot(
      null,
      'Rate limit reached for model on input tokens per minute (ITPM): Limit 7000, Used 6014, Requested 2374.',
      2000,
    );
    expect(formatRateLimitSummary(groqRl)).toBe('ITPM 6014/7000');
  });

  it('parses retry-after durations from provider error messages', () => {
    expect(extractRetryAfterMsFromMessage('Please try again in 11.897142857s.')).toBe(12_398);
    expect(extractRetryAfterMsFromMessage('Please try again in 500ms.')).toBe(1_000);
    expect(extractRetryAfterMsFromMessage('Please try again in 2m.')).toBe(120_000);
    expect(extractRetryAfterMsFromMessage('Rate limit exceeded')).toBeUndefined();
  });

  it('uses short cooldown on request timeout and aborts hung fetches', async () => {
    const pool = new ApiKeyPool([makeKey('t1')]);
    pool.markFailure('t1', {
      statusCode: 504,
      isTimeout: true,
      message: 'Request timed out',
    }, 10_000);
    const snap = pool.snapshot()[0];
    expect(snap.status).toBe('cooldown');
    expect(snap.cooldownUntil).toBe(13_000);

    const origFetch = globalThis.fetch;
    globalThis.fetch = ((_url: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      })) as typeof fetch;

    try {
      await expect(
        callVisionProvider({
          key: {
            ...makeKey('t1'),
            adapter: 'openai-compatible',
            provider: 'groq',
            baseUrl: 'https://api.groq.com/openai/v1',
          },
          prompt: 'test',
          imageBase64: 'AA==',
          imageMime: 'image/jpeg',
          expectJson: true,
          timeoutMs: 40,
        }),
      ).rejects.toMatchObject({
        name: 'ProviderRequestError',
        isTimeout: true,
        statusCode: 504,
      } satisfies Partial<ProviderRequestError>);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('sortAssetsFailedFirst', () => {
  it('pins failed items to top while preserving relative order and original array', () => {
    const a1 = makeAsset({ id: '1', status: 'done' });
    const a2 = makeAsset({ id: '2', status: 'error' });
    const a3 = makeAsset({ id: '3', status: 'queued' });
    const a4 = makeAsset({ id: '4', status: 'error' });
    const original = [a1, a2, a3, a4];
    const sorted = sortAssetsFailedFirst(original);
    expect(sorted.map((a) => a.id)).toEqual(['2', '4', '3', '1']);
    expect(original.map((a) => a.id)).toEqual(['1', '2', '3', '4']);
  });
});
