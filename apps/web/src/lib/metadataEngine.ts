import type { GenerationSettings, ParsedMetadata } from '../types';
import { ADOBE_CATEGORIES, isValidAdobeCategory } from './categories';
import { ADOBE_MAX_KEYWORDS, ADOBE_MAX_TITLE } from './csv';

const CATEGORY_GUIDE = ADOBE_CATEGORIES.map((c) => `${c.id}=${c.name}`).join(', ');

export function parseWordList(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function buildMetadataPrompt(settings: GenerationSettings): string {
  const minTitle = Math.min(settings.minTitleLength, settings.maxTitleLength);
  const maxTitle = Math.min(Math.max(settings.minTitleLength, settings.maxTitleLength), ADOBE_MAX_TITLE);
  const kwCount = Math.min(Math.max(settings.keywordsCount, 5), ADOBE_MAX_KEYWORDS);

  return [
    'You generate microstock SEO metadata for commercial buyers.',
    `Asset type hint: ${settings.contentType === 'auto' ? 'detect from image' : settings.contentType}.`,
    `Title: factual, descriptive English without commas, between ${minTitle} and ${maxTitle} characters. Describe subject, action, setting, lighting, and style clearly. Do not use trademarks, camera models, or filler like "stunning" or "amazing".`,
    `Description: concise English sentence around ${settings.descriptionLength} characters describing what the buyer sees and how it can be used.`,
    `Keywords: exactly ${kwCount} distinct English keywords ordered by buyer search importance (most important first). Avoid duplicates, spam, brand names, and camera terms.`,
    `Category: choose one integer ID matching Adobe Stock categories: ${CATEGORY_GUIDE}.`,
    'Respond with JSON only using this exact shape:',
    '{"title":"...","description":"...","keywords":["kw1","kw2"],"category":11}',
  ].join('\n');
}

function extractJsonObject(raw: string): string | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
    return cleaned;
  }

  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  return cleaned.slice(start, end + 1);
}

export function sanitizeKeywords(
  rawKeywords: string[],
  maxCount: number,
  includeRaw: string,
  excludeRaw: string,
): string[] {
  const limit = Math.min(Math.max(maxCount, 1), ADOBE_MAX_KEYWORDS);
  const excludeSet = new Set(parseWordList(excludeRaw));
  const includeList = parseWordList(includeRaw);
  const seen = new Set<string>();
  const result: string[] = [];

  const pushWord = (word: string) => {
    const clean = word
      .replace(/["\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^,+|,+$/g, '')
      .trim()
      .toLowerCase();
    if (!clean || clean.length < 2) return;
    if (excludeSet.has(clean)) return;
    if (seen.has(clean)) return;
    seen.add(clean);
    result.push(clean);
  };

  for (const term of includeList) {
    if (result.length >= limit) break;
    pushWord(term);
  }

  for (const term of rawKeywords) {
    if (result.length >= limit) break;
    if (term.includes(',')) {
      for (const part of term.split(',')) {
        if (result.length >= limit) break;
        pushWord(part);
      }
    } else {
      pushWord(term);
    }
  }

  return result;
}

export function sanitizeTitle(raw: string, maxLength: number): string {
  const cap = Math.min(Math.max(maxLength, 20), ADOBE_MAX_TITLE);
  let title = raw.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  title = title.replace(/^["']+|["']+$/g, '').trim();
  title = title.replace(/,/g, '');
  if (title.length <= cap) return title;

  const sliced = title.slice(0, cap);
  const lastSpace = sliced.lastIndexOf(' ');
  return (lastSpace > cap * 0.6 ? sliced.slice(0, lastSpace) : sliced).trim();
}

export function parseMetadataResponse(
  rawText: string,
  settings: GenerationSettings,
): ParsedMetadata {
  const jsonText = extractJsonObject(rawText);
  if (!jsonText) {
    throw new Error('Model did not return valid JSON.');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(jsonText) as Record<string, unknown>;
  } catch {
    const withoutTrailingCommas = jsonText.replace(/,\s*([}\]])/g, '$1');
    parsed = JSON.parse(withoutTrailingCommas) as Record<string, unknown>;
  }

  const rawTitle = typeof parsed.title === 'string' ? parsed.title : '';
  const rawDescription = typeof parsed.description === 'string' ? parsed.description : '';
  const rawKeywords = Array.isArray(parsed.keywords)
    ? parsed.keywords.filter((k): k is string => typeof k === 'string')
    : typeof parsed.keywords === 'string'
      ? parsed.keywords.split(',')
      : [];
  const rawCategory =
    typeof parsed.category === 'number'
      ? parsed.category
      : typeof parsed.category === 'string'
        ? Number.parseInt(parsed.category, 10)
        : null;

  const title = sanitizeTitle(rawTitle, settings.maxTitleLength);
  const description = rawDescription.replace(/\r?\n/g, ' ').trim().slice(0, 600);
  const keywords = sanitizeKeywords(
    rawKeywords,
    settings.keywordsCount,
    '',
    '',
  );
  const category = isValidAdobeCategory(rawCategory) ? rawCategory : null;

  if (!title && keywords.length === 0) {
    throw new Error('Model response missed both title and keywords.');
  }

  return { title, description, keywords, category };
}
