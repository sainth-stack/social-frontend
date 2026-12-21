import assert from 'node:assert/strict';

import { markdownToPlainText, parseInline, parseMarkdown } from './markdown';

assert.deepEqual(parseInline('You spent **₹9,589** on *food* via `UPI`'), [
  { text: 'You spent ' },
  { text: '₹9,589', bold: true },
  { text: ' on ' },
  { text: 'food', italic: true },
  { text: ' via ' },
  { text: 'UPI', code: true },
]);
assert.deepEqual(parseInline('**Swiggy — *11 orders***'), [{ text: 'Swiggy — ', bold: true }, { text: '11 orders', bold: true, italic: true }]);
assert.deepEqual(parseInline('snake_case_name and 2*3*4 stay plain'), [{ text: 'snake_case_name and 2*3*4 stay plain' }]);
assert.deepEqual(parseInline('see [Money](https://example.com/m)'), [{ text: 'see ' }, { text: 'Money', href: 'https://example.com/m' }]);
assert.deepEqual(parseInline('a lone ** pair'), [{ text: 'a lone ** pair' }]);

const blocks = parseMarkdown([
  '## November review',
  'You spent **₹68,473**.',
  'Saved 28%.',
  '',
  '**What to change**',
  '- Cut delivery to **3 a week**',
  '  - Sundays are heaviest',
  '- Cancel one streaming app',
  '  that you rarely open',
  '1. First',
  '2) Second',
  '',
  '> Only November data so far',
  '---',
  '| Merchant | Orders |',
  '|---|---:|',
  '| Swiggy | 11 |',
  '| Zomato | 11 |',
].join('\n'));

assert.equal(blocks[0].type, 'heading');
assert.deepEqual(blocks[1], { type: 'paragraph', spans: [{ text: 'You spent ' }, { text: '₹68,473', bold: true }, { text: '.\nSaved 28%.' }] });
assert.deepEqual(blocks[2], { type: 'paragraph', spans: [{ text: 'What to change', bold: true }] });
assert.equal(blocks[3].type, 'list');
if (blocks[3].type === 'list') {
  assert.deepEqual(blocks[3].items.map((item) => [item.depth, item.number]), [[0, null], [1, null], [0, null], [0, '1.'], [0, '2.']]);
  assert.equal(blocks[3].items[2].spans.map((span) => span.text).join(''), 'Cancel one streaming app that you rarely open');
}
assert.equal(blocks[4].type, 'quote');
assert.equal(blocks[5].type, 'rule');
assert.equal(blocks[6].type, 'table');
if (blocks[6].type === 'table') {
  assert.equal(blocks[6].header.length, 2);
  assert.equal(blocks[6].rows.length, 2);
  assert.equal(blocks[6].rows[1][0][0].text, 'Zomato');
}

const grouped = parseMarkdown('**Food**\n- 22 orders\n- mostly small\n**Shopping**\n- 3 purchases');
assert.deepEqual(grouped.map((block) => block.type), ['paragraph', 'list', 'paragraph', 'list']);
if (grouped[3].type === 'list') assert.equal(grouped[3].items[0].spans[0].text, '3 purchases');

assert.equal(markdownToPlainText('**Hi** there\n- one\n- *two*'), 'Hi there\n\n• one\n• two');
assert.deepEqual(parseMarkdown(''), []);

console.log('markdown tests passed');
