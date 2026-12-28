import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampAdobeDelayMs,
  computeDelayMs,
  isAdobeCheckboxMatch,
  isAdobeUploadsUrl,
  isErrorMessageText,
  isFlowUrl,
  parseCsvRows,
  parsePromptInput,
  sanitizeClassName,
} from '../lib/core.js';

test('parseCsvRows handles quoted commas, escaped quotes, and multiline prompts', () => {
  const csv = [
    'prompt,notes',
    '"Warm sunset, ""golden hour""\nminimal desk",ok',
    'Single plain prompt,ok',
  ].join('\n');

  const rows = parseCsvRows(csv);
  assert.equal(rows.length, 3);
  assert.equal(rows[1][0], 'Warm sunset, "golden hour"\nminimal desk');
});

test('parsePromptInput handles plain lines and CSV with prompt column', () => {
  assert.deepEqual(parsePromptInput('First prompt\n\nSecond prompt\n', 'auto'), [
    'First prompt',
    'Second prompt',
  ]);

  assert.deepEqual(
    parsePromptInput('id,prompt\n1,"Red lanterns, blue hour"\n2,Minimal desk', 'auto'),
    ['Red lanterns, blue hour', 'Minimal desk'],
  );

  assert.deepEqual(parsePromptInput('Only prompt column\nSecond line', 'csv'), [
    'Only prompt column',
    'Second line',
  ]);
});

test('computeDelayMs enforces min 1s and default 5s', () => {
  assert.equal(computeDelayMs(0), 5000);
  assert.equal(computeDelayMs(0.2), 1000);
  assert.equal(computeDelayMs(3), 3000);
  assert.equal(computeDelayMs(5), 5000);
  assert.equal(computeDelayMs(999), 300000);
});

test('sanitizeClassName filters ephemeral Angular hashes', () => {
  assert.equal(sanitizeClassName('_ngcontent-ng-c123456'), '');
  assert.equal(sanitizeClassName('cdk-overlay-pane'), '');
  assert.equal(sanitizeClassName('prompt-bar'), 'prompt-bar');
});

test('isErrorMessageText and isFlowUrl match expected targets', () => {
  assert.equal(isErrorMessageText('Something went wrong. Please try again.'), true);
  assert.equal(isErrorMessageText('Saved to library'), false);
  assert.equal(isFlowUrl('https://flow.google.com/project/123'), true);
  assert.equal(isFlowUrl('https://labs.google/fx/tools/flow'), true);
  assert.equal(isFlowUrl('https://example.com/flow'), false);
});

test('Adobe Stock URL, checkbox matchers, and delay clamping work', () => {
  assert.equal(isAdobeUploadsUrl('https://contributor.stock.adobe.com/en/uploads'), true);
  assert.equal(isAdobeUploadsUrl('https://contributor.stock.adobe.com/en/portfolio'), false);
  assert.equal(isAdobeUploadsUrl('https://example.com/en/uploads'), false);

  assert.equal(isAdobeCheckboxMatch('Created using generative AI tools', 'ai'), true);
  assert.equal(isAdobeCheckboxMatch('People and Property are fictional', 'fictional'), true);
  assert.equal(isAdobeCheckboxMatch('Select All', 'selectAll'), true);
  assert.equal(isAdobeCheckboxMatch('Include in submission', 'ai'), false);
  assert.equal(isAdobeCheckboxMatch('Deselect All files', 'selectAll'), false);

  assert.equal(clampAdobeDelayMs(50), 200);
  assert.equal(clampAdobeDelayMs(600), 600);
  assert.equal(clampAdobeDelayMs('bad'), 500);
  assert.equal(clampAdobeDelayMs(50000), 10000);
});
