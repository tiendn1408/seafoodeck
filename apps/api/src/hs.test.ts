import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { validateHs, validateSteps, type HsData, type HsStep } from './hs';

const step = (over: Partial<HsStep> = {}): HsStep => ({
  prompt: 'Hàng tươi, đông lạnh hay đã chế biến?',
  options: [
    { label: 'Tươi', correct: false },
    { label: 'Đã hấp chín', correct: true },
  ],
  trap: 'Hấp chín là đã chế biến, không còn ở chương 03.',
  ...over,
});
const isStepsError = (e: unknown) =>
  e instanceof BadRequestException && e.message.startsWith('Các bước dẫn không hợp lệ: ');

test('validateSteps accepts a valid 1-step and a valid 3-step case', () => {
  validateSteps([step()], 'code');
  validateSteps(
    [step(), step({ trap: undefined }), step({ prompt: 'Còn vỏ hay bóc vỏ?' })],
    'code',
  );
  validateSteps(
    [
      step({
        options: Array.from({ length: 6 }, (_, i) => ({ label: `L${i}`, correct: i === 5 })),
      }),
    ],
    'code',
  );
  validateSteps([step({ prompt: 'p'.repeat(500), trap: 't'.repeat(400) })], 'code');
});

test('validateSteps rejects each broken rule with a specific message', () => {
  const cases: [string, unknown, string?][] = [
    ['0 steps', []],
    ['4 steps', [step(), step(), step(), step()]],
    [
      'no correct option',
      [
        step({
          options: [
            { label: 'A', correct: false },
            { label: 'B', correct: false },
          ],
        }),
      ],
    ],
    [
      'two correct options',
      [
        step({
          options: [
            { label: 'A', correct: true },
            { label: 'B', correct: true },
          ],
        }),
      ],
    ],
    ['1 option', [step({ options: [{ label: 'A', correct: true }] })]],
    [
      '7 options',
      [
        step({
          options: Array.from({ length: 7 }, (_, i) => ({ label: `L${i}`, correct: i === 0 })),
        }),
      ],
    ],
    ['empty prompt', [step({ prompt: '' })]],
    ['blank prompt', [step({ prompt: '   ' })]],
    ['prompt 501 chars', [step({ prompt: 'p'.repeat(501) })]],
    ['trap 401 chars', [step({ trap: 't'.repeat(401) })]],
    ['trap not a string', [{ ...step(), trap: 5 }]],
    [
      'empty option label',
      [
        step({
          options: [
            { label: '', correct: true },
            { label: 'B', correct: false },
          ],
        }),
      ],
    ],
    [
      'option label 201 chars',
      [
        step({
          options: [
            { label: 'x'.repeat(201), correct: true },
            { label: 'B', correct: false },
          ],
        }),
      ],
    ],
    [
      'correct not boolean',
      [
        {
          ...step(),
          options: [
            { label: 'A', correct: 'yes' },
            { label: 'B', correct: false },
          ],
        },
      ],
    ],
    ['step not an object', ['step']],
    ['options not an array', [{ prompt: 'P', options: 'A' }]],
    ['non-array', { 0: step() }],
    ['steps on insufficient', [step()], 'insufficient'],
  ];
  const messages = new Set<string>();
  for (const [name, steps, kind] of cases) {
    let message = '';
    assert.throws(
      () => validateSteps(steps, kind ?? 'code'),
      (e: unknown) => ((message = (e as Error).message), isStepsError(e)),
      name,
    );
    messages.add(message);
  }
  assert.ok(messages.size >= 8, 'each rule names its own reason');
});

const tariff = { code: '160521', level: 6, source: 'Biểu thuế 2026', reviewedBy: 'rv' };
const codeCase = (over: Partial<HsData> = {}): HsData => ({
  prompt: 'Tôm thẻ hấp chín còn vỏ, đông lạnh',
  explanation: 'Đã hấp chín nên sang chương 16.',
  kind: 'code',
  facts: { cooked: true },
  options: [
    { label: '1605.21', correct: true },
    { label: '0306.17', correct: false },
  ],
  guideSteps: [step()],
  ...over,
});

test('validateHs: a code case with valid steps passes with an approved tariff only', () => {
  validateHs(codeCase(), tariff);
  assert.throws(
    () => validateHs(codeCase(), null),
    (e: unknown) =>
      e instanceof BadRequestException && e.message === 'Nguồn/mã HS chưa được duyệt.',
  );
  assert.throws(
    () => validateHs(codeCase(), { ...tariff, reviewedBy: null }),
    (e: unknown) =>
      e instanceof BadRequestException && e.message === 'Nguồn/mã HS chưa được duyệt.',
  );
});

test('validateHs: a code case with invalid steps is rejected', () => {
  assert.throws(() => validateHs(codeCase({ guideSteps: [] }), tariff), isStepsError);
  assert.throws(
    () => validateHs(codeCase({ guideSteps: [step({ trap: 't'.repeat(401) })] }), tariff),
    isStepsError,
  );
});

test('validateHs: a case without steps behaves as before; an insufficient case with steps is rejected', () => {
  validateHs(codeCase({ guideSteps: undefined }), tariff);
  const insufficient: HsData = {
    prompt: 'Tôm đông lạnh',
    explanation: 'Thiếu dữ kiện.',
    kind: 'insufficient',
    facts: { cooked: 'unknown' },
    requiredFact: 'cooked',
    options: [
      { label: 'Chưa đủ thông tin', correct: true },
      { label: '0306.17', correct: false },
    ],
    followUps: [{ label: 'Đã hấp chưa?', correct: true, fact: 'cooked' }],
  };
  validateHs(insufficient, null);
  assert.throws(() => validateHs({ ...insufficient, guideSteps: [step()] }, null), isStepsError);
});

test('validateSteps rejects duplicate option labels in one step (trimmed, case-insensitive)', () => {
  assert.throws(
    () =>
      validateSteps(
        [
          step({
            options: [
              { label: 'Đã hấp chín', correct: true },
              { label: '  đã HẤP chín ', correct: false },
            ],
          }),
        ],
        'code',
      ),
    (e: unknown) =>
      e instanceof BadRequestException &&
      e.message === 'Các bước dẫn không hợp lệ: bước 1 có hai lựa chọn trùng nhau.',
  );
  // The same label in two different steps is fine.
  validateSteps([step(), step()], 'code');
});

/** Older content stores `steps: [{ question, options, explanation }]`; it must be ignored. */
const legacySteps = [
  {
    question: 'Hàng đã qua chế biến chưa?',
    options: [
      { label: 'Rồi', correct: true },
      { label: 'Chưa', correct: false },
    ],
    explanation: 'Đã hấp chín.',
  },
];

test('validateHs: a legacy `steps` key (older shape) is ignored, with or without guideSteps', () => {
  const legacy = { ...codeCase({ guideSteps: undefined }), steps: legacySteps } as HsData;
  validateHs(legacy, tariff);
  validateHs({ ...codeCase(), steps: legacySteps } as HsData, tariff);
  // Even a legacy key on an insufficient case is not read as guide steps.
  const insufficient = {
    prompt: 'Tôm đông lạnh',
    explanation: 'Thiếu dữ kiện.',
    kind: 'insufficient',
    facts: { cooked: 'unknown' },
    requiredFact: 'cooked',
    options: [
      { label: 'Chưa đủ thông tin', correct: true },
      { label: '0306.17', correct: false },
    ],
    followUps: [{ label: 'Đã hấp chưa?', correct: true, fact: 'cooked' }],
    steps: legacySteps,
  } as HsData;
  validateHs(insufficient, null);
});
