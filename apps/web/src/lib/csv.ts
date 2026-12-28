import type { AssetItem, CsvExportChunk, CsvPlatform, CsvValidationIssue } from '../types';
import { isValidAdobeCategory } from './categories';

export const ADOBE_MAX_TITLE = 200;
export const ADOBE_SOFT_TITLE = 70;
export const ADOBE_MAX_KEYWORDS = 49;
export const ADOBE_MAX_FILENAME = 30;
export const ADOBE_MAX_ROWS = 5000;
export const ADOBE_MAX_BYTES = 1024 * 1024;

const utf8Encoder = new TextEncoder();

export function escapeCsvCell(value: string, forceQuotes = false): string {
  const normalized = value.replace(/\r?\n/g, ' ').trim();
  const needsQuotes = forceQuotes || /[",]/.test(normalized);
  if (!needsQuotes) return normalized;
  return `"${normalized.replace(/"/g, '""')}"`;
}

export function formatReleasesValue(raw: string): string {
  return raw
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean)
    .join(', ');
}

export function validateAssetsForCsv(
  assets: AssetItem[],
  platform: CsvPlatform,
): CsvValidationIssue[] {
  const issues: CsvValidationIssue[] = [];

  for (const item of assets) {
    if (platform === 'adobe' && item.filename.length > ADOBE_MAX_FILENAME) {
      issues.push({
        assetId: item.id,
        filename: item.filename,
        severity: 'warning',
        field: 'filename',
        message: `Filename is ${item.filename.length} chars (Adobe recommends 30 max).`,
      });
    }

    if (!item.title.trim()) {
      issues.push({
        assetId: item.id,
        filename: item.filename,
        severity: 'error',
        field: 'title',
        message: 'Title is empty.',
      });
    } else if (platform === 'adobe' && item.title.length > ADOBE_MAX_TITLE) {
      issues.push({
        assetId: item.id,
        filename: item.filename,
        severity: 'error',
        field: 'title',
        message: `Title is ${item.title.length} chars (max ${ADOBE_MAX_TITLE}).`,
      });
    } else if (platform === 'adobe' && item.title.length > ADOBE_SOFT_TITLE) {
      issues.push({
        assetId: item.id,
        filename: item.filename,
        severity: 'warning',
        field: 'title',
        message: `Title is ${item.title.length} chars (Adobe recommends 70 for SEO).`,
      });
    }

    if (item.keywords.length === 0) {
      issues.push({
        assetId: item.id,
        filename: item.filename,
        severity: 'error',
        field: 'keywords',
        message: 'Keywords list is empty.',
      });
    } else if (platform === 'adobe' && item.keywords.length > ADOBE_MAX_KEYWORDS) {
      issues.push({
        assetId: item.id,
        filename: item.filename,
        severity: 'error',
        field: 'keywords',
        message: `${item.keywords.length} keywords (max ${ADOBE_MAX_KEYWORDS}).`,
      });
    }

    if (item.category !== null && !isValidAdobeCategory(item.category)) {
      issues.push({
        assetId: item.id,
        filename: item.filename,
        severity: 'warning',
        field: 'category',
        message: `Category ${item.category} is outside 1-21.`,
      });
    }
  }

  return issues;
}

function serializeRow(item: AssetItem, platform: CsvPlatform): string {
  const keywords = item.keywords
    .slice(0, platform === 'adobe' ? ADOBE_MAX_KEYWORDS : item.keywords.length)
    .join(', ');
  const category = isValidAdobeCategory(item.category) ? String(item.category) : '';
  const releases = formatReleasesValue(item.releases);
  const titleClean = item.title.replace(/\r?\n/g, ' ').trim();

  if (platform === 'adobe') {
    return [
      escapeCsvCell(item.filename),
      escapeCsvCell(titleClean),
      escapeCsvCell(keywords, keywords.length > 0),
      category,
      escapeCsvCell(releases, releases.includes(',')),
    ].join(',');
  }

  return [
    escapeCsvCell(item.filename),
    escapeCsvCell(titleClean),
    escapeCsvCell(item.description.replace(/\r?\n/g, ' ').trim()),
    escapeCsvCell(keywords, keywords.length > 0),
    category,
    escapeCsvCell(releases, releases.includes(',')),
  ].join(',');
}

export function formatCsvFilenameBase(platform: CsvPlatform, now = new Date()): string {
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yy = String(now.getFullYear()).slice(-2);
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  const tag = platform === 'adobe' ? 'adobe' : 'gen';
  return `${dd}-${mm}-${yy}-${hh}.${min}-${tag}`;
}

export function buildCsvChunks(
  assets: AssetItem[],
  platform: CsvPlatform,
  useBom = false,
  now = new Date(),
): CsvExportChunk[] {
  const header =
    platform === 'adobe'
      ? 'Filename,Title,Keywords,Category,Releases'
      : 'Filename,Title,Description,Keywords,Category,Releases';
  const bom = useBom ? '\uFEFF' : '';
  const prefix = formatCsvFilenameBase(platform, now);

  const maxRows = platform === 'adobe' ? ADOBE_MAX_ROWS : Number.MAX_SAFE_INTEGER;
  const maxBytes = platform === 'adobe' ? ADOBE_MAX_BYTES : Number.MAX_SAFE_INTEGER;

  const chunks: { rows: string[]; bytes: number }[] = [];
  let currentRows: string[] = [];
  const headerBytes = utf8Encoder.encode(`${bom}${header}\n`).byteLength;
  let currentBytes = headerBytes;

  for (const item of assets) {
    const row = serializeRow(item, platform);
    const rowBytes = utf8Encoder.encode(`${row}\n`).byteLength;

    if (
      currentRows.length > 0 &&
      (currentRows.length >= maxRows || currentBytes + rowBytes > maxBytes)
    ) {
      chunks.push({ rows: currentRows, bytes: currentBytes });
      currentRows = [];
      currentBytes = headerBytes;
    }

    currentRows.push(row);
    currentBytes += rowBytes;
  }

  if (currentRows.length > 0 || chunks.length === 0) {
    chunks.push({ rows: currentRows, bytes: currentBytes });
  }

  return chunks.map((chunk, idx) => {
    const content = `${bom}${[header, ...chunk.rows].join('\n')}`;
    const name =
      chunks.length === 1 ? `${prefix}.csv` : `${prefix}-part${idx + 1}.csv`;
    return {
      name,
      content,
      rowCount: chunk.rows.length,
      byteSize: utf8Encoder.encode(content).byteLength,
    };
  });
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/csv;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
