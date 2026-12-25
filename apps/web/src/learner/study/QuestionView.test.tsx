import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, useState } from 'react';
import { renderToString } from 'react-dom/server';
import type { ApiQuestion, Game, Score } from '../../pilot/api';
import { QuestionView, draftStorageKey } from './QuestionView';
import type { SpeciesRef } from './species';
import { button, click, mount, unmountAll } from '../testDom';

function render(q: ApiQuestion, species: SpeciesRef | null) {
  const game: Game = {
    id: 'g-image',
    releaseId: 'rel-1',
    internal: true,
    mode: 'image',
    expiresAt: '2026-11-19T10:00:00.000Z',
    questions: [q],
  };
  const host = document.createElement('div');
  host.innerHTML = renderToString(
    <QuestionView
      game={game}
      q={q}
      index={0}
      species={species}
      speciesSettled
      onScore={() => {}}
      onNext={() => {}}
      onRefresh={async () => undefined}
    />,
  );
  return host;
}

const question: ApiQuestion = {
  id: 'q-image',
  type: 'image',
  prompt: 'Nhìn hình, chọn đúng loài',
  options: [
    { id: 'o1', label: 'Mực ống' },
    { id: 'o2', label: 'Hải sâm' },
    { id: 'o3', label: 'Vẹm xanh' },
  ],
  image: { url: 'https://example.invalid/opaque.jpg', expiresIn: 300 },
  unavailable: false,
};

describe('QuestionView in image mode before the answer', () => {
  it.each([
    ['no species resolved', null],
    ['a species ref leaked in', { revisionId: 'rev-squid', group: 'mollusc' } as SpeciesRef],
  ])('shows no species name, group tag or photo credit (%s)', (_, species) => {
    const host = render(question, species);
    expect(host.querySelector('img')?.getAttribute('src')).toBe(question.image!.url);
    expect(host.querySelector('.cover-title')).toBeNull();
    expect(host.querySelector('.cover-names')).toBeNull();
    expect(host.querySelector('.cover-tags, .cover-group, .cover-family')).toBeNull();
    expect(host.querySelector('.cover-credit, .pilot-media-credit')).toBeNull();
    expect(host.textContent).not.toMatch(/Nhuyễn thể|Giáp xác|Chưa phân nhóm|Cá\b/);
    // Only the prompt is a heading; the options are the only names on screen.
    expect([...host.querySelectorAll('h1')].map((h) => h.textContent)).toEqual([
      'Nhìn hình, chọn đúng loài',
    ]);
  });
});

class FakeUtterance {
  voice: SpeechSynthesisVoice | null = null;
  lang = '';
  rate = 1;
  constructor(public text: string) {}
}

function installSpeech() {
  const synth = {
    getVoices: () =>
      [
        { name: 'Samantha', lang: 'en-US' },
        { name: 'Kyoko', lang: 'ja-JP' },
      ] as SpeechSynthesisVoice[],
    speak: vi.fn(),
    cancel: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  return synth;
}

function stubReveal(audio: { url: string; expiresIn: number } | null) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            label: 'Blue mussel',
            pronunciation: null,
            source: 's',
            audioAssetId: null,
            audio,
          }),
          { status: 200 },
        ),
      ),
    ),
  );
}

const flashcard = (id: string, prompt: string): ApiQuestion => ({
  id,
  type: 'flashcard',
  prompt,
  front: 'Vẹm xanh',
  unavailable: false,
});
const sessionOf = (questions: ApiQuestion[]): Game => ({
  id: 'g-fc',
  releaseId: 'rel-1',
  internal: true,
  mode: 'flashcard',
  expiresAt: '2026-11-19T10:00:00.000Z',
  questions,
});
function view(q: ApiQuestion) {
  return (
    <QuestionView
      game={sessionOf([q])}
      q={q}
      index={0}
      species={null}
      speciesSettled
      onScore={() => {}}
      onNext={() => {}}
      onRefresh={async () => undefined}
    />
  );
}

describe('QuestionView machine voice', () => {
  afterEach(() => {
    unmountAll();
    vi.unstubAllGlobals();
    localStorage.clear();
  });
  const flip = async (host: HTMLElement) => {
    // A new card ignores the taps of its first 300 ms.
    await act(async () => void (await new Promise((r) => setTimeout(r, 310))));
    await click(button(host, 'Chạm để lật thẻ'));
    await act(async () => void (await new Promise((r) => setTimeout(r, 5))));
  };
  it.each(['Tên tiếng Anh', 'Tên tiếng Nhật', 'Tên khoa học'])(
    'offers the machine voice on a revealed %s card without approved audio',
    async (prompt) => {
      installSpeech();
      stubReveal(null);
      const host = mount(view(flashcard('q-' + prompt, prompt)));
      await flip(host);
      expect(host.textContent).toContain('Giọng máy, tham khảo');
      expect(host.textContent).toContain('Chưa có bản thu');
    },
  );
  it('shows only the approved player when the reveal has audio', async () => {
    installSpeech();
    stubReveal({ url: 'https://example.invalid/a.mp3', expiresIn: 300 });
    const host = mount(view(flashcard('q-audio', 'Tên tiếng Anh')));
    await flip(host);
    expect(host.textContent).not.toContain('Giọng máy, tham khảo');
    expect(host.textContent).not.toContain('Chưa có bản thu');
  });
  it('never shows the machine voice on a listening question', () => {
    installSpeech();
    const q: ApiQuestion = {
      id: 'q-listen',
      type: 'listening',
      prompt: 'Nghe và chọn',
      options: [{ id: 'o1', label: 'Vẹm xanh' }],
      unavailable: false,
    };
    const host = mount(view(q));
    expect(host.textContent).not.toContain('Giọng máy, tham khảo');
  });
  const voiceQ: ApiQuestion = {
    id: 'q-voice',
    type: 'listening',
    prompt: 'Nghe và chọn',
    options: [{ id: 'o1', label: 'Vẹm xanh' }],
    voice: { kind: 'en', text: 'Blue mussel' },
    unavailable: false,
  };
  it('voice listening shows the machine voice without the spoken name', () => {
    installSpeech();
    const host = mount(view(voiceQ));
    expect(host.textContent).toContain('Giọng máy, tham khảo');
    expect(button(host, 'Nghe')).toBeTruthy();
    expect(host.textContent).not.toContain('Blue mussel');
    expect(host.textContent).toContain('Bỏ qua câu');
    expect(host.textContent).not.toContain('Bỏ qua bản thu');
  });
  it('voice listening without a device voice says so and still offers skipping', () => {
    installSpeech();
    const q = { ...voiceQ, voice: { kind: 'scientific' as const, text: 'Mytilus edulis' } };
    // scientific uses en-US; drop the voices
    (window.speechSynthesis as unknown as { getVoices: () => unknown[] }).getVoices = () => [];
    const host = mount(view(q));
    expect(host.textContent).toContain('Thiết bị chưa có giọng đọc cho ngôn ngữ này.');
    expect(host.textContent).not.toContain('Mytilus');
    expect(host.textContent).toContain('Bỏ qua câu');
  });
  it('cancels speech when the card changes', async () => {
    const synth = installSpeech();
    stubReveal(null);
    function Host() {
      const [q, setQ] = useState(flashcard('q-1', 'Tên tiếng Anh'));
      return (
        <>
          <button data-testid="next" onClick={() => setQ(flashcard('q-2', 'Tên tiếng Anh'))} />
          {view(q)}
        </>
      );
    }
    const host = mount(<Host />);
    await flip(host);
    expect(host.textContent).toContain('Giọng máy, tham khảo');
    synth.cancel.mockClear();
    await click(host.querySelector('[data-testid=next]') as HTMLElement);
    expect(synth.cancel).toHaveBeenCalled();
  });
});

describe('QuestionView pair combo badges in matching', () => {
  afterEach(() => {
    unmountAll();
    localStorage.clear();
  });
  // Left options are displayed in this (shuffled) order: l3, l1, l2.
  const left = [
    { id: 'l3', label: 'Tôm sú' },
    { id: 'l1', label: 'Mực ống' },
    { id: 'l2', label: 'Hải sâm' },
  ];
  const right = [
    { id: 'r1', label: 'Squid' },
    { id: 'r2', label: 'Sea cucumber' },
    { id: 'r3', label: 'Tiger prawn' },
  ];
  const correct = { l1: 'r1', l2: 'r2', l3: 'r3' };
  /** `verdicts` follow the displayed order; false picks a wrong partner, null leaves it unpaired. */
  function matching(verdicts: (boolean | null)[], result: Partial<Score> | null, draft = true) {
    const q: ApiQuestion = {
      id: 'q-match',
      type: 'match',
      prompt: 'Ghép tên\nTên',
      left,
      right,
      unavailable: false,
    };
    const pairs: Record<string, string> = {};
    left.forEach((o, i) => {
      const v = verdicts[i];
      if (v === null) return;
      pairs[o.id] = v ? correct[o.id as keyof typeof correct] : 'r-wrong';
    });
    if (draft)
      localStorage.setItem(draftStorageKey(sessionOf([]).id, 'q-match'), JSON.stringify({ pairs }));
    if (result) {
      q.result = {
        answered: true,
        skipped: false,
        correct: false,
        selfRated: false,
        questionId: 'q-match',
        targetId: 't',
        skill: 's',
        contentVersion: 'v',
        explanation: '',
        correctPairs: correct,
        ...result,
      };
    }
    return mount(view(q));
  }
  /** The visible text of a badge: its text without the visually hidden part. */
  const visible = (b: Element | null) => {
    if (!b) return '';
    const copy = b.cloneNode(true) as Element;
    copy.querySelector('.study-visually-hidden')?.remove();
    return copy.textContent ?? '';
  };
  const badges = (host: HTMLElement) =>
    [...host.querySelectorAll('.pair-combo')].map((b) => visible(b));
  /** The badge text per displayed pair row, '' when none. */
  const perRow = (host: HTMLElement) =>
    [...host.querySelectorAll('[aria-label="Tên tiếng Việt"] > button')].map((b) =>
      visible(b.querySelector('.pair-combo')),
    );

  it('shows ×2 and ×3 on the second and third of three right pairs', () => {
    expect(perRow(matching([true, true, true], {}))).toEqual(['', '×2', '×3']);
  });
  it('shows nothing when the middle pair is wrong', () => {
    expect(perRow(matching([true, false, true], {}))).toEqual(['', '', '']);
  });
  it('shows ×2 on the second only when the third is wrong', () => {
    expect(perRow(matching([true, true, false], {}))).toEqual(['', '×2', '']);
  });
  it('shows ×2 on the third after a wrong first', () => {
    expect(perRow(matching([false, true, true], {}))).toEqual(['', '', '×2']);
  });
  it('counts an unpaired option as wrong', () => {
    expect(perRow(matching([true, null, true], {}))).toEqual(['', '', '']);
  });
  it('follows the displayed order of the left options', () => {
    const host = matching([true, true, true], {});
    const rows = [...host.querySelectorAll('[aria-label="Tên tiếng Việt"] > button')];
    expect(rows.map((r) => r.textContent?.slice(0, 6))).toEqual(['Tôm sú', 'Mực ốn', 'Hải sâ']);
    expect(badges(host)).toEqual(['×2', '×3']);
  });
  it('names the button with combo N exactly once and keeps the visible ×N', () => {
    const host = matching([true, true, true], {});
    const rows = [...host.querySelectorAll('[aria-label="Tên tiếng Việt"] > button')];
    const badge = rows[1]!.querySelector('.pair-combo')!;
    expect(badge.getAttribute('role')).toBeNull();
    expect(badge.getAttribute('aria-label')).toBeNull();
    expect(visible(badge)).toBe('×2');
    expect(badge.querySelector('.study-visually-hidden')?.textContent).toBe(' combo 2');
    expect(rows[1]!.textContent?.match(/combo 2/g)).toHaveLength(1);
    const times = [...badge.querySelectorAll('span')].find((n) => n.textContent === '×2');
    expect(times?.getAttribute('aria-hidden')).toBe('true');
    expect(
      badge.querySelector('.study-visually-hidden')?.closest('[aria-hidden="true"]'),
    ).toBeNull();
    expect(rows[2]!.textContent?.match(/combo 3/g)).toHaveLength(1);
  });
  it('staggers the reveal with a per-pair delay', () => {
    const host = matching([true, true, true], {});
    const delays = [...host.querySelectorAll('.pair-combo')].map((b) =>
      (b as HTMLElement).style.getPropertyValue('--pair-delay'),
    );
    expect(delays).toEqual(['100ms', '200ms']);
  });
  it('renders no badge before the result exists', () => {
    expect(badges(matching([true, true, true], null))).toEqual([]);
  });
  it('renders no badge for a skipped result', () => {
    expect(badges(matching([true, true, true], { skipped: true, answered: false }))).toEqual([]);
  });
  it('a restored session without a draft shows no badge and no verdict, but the correct pairs', () => {
    const host = matching([true, true, true], {}, false);
    expect(badges(host)).toEqual([]);
    expect(host.querySelector('.is-right, .is-wrong')).toBeNull();
    expect(host.textContent).not.toContain('combo');
    expect([...host.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'Mực ống — Squid',
      'Hải sâm — Sea cucumber',
      'Tôm sú — Tiger prawn',
    ]);
  });
});

describe('QuestionView image readiness and the time-up close', () => {
  const imageGame: Game = {
    id: 'g-image',
    releaseId: 'rel-1',
    internal: true,
    mode: 'image',
    expiresAt: '2026-11-27T10:00:00.000Z',
    questions: [question],
  };
  let bodies: { url: string; body: { key: string; answer: unknown } }[];
  afterEach(() => {
    unmountAll();
    vi.unstubAllGlobals();
    localStorage.clear();
  });
  function stubAttempts() {
    bodies = [];
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        bodies.push({ url: String(url), body: JSON.parse(String(init?.body)) });
        return Promise.resolve(
          new Response(
            JSON.stringify({
              answered: true,
              skipped: false,
              correct: false,
              selfRated: false,
              questionId: question.id,
              targetId: 't',
              skill: 'name',
              contentVersion: 'rel-1',
              explanation: 'Hết giờ, tính là chưa chính xác.',
              at: '2026-11-27T08:00:00.000Z',
              correctOption: 'o1',
            }),
            { status: 200 },
          ),
        );
      }),
    );
  }
  function show(q: ApiQuestion, extra: Partial<Parameters<typeof QuestionView>[0]> = {}) {
    return mount(
      <QuestionView
        game={{ ...imageGame, questions: [q] }}
        q={q}
        index={0}
        species={null}
        speciesSettled
        onScore={() => {}}
        onNext={() => {}}
        onRefresh={async () => undefined}
        {...extra}
      />,
    );
  }

  it('reports the image ready once it loads, not before', () => {
    const settled = vi.fn();
    const host = show(question, { onImageSettled: settled });
    expect(settled).not.toHaveBeenCalled();
    act(() => void host.querySelector('img')!.dispatchEvent(new Event('load')));
    expect(settled).toHaveBeenCalled();
  });

  it('reports ready when the image fails', () => {
    const settled = vi.fn();
    const host = show(question, { onImageSettled: settled });
    act(() => void host.querySelector('img')!.dispatchEvent(new Event('error')));
    expect(settled).toHaveBeenCalled();
  });

  it('reports ready at once for an unavailable question', () => {
    const settled = vi.fn();
    show({ ...question, unavailable: true, image: undefined }, { onImageSettled: settled });
    expect(settled).toHaveBeenCalled();
  });

  it('closeOut sends the selected option with the question token', async () => {
    stubAttempts();
    localStorage.setItem(
      draftStorageKey('g-image', question.id),
      JSON.stringify({ optionId: 'o2' }),
    );
    const handle = { current: null as null | { closeOut: () => Promise<void> } };
    show(question, { ref: handle });
    await act(async () => handle.current!.closeOut());
    const token = JSON.parse(
      localStorage.getItem(draftStorageKey('g-image', question.id) + ':key')!,
    );
    expect(bodies).toEqual([
      {
        url: '/api/v1/learning/sessions/g-image/questions/q-image/attempts',
        body: { key: token, answer: { optionId: 'o2' } },
      },
    ]);
  });

  it('mounts and submits without crypto.randomUUID (iOS Safari before 15.4)', async () => {
    stubAttempts();
    vi.stubGlobal('crypto', {
      getRandomValues: <T extends ArrayBufferView>(a: T) => a,
    });
    localStorage.setItem(
      draftStorageKey('g-image', question.id),
      JSON.stringify({ optionId: 'o2' }),
    );
    const handle = { current: null as null | { closeOut: () => Promise<void> } };
    show(question, { ref: handle });
    await act(async () => handle.current!.closeOut());
    const token = JSON.parse(
      localStorage.getItem(draftStorageKey('g-image', question.id) + ':key')!,
    );
    expect(token).toBe('00000000-0000-4000-8000-000000000000');
    expect(bodies).toEqual([
      {
        url: '/api/v1/learning/sessions/g-image/questions/q-image/attempts',
        body: { key: token, answer: { optionId: 'o2' } },
      },
    ]);
  });

  it('closeOut keeps the answer of its first call for every retry', async () => {
    stubAttempts();
    const fetchOk = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        bodies.push({ url: String(url), body: JSON.parse(String(init?.body)) });
        return Promise.reject(new TypeError('Failed to fetch'));
      }),
    );
    localStorage.setItem(
      draftStorageKey('g-image', question.id),
      JSON.stringify({ optionId: 'o2' }),
    );
    const handle = { current: null as null | { closeOut: () => Promise<void> } };
    const host = show(question, { ref: handle });
    await act(async () => handle.current!.closeOut().catch(() => {}));
    await click(button(host, 'Mực ống'));
    vi.stubGlobal('fetch', fetchOk);
    await act(async () => handle.current!.closeOut());
    expect(bodies.map((b) => b.body.answer)).toEqual([{ optionId: 'o2' }, { optionId: 'o2' }]);
    expect(bodies[0].body.key).toBe(bodies[1].body.key);
  });

  it('closeOut without a selection sends a timeout with the deterministic key', async () => {
    stubAttempts();
    const handle = { current: null as null | { closeOut: () => Promise<void> } };
    show(question, { ref: handle });
    await act(async () => handle.current!.closeOut());
    expect(bodies.map((b) => b.body)).toEqual([
      { key: 'timeout-g-image-q-image', answer: { timeout: true } },
    ]);
  });
});

describe('QuestionView manual submit refused with a 409', () => {
  const imageGame: Game = {
    id: 'g-image',
    releaseId: 'rel-1',
    internal: true,
    mode: 'image',
    expiresAt: '2026-11-27T10:00:00.000Z',
    questions: [question],
  };
  const stored: Score = {
    answered: true,
    skipped: false,
    correct: true,
    selfRated: false,
    questionId: question.id,
    targetId: 't',
    skill: 'name',
    contentVersion: 'rel-1',
    explanation: 'Mực ống.',
    at: '2026-11-27T08:00:00.000Z',
    correctOption: 'o1',
  };
  let calls: { method: string; url: string }[];
  afterEach(() => {
    unmountAll();
    vi.unstubAllGlobals();
    localStorage.clear();
  });
  function stub(attempt: () => Response, session: () => Response) {
    calls = [];
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push({ method: init?.method ?? 'GET', url: String(url) });
        return Promise.resolve(String(url).endsWith('/attempts') ? attempt() : session());
      }),
    );
  }
  const conflict = (body: object) => new Response(JSON.stringify(body), { status: 409 });
  const sessionWith = (result?: Score) => () =>
    new Response(JSON.stringify({ ...imageGame, questions: [{ ...question, result }] }), {
      status: 200,
    });
  function show() {
    const onScore = vi.fn();
    const host = mount(
      <QuestionView
        game={imageGame}
        q={question}
        index={0}
        species={null}
        speciesSettled
        onScore={onScore}
        onNext={() => {}}
        onRefresh={async () => undefined}
      />,
    );
    return { host, onScore };
  }
  async function answer(host: HTMLElement) {
    await click(button(host, 'Hải sâm'));
    await click(button(host, 'Nộp câu trả lời'));
    await act(async () => new Promise((r) => setTimeout(r, 0)));
  }

  it('reads the session again and shows the stored result, without an error', async () => {
    stub(() => conflict({ message: 'Cùng key nhưng khác payload.' }), sessionWith(stored));
    const { host, onScore } = show();
    await answer(host);
    expect(calls.map((c) => c.url)).toEqual([
      '/api/v1/learning/sessions/g-image/questions/q-image/attempts',
      '/api/v1/learning/sessions/g-image',
    ]);
    expect(onScore).toHaveBeenCalledWith(stored);
    expect(host.querySelector('.pilot-error')).toBeNull();
  });

  it('shows the original error when the session holds no result for the question', async () => {
    stub(() => conflict({ message: 'Cùng key nhưng khác payload.' }), sessionWith(undefined));
    const { host, onScore } = show();
    await answer(host);
    expect(onScore).not.toHaveBeenCalled();
    expect(host.querySelector('.pilot-error')?.textContent).toContain(
      'Cùng key nhưng khác payload.',
    );
  });

  it('shows the original error when reading the session fails', async () => {
    stub(
      () => conflict({ message: 'Cùng key nhưng khác payload.' }),
      () => new Response(JSON.stringify({ message: 'Lỗi máy chủ.' }), { status: 500 }),
    );
    const { host, onScore } = show();
    await answer(host);
    expect(onScore).not.toHaveBeenCalled();
    expect(host.querySelector('.pilot-error')?.textContent).toContain(
      'Cùng key nhưng khác payload.',
    );
  });

  it('does not read the session again for a 409 that carries the server time left', async () => {
    stub(() => conflict({ message: 'Còn thời gian.', remainingMs: 40000 }), sessionWith(stored));
    const { host, onScore } = show();
    await answer(host);
    expect(calls).toHaveLength(1);
    expect(onScore).not.toHaveBeenCalled();
    expect(host.querySelector('.pilot-error')?.textContent).toContain('Còn thời gian.');
  });
});

describe('QuestionView HS guide steps', () => {
  const hsGame: Game = {
    id: 'g-hs',
    releaseId: 'rel-1',
    internal: true,
    mode: 'hs',
    expiresAt: '2026-11-30T10:00:00.000Z',
    questions: [],
  };
  const codes = [
    { id: 'c1', label: '0306.17' },
    { id: 'c2', label: '1605.21' },
  ];
  const step0 = {
    prompt: 'Tôm đã qua xử lý nhiệt chưa?',
    options: [
      { id: 'a0', label: 'Chưa' },
      { id: 'b0', label: 'Hấp chín, còn vỏ' },
    ],
  };
  const step0Done = {
    ...step0,
    picked: 'a0',
    correct: false,
    correctOption: 'b0',
    trap: 'Hấp chín còn vỏ vẫn thuộc chương 03.',
  };
  const step1 = {
    prompt: 'Còn vỏ hay đã bóc?',
    options: [
      { id: 'a1', label: 'Còn vỏ' },
      { id: 'b1', label: 'Đã bóc vỏ' },
    ],
  };
  const step1Done = { ...step1, picked: 'a1', correct: true, correctOption: 'a1' };
  const hsQ = (extra: Partial<ApiQuestion>): ApiQuestion => ({
    id: 'q-hs',
    type: 'hs',
    prompt: 'Tôm sú hấp\nTôm sú nguyên con, hấp chín, đông lạnh.',
    unavailable: false,
    ...extra,
  });
  let calls: { url: string; body: unknown }[];
  afterEach(() => {
    unmountAll();
    vi.unstubAllGlobals();
    localStorage.clear();
  });
  function stubFetch(reply: (url: string) => Response) {
    calls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null });
        return Promise.resolve(reply(String(url)));
      }),
    );
  }
  function show(
    q: ApiQuestion,
    onRefresh = vi.fn(async () => undefined as ApiQuestion | undefined),
  ) {
    const host = mount(
      <QuestionView
        game={{ ...hsGame, questions: [q] }}
        q={q}
        index={0}
        species={null}
        speciesSettled
        onScore={() => {}}
        onNext={() => {}}
        onRefresh={onRefresh}
      />,
    );
    return { host, onRefresh };
  }
  const codeButtons = (host: HTMLElement) =>
    [...host.querySelectorAll('.study-options button')].map((b) => b.textContent);
  const hasButton = (host: HTMLElement, text: string) =>
    [...host.querySelectorAll('button')].some((b) => b.textContent?.includes(text));

  it('shows the current step and hides the code options and Nộp câu trả lời', () => {
    const { host } = show(hsQ({ steps: [step0], options: codes }));
    expect(host.textContent).toContain('Tôm đã qua xử lý nhiệt chưa?');
    expect(hasButton(host, 'Nộp bước')).toBe(true);
    expect(hasButton(host, '0306.17')).toBe(false);
    expect(hasButton(host, 'Nộp câu trả lời')).toBe(false);
  });

  it('commits the picked option to steps/0, then refreshes and clears the pick', async () => {
    stubFetch(
      () =>
        new Response(
          JSON.stringify({
            step: 0,
            picked: 'b0',
            correct: true,
            correctOption: 'b0',
            allCommitted: false,
          }),
          { status: 201 },
        ),
    );
    const { host, onRefresh } = show(hsQ({ steps: [step0] }));
    await click(button(host, 'Hấp chín, còn vỏ'));
    expect(JSON.parse(localStorage.getItem(draftStorageKey('g-hs', 'q-hs'))!)).toMatchObject({
      stepOptionId: 'b0',
    });
    await click(button(host, 'Nộp bước'));
    expect(calls).toEqual([
      { url: '/api/v1/learning/sessions/g-hs/questions/q-hs/steps/0', body: { optionId: 'b0' } },
    ]);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(
      JSON.parse(localStorage.getItem(draftStorageKey('g-hs', 'q-hs'))!).stepOptionId,
    ).toBeUndefined();
  });

  it('commits the second step to steps/1', async () => {
    stubFetch(
      () =>
        new Response(
          JSON.stringify({
            step: 1,
            picked: 'b1',
            correct: false,
            correctOption: 'a1',
            allCommitted: true,
          }),
          { status: 201 },
        ),
    );
    const { host } = show(hsQ({ steps: [step0Done, step1] }));
    await click(button(host, 'Đã bóc vỏ'));
    await click(button(host, 'Nộp bước'));
    expect(calls[0].url).toBe('/api/v1/learning/sessions/g-hs/questions/q-hs/steps/1');
  });

  it('keeps the pick and shows the error when the step is refused', async () => {
    stubFetch(
      () => new Response(JSON.stringify({ message: 'Cần nộp bước trước.' }), { status: 400 }),
    );
    const { host, onRefresh } = show(hsQ({ steps: [step0] }));
    await click(button(host, 'Chưa'));
    await click(button(host, 'Nộp bước'));
    expect(host.querySelector('.pilot-error')?.textContent).toContain('Cần nộp bước trước.');
    expect(onRefresh).not.toHaveBeenCalled();
    expect(button(host, 'Chưa').getAttribute('aria-pressed')).toBe('true');
    expect(button(host, 'Nộp bước').disabled).toBe(false);
    expect(JSON.parse(localStorage.getItem(draftStorageKey('g-hs', 'q-hs'))!)).toMatchObject({
      stepOptionId: 'a0',
    });
  });

  it('after a reload mid-way shows step 0 read-only with its trap and step 1 as current', () => {
    const { host } = show(hsQ({ steps: [step0Done, step1] }));
    const steps = [...host.querySelectorAll('.hs-step')];
    expect(steps).toHaveLength(2);
    expect(steps[0].querySelector('button')).toBeNull();
    expect(steps[0].querySelector('.is-wrong')?.textContent).toContain('Chưa');
    expect(steps[0].querySelector('.is-right')?.textContent).toContain('Hấp chín, còn vỏ');
    expect(steps[0].textContent).toContain('Bẫy:');
    expect([...steps[1].querySelectorAll('button.pilot-option')].map((b) => b.textContent)).toEqual(
      ['Còn vỏ', 'Đã bóc vỏ'],
    );
    expect(hasButton(host, 'Nộp câu trả lời')).toBe(false);
  });

  it('shows a picked but uncommitted step choice from the draft as a choice, not as committed', () => {
    localStorage.setItem(draftStorageKey('g-hs', 'q-hs'), JSON.stringify({ stepOptionId: 'b0' }));
    const { host } = show(hsQ({ steps: [step0] }));
    const step = host.querySelector('.hs-step')!;
    expect(button(host, 'Hấp chín, còn vỏ').getAttribute('aria-pressed')).toBe('true');
    expect(step.querySelector('.is-right, .is-wrong, .hs-trap')).toBeNull();
    expect(button(host, 'Nộp bước').disabled).toBe(false);
    expect(hasButton(host, 'Nộp câu trả lời')).toBe(false);
  });

  it('shows the code options and Nộp câu trả lời once every step is committed', () => {
    const { host } = show(hsQ({ steps: [step0Done, step1Done], options: codes }));
    expect(codeButtons(host)).toEqual(['0306.17', '1605.21']);
    expect(hasButton(host, 'Nộp câu trả lời')).toBe(true);
    expect(hasButton(host, 'Nộp bước')).toBe(false);
    expect(host.querySelectorAll('.hs-step')).toHaveLength(2);
  });

  it('lists every step with its trap in the final result', () => {
    const result: Score = {
      answered: true,
      skipped: false,
      correct: false,
      selfRated: false,
      questionId: 'q-hs',
      targetId: 'case-1',
      skill: 'hs',
      contentVersion: 'rel-1',
      explanation: 'Tôm hấp chín còn vỏ: 0306.17.',
      correctOption: 'c1',
      steps: [
        {
          prompt: step0.prompt,
          picked: 'a0',
          correct: false,
          correctOption: 'b0',
          trap: 'Hấp chín còn vỏ vẫn thuộc chương 03.',
        },
        { prompt: step1.prompt, picked: 'a1', correct: true, correctOption: 'a1' },
      ],
    };
    const { host } = show(hsQ({ steps: [step0Done, step1Done], options: codes, result }));
    const list = host.querySelector('.study-feedback .hs-result');
    expect(list).not.toBeNull();
    const items = [...list!.querySelectorAll('li')];
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain(step0.prompt);
    expect(items[0].textContent).toContain('Chưa');
    expect(items[0].textContent).toContain('Hấp chín, còn vỏ');
    expect(items[0].querySelector('.hs-trap')?.textContent).toContain('Bẫy:');
    expect(items[0].querySelector('.hs-trap')?.textContent).toContain(
      'Hấp chín còn vỏ vẫn thuộc chương 03.',
    );
    expect(items[0].classList.contains('is-wrong')).toBe(true);
    expect(items[1].textContent).toContain(step1.prompt);
    expect(items[1].querySelector('.hs-trap')).toBeNull();
    expect(items[1].classList.contains('is-right')).toBe(true);
    expect(hasButton(host, 'Nộp bước')).toBe(false);
  });

  /** The question as the server sends it after each refresh (prop updates like StudySession). */
  function Live({ first, after }: { first: ApiQuestion; after: ApiQuestion }) {
    const [q, setQ] = useState(first);
    return (
      <QuestionView
        game={{ ...hsGame, questions: [q] }}
        q={q}
        index={0}
        species={null}
        speciesSettled
        onScore={() => {}}
        onNext={() => {}}
        onRefresh={async () => {
          setQ(after);
          return after;
        }}
      />
    );
  }
  const stepReply = (allCommitted: boolean) => () =>
    new Response(
      JSON.stringify({ step: 0, picked: 'b0', correct: true, correctOption: 'b0', allCommitted }),
      { status: 201 },
    );

  it('moves focus to the next step heading after a successful step commit', async () => {
    stubFetch(stepReply(false));
    const host = mount(
      <Live first={hsQ({ steps: [step0] })} after={hsQ({ steps: [step0Done, step1] })} />,
    );
    await click(button(host, 'Hấp chín, còn vỏ'));
    button(host, 'Nộp bước').focus();
    await click(button(host, 'Nộp bước'));
    const focused = document.activeElement as HTMLElement;
    expect(focused.tagName).toBe('H2');
    expect(focused.textContent).toBe(step1.prompt);
  });

  it('keeps focus on "Nộp bước" while the step is pending and posts a second click once', async () => {
    calls = [];
    let release!: (r: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null });
        return new Promise<Response>((resolve) => (release = resolve));
      }),
    );
    const host = mount(
      <Live first={hsQ({ steps: [step0] })} after={hsQ({ steps: [step0Done, step1] })} />,
    );
    await click(button(host, 'Hấp chín, còn vỏ'));
    const submit = button(host, 'Nộp bước');
    submit.focus();
    await click(submit);
    expect(submit.disabled).toBe(false);
    expect(submit.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(submit);
    await click(submit);
    expect(calls.filter((c) => c.url.includes('/steps/'))).toHaveLength(1);
    await act(async () => release(stepReply(false)()));
    expect(calls.filter((c) => c.url.includes('/steps/'))).toHaveLength(1);
    expect((document.activeElement as HTMLElement).textContent).toBe(step1.prompt);
  });

  it('moves focus to "Bước cuối" once every step is committed', async () => {
    stubFetch(stepReply(true));
    const host = mount(
      <Live
        first={hsQ({ steps: [step0Done, step1], options: codes })}
        after={hsQ({ steps: [step0Done, step1Done], options: codes })}
      />,
    );
    await click(button(host, 'Còn vỏ'));
    await click(button(host, 'Nộp bước'));
    expect((document.activeElement as HTMLElement).textContent).toBe('Bước cuối');
    expect(codeButtons(host)).toEqual(['0306.17', '1605.21']);
  });

  it('does not move focus on mount, on a reload mid-way or on a refused step', async () => {
    show(hsQ({ steps: [step0Done, step1] }));
    expect(document.activeElement).toBe(document.body);
    unmountAll();
    show(hsQ({ steps: [step0Done, step1Done], options: codes }));
    expect(document.activeElement).toBe(document.body);
    unmountAll();
    stubFetch(
      () => new Response(JSON.stringify({ message: 'Cần nộp bước trước.' }), { status: 400 }),
    );
    const { host } = show(hsQ({ steps: [step0] }));
    await click(button(host, 'Chưa'));
    const submitStep = button(host, 'Nộp bước');
    submitStep.focus();
    await click(submitStep);
    expect(document.activeElement).toBe(submitStep);
  });

  it('a case without steps renders as before', () => {
    const { host } = show(hsQ({ options: codes }));
    expect(host.querySelector('.hs-steps')).toBeNull();
    expect(codeButtons(host)).toEqual(['0306.17', '1605.21']);
    expect(hasButton(host, 'Nộp câu trả lời')).toBe(true);
    expect(hasButton(host, 'Nộp bước')).toBe(false);
  });
});

describe('QuestionView matching with 5 pairs', () => {
  afterEach(() => unmountAll());
  it('renders every pair on both sides', () => {
    const ids = [1, 2, 3, 4, 5];
    const q: ApiQuestion = {
      id: 'q-match5',
      type: 'match',
      prompt: 'Ghép tên\nTên',
      left: ids.map((n) => ({ id: 'l' + n, label: 'Vi ' + n })),
      right: ids.map((n) => ({ id: 'r' + n, label: 'En ' + n })),
      unavailable: false,
    };
    const host = mount(view(q));
    expect(host.querySelectorAll('[aria-label="Tên tiếng Việt"] > button')).toHaveLength(5);
    expect(host.querySelectorAll('[aria-label="Tên cần ghép"] > button')).toHaveLength(5);
  });
});
