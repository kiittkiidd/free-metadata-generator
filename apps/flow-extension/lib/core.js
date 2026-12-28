export function parseCsvRows(text) {
  const input = String(text ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
}

export function looksLikeCsv(rawText) {
  const trimmed = String(rawText ?? '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) return false;
  const firstLine = trimmed.split(/\r?\n/, 1)[0].toLowerCase();
  const cols = firstLine.split(',').map((part) => part.trim().replace(/^"|"$/g, ''));
  return cols.includes('prompt');
}

export function parsePromptInput(rawText, source = 'auto') {
  const trimmed = String(rawText ?? '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) return [];

  const useCsv = source === 'csv' || (source === 'auto' && looksLikeCsv(trimmed));
  if (useCsv) {
    const rows = parseCsvRows(trimmed);
    if (rows.length === 0) return [];

    const headerCols = rows[0].map((col) => col.trim().toLowerCase());
    const hasHeader = headerCols.includes('prompt');
    const promptIdx = hasHeader ? headerCols.indexOf('prompt') : 0;
    const dataRows = hasHeader ? rows.slice(1) : rows;

    return dataRows
      .map((cells) => (cells[promptIdx] ?? '').trim())
      .filter(Boolean);
  }

  return trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function computeDelayMs(delaySeconds) {
  const safeSec = Math.max(1, Math.min(300, Number(delaySeconds) || 5));
  return Math.round(safeSec * 1000);
}

export function sanitizeClassName(cls) {
  const value = String(cls ?? '').trim();
  if (!value) return '';
  if (/^(_ngcontent-|_nghost-|ng-|cdk-|mat-mdc-ripple|mat-ripple)/.test(value)) return '';
  if (!/^[a-zA-Z_-][a-zA-Z0-9_-]{0,48}$/.test(value)) return '';
  return value;
}

export function isErrorMessageText(text) {
  const value = String(text ?? '').trim();
  if (!value) return false;
  return /(something went wrong|try again|rate limit|too many requests|quota|out of credits|insufficient credits|violates|policy|blocked|unable to generate|failed to generate|captcha|verify you are human|unusual traffic)/i.test(
    value,
  );
}

export function isFlowUrl(url) {
  try {
    const parsed = new URL(url);
    return (
      parsed.hostname === 'flow.google.com' ||
      (parsed.hostname === 'labs.google' && parsed.pathname.includes('/flow'))
    );
  } catch {
    return false;
  }
}

export function isAdobeUploadsUrl(url) {
  try {
    const parsed = new URL(url);
    return (
      parsed.hostname === 'contributor.stock.adobe.com' &&
      parsed.pathname.includes('/uploads')
    );
  } catch {
    return false;
  }
}

export function isAdobeCheckboxMatch(text, target) {
  const norm = String(text ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!norm) return false;
  if (target === 'ai') return norm.includes('created using generative ai tools');
  if (target === 'fictional') return norm.includes('people and property are fictional');
  if (target === 'selectAll') return norm === 'select all';
  return false;
}

export function clampAdobeDelayMs(delayMs) {
  const num = Number(delayMs);
  if (!Number.isFinite(num)) return 500;
  return Math.max(200, Math.min(10000, Math.round(num)));
}
