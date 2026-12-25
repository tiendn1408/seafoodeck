import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { FEEDBACK_KINDS, itemLabelOf, parseFeedback } from './feedback';

const ok = { kind: 'bug', message: 'Ảnh bị mờ', page: '/learn/flashcard' };
const rejects = (body: unknown, pattern: RegExp) =>
  assert.throws(
    () => parseFeedback(body),
    (e: unknown) => e instanceof BadRequestException && pattern.test((e as Error).message),
  );

test('kinds are exactly bug, content, idea', () => {
  assert.deepEqual([...FEEDBACK_KINDS], ['bug', 'content', 'idea']);
});

test('a minimal body is accepted; a missing context becomes {}', () => {
  assert.deepEqual(parseFeedback(ok), { ...ok, context: {} });
  for (const kind of FEEDBACK_KINDS) assert.equal(parseFeedback({ ...ok, kind }).kind, kind);
});

test('the message is trimmed; unknown context keys are dropped', () => {
  const parsed = parseFeedback({
    ...ok,
    message: '  sai tên  \n',
    context: {
      userAgent: 'UA',
      viewport: '390x844',
      sessionId: 's1',
      questionId: 'q1',
      targetLabel: 'Cá ngừ',
      answer: 'secret',
      options: 'a,b',
    },
  });
  assert.equal(parsed.message, 'sai tên');
  assert.deepEqual(parsed.context, {
    userAgent: 'UA',
    viewport: '390x844',
    sessionId: 's1',
    questionId: 'q1',
    targetLabel: 'Cá ngừ',
  });
});

test('message length: 1000 characters accepted, 1001 rejected, empty and blank rejected', () => {
  assert.equal(parseFeedback({ ...ok, message: 'x'.repeat(1000) }).message.length, 1000);
  rejects({ ...ok, message: 'x'.repeat(1001) }, /1000/);
  rejects({ ...ok, message: '' }, /nội dung/i);
  rejects({ ...ok, message: '   \n\t' }, /nội dung/i);
  rejects({ ...ok, message: 12 }, /nội dung/i);
});

test('unknown kind, long page, bad context values and non-object bodies are rejected', () => {
  rejects({ ...ok, kind: 'praise' }, /loại/i);
  rejects({ ...ok, kind: undefined }, /loại/i);
  assert.equal(parseFeedback({ ...ok, page: 'p'.repeat(200) }).page.length, 200);
  rejects({ ...ok, page: 'p'.repeat(201) }, /trang/i);
  rejects({ ...ok, page: 3 }, /trang/i);
  assert.equal(
    parseFeedback({ ...ok, context: { viewport: 'v'.repeat(200) } }).context.viewport?.length,
    200,
  );
  rejects({ ...ok, context: { viewport: 'v'.repeat(201) } }, /ngữ cảnh/i);
  rejects({ ...ok, context: { questionId: 7 } }, /ngữ cảnh/i);
  rejects({ ...ok, context: ['a'] }, /ngữ cảnh/i);
  rejects({ ...ok, context: 'x' }, /ngữ cảnh/i);
  for (const body of [null, undefined, 'text', 5, ['bug'], () => ok])
    rejects(body, /góp ý không hợp lệ/i);
});

test('parseFeedback drops client-supplied server keys targetId and itemLabel', () => {
  const r = parseFeedback({ ...ok, context: { questionId: 'q1', targetId: 't', itemLabel: 'x' } });
  assert.deepEqual(r.context, { questionId: 'q1' });
});

test('itemLabelOf: the item name per question type; HS uses the prompt first line', () => {
  const opts = [
    { id: 'a', label: 'Cá ngừ' },
    { id: 'b', label: 'Cá thu' },
  ];
  const base = { targetId: 't', prompt: 'Chọn tên đúng\ndòng hai' };
  assert.equal(
    itemLabelOf({ ...base, type: 'flashcard', front: 'Tôm sú', prompt: 'Tên khoa học' }),
    'Tôm sú',
  );
  assert.equal(itemLabelOf({ ...base, type: 'image', options: opts, correct: 'b' }), 'Cá thu');
  // Options of a mixed round may be foreign names.
  assert.equal(
    itemLabelOf({ ...base, type: 'image', targetName: 'Tôm sú', options: opts, correct: 'b' }),
    'Tôm sú',
  );
  assert.equal(itemLabelOf({ ...base, type: 'listening', options: opts, correct: 'a' }), 'Cá ngừ');
  assert.equal(
    itemLabelOf({ ...base, type: 'match', prompt: 'Ghép tên thương mại' }),
    'Ghép tên thương mại',
  );
  assert.equal(
    itemLabelOf({
      ...base,
      type: 'hs',
      prompt: 'Lô cá ngừ đông lạnh nguyên con\nChi tiết',
      options: [{ id: 'c', label: '0303.42' }],
      correct: 'c',
    }),
    'Lô cá ngừ đông lạnh nguyên con',
  );
  assert.equal(
    itemLabelOf({
      ...base,
      type: 'code',
      prompt: 'Cá ngừ vây vàng · Phi lê đông lạnh',
      targetName: 'Cá ngừ vây vàng · 0304.87',
      options: [{ id: 'c', label: '0304.87' }],
      correct: 'c',
    }),
    'Cá ngừ vây vàng · Phi lê đông lạnh',
  );
  // No front and no matching option: the prompt's first line.
  assert.equal(
    itemLabelOf({ ...base, type: 'image', options: opts, correct: 'zz' }),
    'Chọn tên đúng',
  );
});
