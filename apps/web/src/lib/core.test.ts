import { describe, expect, it } from 'vitest';
import {
  buildCsvChunks,
  escapeCsvCell,
  formatReleasesValue,
  validateAssetsForCsv,
} from './csv';
import { ApiKeyPool, parseRetryAfterMs } from './keyPool';
import { parseMetadataResponse, sanitizeKeywords, sanitizeTitle } from './metadataEngine';
import { DEFAULT_SETTINGS } from './storage';
import { buildGeminiThinkingConfig, isLikelyFreeModel, sortModelsFreeFirst } from './providers';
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
});
