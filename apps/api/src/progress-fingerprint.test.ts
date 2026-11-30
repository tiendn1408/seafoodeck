import assert from 'node:assert/strict';
import test from 'node:test';
import { itemFingerprint, scenarioFingerprint } from './progress-fingerprint';

const names = [
  { kind: 'vi', label: 'Cá hồi' },
  { kind: 'en', label: 'Salmon' },
  { kind: 'ja', label: 'サーモン' },
  { kind: 'scientific', label: 'Salmo salar' },
];

test('itemFingerprint ignores input order and whitespace', () => {
  const base = itemFingerprint(names);
  assert.match(base, /^[0-9a-f]{64}$/);
  assert.equal(itemFingerprint([...names].reverse()), base);
  assert.equal(itemFingerprint(names.map((n) => ({ ...n, label: ` ${n.label} ` }))), base);
});

test('itemFingerprint changes when a label changes', () => {
  const changed = names.map((n) => (n.kind === 'en' ? { ...n, label: 'Atlantic salmon' } : n));
  assert.notEqual(itemFingerprint(changed), itemFingerprint(names));
});

test('itemFingerprint ignores unknown extra fields', () => {
  const extra = names.map((n) => ({
    ...n,
    note: 'x',
    sku: 'SKU1',
    imageId: 'img',
  }));
  assert.equal(itemFingerprint(extra), itemFingerprint(names));
});

const scenario = {
  prompt: 'Which is it?',
  options: [
    { label: 'A', correct: true },
    { label: 'B', correct: false },
  ],
  followUps: [{ label: 'F', correct: true }],
};

test('scenarioFingerprint ignores option order and extra fields', () => {
  const base = scenarioFingerprint(scenario);
  assert.equal(
    scenarioFingerprint({
      ...scenario,
      options: [...scenario.options].reverse(),
    }),
    base,
  );
  assert.equal(
    scenarioFingerprint({
      ...scenario,
      options: scenario.options.map((o) => ({ ...o, id: 'q' })),
    }),
    base,
  );
});

test('scenarioFingerprint changes on prompt, label or correct change', () => {
  const base = scenarioFingerprint(scenario);
  assert.notEqual(scenarioFingerprint({ ...scenario, prompt: 'Other?' }), base);
  assert.notEqual(
    scenarioFingerprint({
      ...scenario,
      options: [
        { label: 'A', correct: false },
        { label: 'B', correct: false },
      ],
    }),
    base,
  );
  assert.notEqual(
    scenarioFingerprint({
      ...scenario,
      followUps: [{ label: 'G', correct: true }],
    }),
    base,
  );
});

test('itemFingerprint is stable across NFC and NFD forms', () => {
  for (const label of ['Cá hồi', 'ブリ']) {
    const a = [{ kind: 'vi', label: label.normalize('NFC') }];
    const b = [{ kind: 'vi', label: label.normalize('NFD') }];
    assert.notEqual(a[0].label, b[0].label);
    assert.equal(itemFingerprint(a), itemFingerprint(b));
  }
});

test('itemFingerprint has no delimiter collisions', () => {
  assert.notEqual(
    itemFingerprint([
      { kind: 'vi', label: 'a|b' },
      { kind: 'vi', label: 'c' },
    ]),
    itemFingerprint([
      { kind: 'vi', label: 'a' },
      { kind: 'vi', label: 'b|c' },
    ]),
  );
});

test('scenarioFingerprint changes when a followUp correct flips', () => {
  assert.notEqual(
    scenarioFingerprint({ followUps: [{ label: 'F', correct: true }] }),
    scenarioFingerprint({ followUps: [{ label: 'F', correct: false }] }),
  );
});

// Values computed before guide steps existed: a case without `guideSteps` must keep them.
test('scenarioFingerprint of a case without steps keeps its pre-steps value', () => {
  assert.equal(
    scenarioFingerprint(scenario),
    'ea19ed401168529fb5866e3ece6a4e409aae8b2e3fc2ce284d43d13fc2b8ab1a',
  );
  assert.equal(
    scenarioFingerprint({
      prompt: 'Tôm hấp',
      options: [
        { label: '0306.17', correct: true },
        { label: '1605.21', correct: false },
      ],
    }),
    '45f80a31bdf6ca145b941b6e9a3283a5e30fd2618ff57ae147049e0206d4a3ef',
  );
  assert.equal(scenarioFingerprint({ ...scenario, guideSteps: [] }), scenarioFingerprint(scenario));
});

const steps = [
  {
    prompt: 'Tươi hay chế biến?',
    options: [
      { label: 'Tươi', correct: false },
      { label: 'Đã hấp chín', correct: true },
    ],
    trap: 'Hấp chín là chế biến.',
  },
  {
    prompt: 'Còn vỏ hay bóc vỏ?',
    options: [
      { label: 'Còn vỏ', correct: true },
      { label: 'Bóc vỏ', correct: false },
    ],
  },
];

test('scenarioFingerprint with steps differs from without and ignores option order in a step', () => {
  const base = scenarioFingerprint({ ...scenario, guideSteps: steps });
  assert.notEqual(base, scenarioFingerprint(scenario));
  assert.equal(
    scenarioFingerprint({
      ...scenario,
      guideSteps: steps.map((s) => ({ ...s, options: [...s.options].reverse() })),
    }),
    base,
  );
});

test('scenarioFingerprint changes on a step label, correct flag, trap, prompt or order', () => {
  const base = scenarioFingerprint({ ...scenario, guideSteps: steps });
  const edit = (fn: (s: typeof steps) => void) => {
    const copy = JSON.parse(JSON.stringify(steps)) as typeof steps;
    fn(copy);
    return scenarioFingerprint({ ...scenario, guideSteps: copy });
  };
  assert.notEqual(
    edit((s) => (s[0].options[0].label = 'Đông lạnh')),
    base,
  );
  assert.notEqual(
    edit((s) => {
      s[0].options[0].correct = true;
      s[0].options[1].correct = false;
    }),
    base,
  );
  assert.notEqual(
    edit((s) => (s[0].trap = 'Khác.')),
    base,
  );
  assert.notEqual(
    edit((s) => (s[1] = { ...s[1], trap: 'Mới.' })),
    base,
  );
  assert.notEqual(
    edit((s) => (s[1].prompt = 'Khác?')),
    base,
  );
  assert.notEqual(
    edit((s) => s.reverse()),
    base,
  );
});

test('scenarioFingerprint ignores a legacy `steps` key (older content shape)', () => {
  const legacy = [
    {
      question: 'Hàng đã qua chế biến chưa?',
      options: [
        { label: 'Rồi', correct: true },
        { label: 'Chưa', correct: false },
      ],
      explanation: 'Đã hấp chín.',
    },
  ];
  const withLegacy = (data: object) =>
    scenarioFingerprint(data as Parameters<typeof scenarioFingerprint>[0]);
  assert.equal(withLegacy({ ...scenario, steps: legacy }), scenarioFingerprint(scenario));
  assert.equal(
    withLegacy({ ...scenario, steps: legacy }),
    'ea19ed401168529fb5866e3ece6a4e409aae8b2e3fc2ce284d43d13fc2b8ab1a',
  );
  assert.equal(
    withLegacy({ ...scenario, guideSteps: steps, steps: legacy }),
    scenarioFingerprint({ ...scenario, guideSteps: steps }),
  );
});
