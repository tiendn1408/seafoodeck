import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, StrictMode, useEffect, useState } from 'react';
import type { ApiQuestion, Game, MatchKind, Score } from '../../../pilot/api';
import { button, mount, unmountAll } from '../../testDom';
import { Study } from '../Study';
import { disposeAll } from '../submitQueues';

vi.mock('../../sound/sfx', () => ({
  playSfx: vi.fn(() => true),
  installSoundUnlock: vi.fn(() => () => {}),
  soundSupported: vi.fn(() => false),
}));
vi.mock('../../sound/haptics', () => ({ buzz: vi.fn() }));
import { playSfx } from '../../sound/sfx';

const VI: Record<string, string> = { a: 'Tôm sú', b: 'Mực ống', c: 'Bạch tuộc' };
const NAMES: Record<MatchKind, Record<string, string>> = {
  en: { a: 'Black tiger shrimp', b: 'Squid', c: 'Octopus', z: 'Salmon' },
  ja: { a: 'ウシエビ', b: 'ヤリイカ', c: 'マダコ', z: 'サケ' },
  scientific: {
    a: 'Penaeus monodon',
    b: 'Loligo bleekeri',
    c: 'Octopus vulgaris',
    z: 'Oncorhynchus keta',
  },
};
const PROMPT = {
  en: 'Ghép tên tiếng Anh',
  ja: 'Ghép tên tiếng Nhật',
  scientific: 'Ghép tên khoa học',
};
const board = (id: string, kind: MatchKind, lefts = ['a', 'b', 'c']): ApiQuestion => ({
  id,
  type: 'match',
  prompt: PROMPT[kind],
  left: lefts.map((x) => ({ id: x, label: VI[x] })),
  right: ['z', 'c', 'a', 'b'].map((x) => ({ id: `${id}-${x}`, label: NAMES[kind][x] })),
  unavailable: false,
  board: { kind, solved: {}, picks: [] },
});
const round = (): Game => ({
  id: 'g1',
  releaseId: 'rel-1',
  internal: false,
  mode: 'match',
  expiresAt: '2026-12-25T10:00:00.000Z',
  questions: [board('q1', 'en'), board('q2', 'ja'), board('q3', 'scientific')],
});

type How = 'network' | 'conflict';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let server: Game;
let pairs: string[];
let closes: { qid: string; key: string; answer: unknown }[];
let gets: number;
/** What happens to the next requests; empty means the server grades them. */
let plan: How[];
let hold: boolean;
let held: Array<() => void>;

/** The server's side: the first pick per species is kept, a solved pair is final. */
function pick(qid: string, left: string, right: string) {
  const q = server.questions.find((x) => x.id === qid)!;
  const correct = right === `${qid}-${left}`;
  const b = q.board!;
  q.board = {
    ...b,
    solved: correct ? { ...b.solved, [left]: right } : b.solved,
    picks: [...b.picks, { left, correct }],
  };
  return { left, right, correct, board: q.board, allSolved: false };
}
function close(qid: string): Score {
  const q = server.questions.find((x) => x.id === qid)!;
  const missed = new Set(q.board!.picks.filter((p) => !p.correct).map((p) => p.left));
  q.result = {
    answered: true,
    skipped: false,
    correct: !missed.size,
    selfRated: false,
    questionId: qid,
    targetId: 'matching',
    skill: 'match:' + q.board!.kind,
    contentVersion: 'rel-1',
    explanation: 'Các cặp thuộc cùng một định danh.',
    correctPairs: q.board!.solved,
    items: q.left!.map((o) => ({
      targetId: 't-' + o.id,
      label: o.label,
      correct: !missed.has(o.id),
    })),
  };
  return q.result;
}

let latest: Game;
function Host({ initial }: { initial: Game }) {
  const [g, setG] = useState(initial);
  // Leaving the screen and coming back: the app keeps the game meanwhile.
  const [shown, setShown] = useState(true);
  useEffect(() => void (latest = g), [g]);
  return (
    <>
      <button onClick={() => setShown(!shown)}>Ẩn hiện</button>
      {shown && (
        <Study
          game={g}
          userKind="trial"
          onChange={setG}
          onRetry={() => {}}
          onReplay={() => {}}
          pending={false}
        />
      )}
    </>
  );
}
const tick = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
async function open(g: Game, strict = false) {
  server = structuredClone(g);
  const host = mount(
    strict ? (
      <StrictMode>
        <Host initial={g} />
      </StrictMode>
    ) : (
      <Host initial={g} />
    ),
  );
  await tick();
  return host;
}
const cell = (host: HTMLElement, id: string) =>
  host.querySelector<HTMLButtonElement>(`[data-cell="${id}"]`)!;
const tap = async (host: HTMLElement, ...ids: string[]) => {
  for (const id of ids) {
    act(() => cell(host, id).click());
    await tick();
  }
};
const release = async () => {
  act(() => held.shift()!());
  await tick();
};
const press = async (host: HTMLElement, name: string) => {
  act(() => button(host, name).click());
  await tick();
};
const said = (host: HTMLElement) => host.querySelector('.board-said')!.textContent!;
const state = (host: HTMLElement, id: string) => cell(host, id).dataset.state;
const sheet = (host: HTMLElement) => host.querySelector('.quick-sheet')!.textContent!;
/** Solves a leg; the listed species are missed once first. */
async function solve(host: HTMLElement, qid: string, missed: string[] = []) {
  for (const l of missed) await tap(host, l, `${qid}-z`, l);
  for (const l of ['a', 'b', 'c']) await tap(host, l, `${qid}-${l}`);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  localStorage.clear();
  pairs = [];
  closes = [];
  gets = 0;
  plan = [];
  hold = false;
  held = [];
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {} })),
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = String(url).replace('/api/v1', '');
      const m = /^\/learning\/sessions\/g1\/questions\/(\w+)\/(pairs|attempts)$/.exec(path);
      if (m) {
        const body = JSON.parse(String(init!.body));
        if (m[2] === 'pairs') pairs.push(`${body.left}>${body.right}`);
        else closes.push({ qid: m[1], ...body });
        const how = plan.shift();
        if (hold) await new Promise<void>((r) => held.push(r));
        if (how === 'network') throw new TypeError('offline');
        if (how === 'conflict') return json({ message: 'Tên này đã được ghép.' }, 409);
        return json(m[2] === 'pairs' ? pick(m[1], body.left, body.right) : close(m[1]));
      }
      if (path === '/learning/sessions/g1') {
        gets++;
        return json(server);
      }
      return json({ message: 'none' }, 404);
    }),
  );
});
afterEach(() => {
  unmountAll();
  disposeAll();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('choosing and grading', () => {
  it('grades a pair as soon as both sides are chosen, right side first too', async () => {
    const host = await open(round());
    await tap(host, 'q1-a');
    expect(cell(host, 'q1-a').getAttribute('aria-pressed')).toBe('true');
    expect(pairs).toEqual([]);
    await tap(host, 'a');
    expect(pairs).toEqual(['a>q1-a']);
    expect(state(host, 'a')).toBe('solved');
    expect(state(host, 'q1-a')).toBe('solved');
    expect(cell(host, 'a').textContent).toContain('Black tiger shrimp');
    expect(host.querySelector('.board-points')!.textContent).toBe('10 điểm');
    expect(playSfx).toHaveBeenCalledExactlyOnceWith('correct');
  });

  it('clears a chosen cell when it is tapped again', async () => {
    const host = await open(round());
    await tap(host, 'a', 'a', 'q1-a');
    expect(pairs).toEqual([]);
    expect(state(host, 'a')).toBeUndefined();
    await tap(host, 'q1-b');
    expect(state(host, 'q1-a')).toBeUndefined();
    expect(state(host, 'q1-b')).toBe('chosen');
  });

  it('keeps the left chosen after a wrong pick, with an icon and no answer', async () => {
    const host = await open(round());
    await tap(host, 'a', 'q1-z');
    expect(state(host, 'a')).toBe('wrong');
    expect(state(host, 'q1-z')).toBe('wrong');
    expect(cell(host, 'q1-z').querySelector('svg')).not.toBeNull();
    expect(cell(host, 'a').getAttribute('aria-pressed')).toBe('true');
    expect(cell(host, 'a').textContent).not.toContain('Black tiger shrimp');
    expect(playSfx).toHaveBeenCalledExactlyOnceWith('wrong');
    // The next name goes out at once, without waiting for the wrong state to clear.
    await tap(host, 'q1-a');
    expect(pairs).toEqual(['a>q1-z', 'a>q1-a']);
    expect(state(host, 'a')).toBe('solved');
    expect(host.querySelector('.board-points')!.textContent).toBe('0 điểm');
  });

  it('clears the wrong state by itself', async () => {
    const host = await open(round());
    await tap(host, 'a', 'q1-z');
    await tick(1000);
    expect(state(host, 'q1-z')).toBeUndefined();
    expect(state(host, 'a')).toBe('chosen');
  });

  it('a tap on the missed species while its verdict shows keeps it chosen, and says so', async () => {
    const host = await open(round());
    await tap(host, 'a', 'q1-z', 'a');
    expect(state(host, 'a')).toBe('chosen');
    expect(cell(host, 'a').getAttribute('aria-pressed')).toBe('true');
    expect(state(host, 'q1-z')).toBe('wrong');
    await tap(host, 'q1-a');
    expect(pairs).toEqual(['a>q1-z', 'a>q1-a']);
    // Shown as chosen, the next tap clears it like any other.
    await tap(host, 'b', 'q1-z', 'b', 'b');
    expect(state(host, 'b')).toBeUndefined();
    expect(cell(host, 'b').getAttribute('aria-pressed')).toBe('false');
  });

  it('shows the pair as sent at once and sends a double tap only once', async () => {
    hold = true;
    const host = await open(round());
    act(() => {
      cell(host, 'a').click();
      cell(host, 'q1-a').click();
      cell(host, 'q1-a').click();
      cell(host, 'a').click();
    });
    await tick();
    expect(state(host, 'a')).toBe('pending');
    expect(state(host, 'q1-a')).toBe('pending');
    expect(pairs).toEqual(['a>q1-a']);
    await release();
    expect(pairs).toEqual(['a>q1-a']);
    expect(state(host, 'a')).toBe('solved');
  });

  it('ignores the second tap on a cell, not a quick tap on another one at the same spot', async () => {
    const host = await open(round());
    const second = (id: string) =>
      act(() =>
        cell(host, id).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 })),
      );
    await tap(host, 'a');
    second('a');
    expect(state(host, 'a')).toBe('chosen');
    // The page scrolled in between: the browser still counts a double click.
    second('q1-a');
    await tick();
    expect(pairs).toEqual(['a>q1-a']);
  });

  it('sends pairs made meanwhile one after the other, none lost', async () => {
    hold = true;
    const host = await open(round());
    await tap(host, 'a', 'q1-z', 'b', 'q1-b', 'q1-c', 'c');
    expect(pairs).toEqual(['a>q1-z']);
    await release();
    expect(pairs).toEqual(['a>q1-z', 'b>q1-b']);
    // The learner had moved on: the missed species is not chosen again behind their back.
    expect(cell(host, 'a').getAttribute('aria-pressed')).toBe('false');
    await release();
    await release();
    expect(pairs).toEqual(['a>q1-z', 'b>q1-b', 'c>q1-c']);
    expect(state(host, 'c')).toBe('solved');
    expect(latest.questions[0].board!.picks).toHaveLength(3);
  });

  it('keeps a selection started while the wrong verdict was on its way', async () => {
    hold = true;
    const host = await open(round());
    await tap(host, 'a', 'q1-z', 'q1-b');
    await release();
    expect(state(host, 'q1-b')).toBe('chosen');
    expect(cell(host, 'a').getAttribute('aria-pressed')).toBe('false');
    expect(pairs).toHaveLength(1);
  });

  it('announces each verdict once, in one live region', async () => {
    const host = await open(round());
    await tap(host, 'a', 'q1-a');
    expect(said(host)).toBe('Đúng. Tôm sú: Black tiger shrimp.');
    await tap(host, 'b', 'q1-b');
    expect(said(host)).toBe('Đúng. Mực ống: Squid. Combo 2.');
    const live = [...host.querySelectorAll('[role="status"], [aria-live]')];
    expect(live.filter((x) => x.textContent!.includes('Combo'))).toHaveLength(1);
    await tap(host, 'c', 'q1-z');
    expect(said(host)).toBe('Chưa đúng. Bạch tuộc không phải Salmon.');
    // The same words again must still be read: the text is a new node.
    const before = host.querySelector('.board-said')!.firstChild;
    await tap(host, 'q1-z');
    expect(host.querySelector('.board-said')!.firstChild).not.toBe(before);
  });

  it('says the state of each cell and keeps the focus on a locked one', async () => {
    const host = await open(round());
    cell(host, 'q1-a').focus();
    await tap(host, 'a', 'q1-a');
    expect(document.activeElement).toBe(cell(host, 'q1-a'));
    expect(cell(host, 'q1-a').getAttribute('aria-disabled')).toBe('true');
    expect(cell(host, 'q1-a').textContent).toContain('đã ghép');
    await tap(host, 'q1-a', 'b');
    expect(pairs).toHaveLength(1);
  });
});

describe('when a request fails', () => {
  it('refetches the session after a 409 and goes on from there', async () => {
    const host = await open(round());
    pick('q1', 'a', 'q1-a');
    plan = ['conflict'];
    await tap(host, 'a', 'q1-b');
    expect(gets).toBe(1);
    expect(state(host, 'a')).toBe('solved');
    expect(host.querySelector('[role="alert"]')).toBeNull();
    await tap(host, 'b', 'q1-b');
    expect(state(host, 'b')).toBe('solved');
  });

  it('sends the pair queued behind a 409 once the session is read again', async () => {
    const host = await open(round());
    pick('q1', 'a', 'q1-a');
    plan = ['conflict'];
    hold = true;
    await tap(host, 'a', 'q1-b', 'c', 'q1-c');
    expect(pairs).toEqual(['a>q1-b']);
    hold = false;
    await release();
    expect(gets).toBe(1);
    expect(pairs).toEqual(['a>q1-b', 'c>q1-c']);
    expect(state(host, 'a')).toBe('solved');
    expect(state(host, 'c')).toBe('solved');
    expect(state(host, 'q1-b')).toBeUndefined();
  });

  it('drops a queued pair the server had solved already', async () => {
    const host = await open(round());
    pick('q1', 'a', 'q1-a');
    pick('q1', 'c', 'q1-c');
    plan = ['conflict'];
    hold = true;
    await tap(host, 'a', 'q1-b', 'c', 'q1-c');
    hold = false;
    await release();
    expect(pairs).toEqual(['a>q1-b']);
    expect(state(host, 'c')).toBe('solved');
  });

  it('takes the result when another tab closed the leg', async () => {
    const host = await open(round());
    for (const l of ['a', 'b', 'c']) pick('q1', l, 'q1-' + l);
    close('q1');
    plan = ['conflict'];
    await tap(host, 'a', 'q1-a');
    expect(sheet(host)).toContain('Xong chặng Anh · 3/3');
    expect(closes).toEqual([]);
  });

  it('keeps the pair and the ones behind it, and "Gửi lại" sends the same pair', async () => {
    const host = await open(round());
    plan = ['network', 'network'];
    await tap(host, 'a', 'q1-a');
    await tick(500);
    const note = host.querySelector<HTMLElement>('[role="alert"]')!;
    expect(note.textContent).toContain('Không kết nối được máy chủ');
    expect(document.activeElement).toBe(note);
    expect(state(host, 'a')).toBe('pending');
    await tap(host, 'b', 'q1-b');
    expect(pairs).toEqual(['a>q1-a', 'a>q1-a']);
    act(() => button(host, 'Gửi lại').click());
    await tick();
    await tick();
    expect(pairs).toEqual(['a>q1-a', 'a>q1-a', 'a>q1-a', 'b>q1-b']);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(document.activeElement).toBe(cell(host, 'a'));
    expect(state(host, 'b')).toBe('solved');
  });

  it('sends a pair the network lost once more by itself', async () => {
    const host = await open(round());
    plan = ['network'];
    await tap(host, 'a', 'q1-a');
    expect(state(host, 'a')).toBe('pending');
    expect(host.querySelector('[role="alert"]')).toBeNull();
    await tick(500);
    expect(pairs).toEqual(['a>q1-a', 'a>q1-a']);
    expect(state(host, 'a')).toBe('solved');
    expect(latest.questions[0].board!.picks).toHaveLength(1);
    expect(playSfx).toHaveBeenCalledExactlyOnceWith('correct');
  });

  it('does not resend by itself after an error answer', async () => {
    const host = await open(round());
    vi.mocked(fetch).mockImplementationOnce(async () => json({ message: 'Lỗi máy chủ.' }, 500));
    await tap(host, 'a', 'q1-a');
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('Lỗi máy chủ.');
    await tick(3000);
    expect(pairs).toEqual([]);
  });

  it('gives up the quiet resend when the learner has left', async () => {
    const host = await open(round());
    plan = ['network'];
    await tap(host, 'a', 'q1-a');
    await press(host, 'Ẩn hiện');
    await tick(3000);
    expect(pairs).toEqual(['a>q1-a']);
  });

  it('keeps a verdict that arrives after the learner has left', async () => {
    hold = true;
    const host = await open(round());
    await tap(host, 'a', 'q1-a');
    await press(host, 'Ẩn hiện');
    await release();
    expect(playSfx).not.toHaveBeenCalled();
    await press(host, 'Ẩn hiện');
    expect(state(host, 'a')).toBe('solved');
    expect(host.querySelector('.board-points')!.textContent).toBe('10 điểm');
    hold = false;
    await tap(host, 'b', 'q1-b');
    expect(pairs).toEqual(['a>q1-a', 'b>q1-b']);
  });

  it('takes a verdict that arrives after the learner has come back', async () => {
    hold = true;
    const host = await open(round());
    await tap(host, 'a', 'q1-a');
    await press(host, 'Ẩn hiện');
    await press(host, 'Ẩn hiện');
    expect(state(host, 'a')).toBeUndefined();
    await release();
    expect(state(host, 'a')).toBe('solved');
    expect(pairs).toEqual(['a>q1-a']);
  });

  it('reports a request that never answers', async () => {
    const host = await open(round());
    vi.mocked(fetch).mockImplementationOnce(
      (_, init) =>
        new Promise((_, reject) =>
          init!.signal!.addEventListener('abort', () =>
            reject(new DOMException('stopped', 'AbortError')),
          ),
        ),
    );
    await tap(host, 'a', 'q1-a');
    await tick(15_000);
    expect(button(host, 'Gửi lại')).toBeTruthy();
    await tick(3000);
    expect(pairs).toEqual([]);
  });
});

describe('legs', () => {
  it('shows the leg line and moves on by itself 1.2 s after a clean leg', async () => {
    const host = await open(round());
    expect(host.textContent).toContain('Chặng 1/3 · Tiếng Anh');
    await solve(host, 'q1');
    expect(closes).toHaveLength(1);
    expect(closes[0]).toMatchObject({ qid: 'q1', answer: { board: true } });
    expect(sheet(host)).toContain('Xong chặng Anh · 3/3');
    expect(host.querySelector('.quick-sheet button')).toBeNull();
    await tick(1100);
    expect(host.textContent).toContain('Chặng 1/3');
    await tick(150);
    expect(host.textContent).toContain('Chặng 2/3 · Tiếng Nhật');
    expect(cell(host, 'a').textContent).toContain('Black tiger shrimp');
    expect(document.activeElement?.hasAttribute('data-focus-target')).toBe(true);
    // A tap meant for the last leg is ignored.
    await tap(host, 'a');
    expect(state(host, 'a')).toBeUndefined();
    await tick(300);
    await tap(host, 'a', 'q2-a');
    expect(host.querySelector('.combo-chip')!.textContent).toBe('Combo ×4');
  });

  it('waits after a leg with misses and lists the right names', async () => {
    const host = await open(round());
    await solve(host, 'q1', ['b']);
    expect(sheet(host)).toContain('Xong chặng Anh · 2/3');
    const rows = [...host.querySelectorAll('.quick-sheet li')].map((x) => x.textContent);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('Mực ống');
    expect(rows[0]).toContain('Squid');
    await tick(5000);
    expect(host.textContent).toContain('Chặng 1/3');
    expect(document.activeElement?.textContent).toBe('Tiếp');
    act(() => button(host, 'Tiếp').click());
    await tick();
    expect(host.textContent).toContain('Chặng 2/3');
  });

  it('ends on the summary after the third leg', async () => {
    const host = await open(round());
    for (const q of ['q1', 'q2', 'q3']) {
      await solve(host, q);
      await tick(1250);
      await tick(350);
    }
    expect(host.textContent).toContain('3 / 3 loài vào lưới');
    expect(host.textContent).toContain('Combo cao nhất: ×9');
  });

  it('restores locks, combo and points in the middle of a leg', async () => {
    const g = round();
    server = g;
    for (const l of ['a', 'b', 'c']) pick('q1', l, 'q1-' + l);
    close('q1');
    pick('q2', 'b', 'q2-b');
    pick('q2', 'a', 'q2-z');
    pick('q2', 'c', 'q2-c');
    const host = await open(g);
    expect(host.textContent).toContain('Chặng 2/3 · Tiếng Nhật');
    expect(state(host, 'b')).toBe('solved');
    expect(state(host, 'q2-c')).toBe('solved');
    expect(state(host, 'a')).toBeUndefined();
    expect(host.querySelector('.board-points')!.textContent).toBe('50 điểm');
    await tap(host, 'a', 'q2-a');
    expect(host.querySelector('.board-points')!.textContent).toBe('50 điểm');
    expect(sheet(host)).toContain('Xong chặng Nhật · 2/3');
  });

  it('closes a solved leg once after a reload, also under StrictMode', async () => {
    const g = round();
    server = g;
    for (const l of ['a', 'b', 'c']) pick('q1', l, 'q1-' + l);
    const host = await open(g, true);
    await tick();
    expect(closes).toHaveLength(1);
    expect(sheet(host)).toContain('Xong chặng Anh · 3/3');
    expect(playSfx).not.toHaveBeenCalled();
  });

  it('offers to close again with the same key when closing failed', async () => {
    const g = round();
    server = g;
    for (const l of ['a', 'b', 'c']) pick('q1', l, 'q1-' + l);
    plan = ['network'];
    const host = await open(g);
    expect(closes).toHaveLength(1);
    await tick(3000);
    expect(closes).toHaveLength(1);
    act(() => button(host, 'Gửi lại').click());
    await tick();
    expect(closes).toHaveLength(2);
    expect(closes[1].key).toBe(closes[0].key);
    expect(Object.keys(localStorage).filter((k) => k.includes('board'))).toEqual([]);
    expect(sheet(host)).toContain('Xong chặng Anh');
  });

  it('takes the stored result when closing answers 409', async () => {
    const g = round();
    server = g;
    for (const l of ['a', 'b', 'c']) pick('q1', l, 'q1-' + l);
    plan = ['conflict'];
    hold = true;
    const host = await open(g);
    close('q1');
    await release();
    expect(sheet(host)).toContain('Xong chặng Anh · 3/3');
    expect(closes).toHaveLength(1);
  });
});

describe('outside a match round', () => {
  const review = (): Game => ({
    ...round(),
    mode: 'review',
    questions: [board('q1', 'ja', ['a']), board('q2', 'en', ['b'])],
  });

  it('plays a review board as one question and goes on like the others', async () => {
    const host = await open(review());
    expect(host.textContent).toContain('Câu 1 / 2');
    expect(host.textContent).not.toContain('Chặng');
    expect(() => button(host, 'Nộp câu trả lời')).toThrow();
    await tap(host, 'a', 'q1-z', 'q1-a');
    expect(host.textContent).toContain('Ghép xong · 0/1');
    expect(host.querySelector('.board-end')!.textContent).toContain('ウシエビ');
    expect(document.activeElement?.textContent).toBe('Tiếp tục');
    await tick(3000);
    act(() => button(host, 'Tiếp tục').click());
    await tick();
    expect(host.textContent).toContain('Câu 2 / 2');
    await tick(300);
    await tap(host, 'b', 'q2-b');
    act(() => button(host, 'Xem tổng kết').click());
    await tick();
    expect(host.textContent).toContain('1 / 2 loài vào lưới');
  });

  it('an older session reply does not take a board back', async () => {
    const g = review();
    server = g;
    pick('q1', 'a', 'q1-a');
    close('q1');
    g.questions[1] = {
      id: 'q2',
      type: 'image',
      prompt: 'Nhìn hình, chọn đúng loài',
      image: { url: 'https://example.invalid/old.jpg', expiresIn: 120 },
      options: [{ id: 'o1', label: 'Tôm sú' }],
      unavailable: false,
    };
    const host = await open(g);
    server.questions[0] = board('q1', 'ja', ['a']);
    act(() => void host.querySelector('.study img')!.dispatchEvent(new Event('error')));
    await tick();
    expect(gets).toBe(1);
    expect(latest.questions[0].board!.picks).toHaveLength(1);
  });

  it('keeps the old screen for match questions without a board', async () => {
    const g = round();
    g.questions = [{ ...g.questions[0], board: undefined }];
    const host = await open(g);
    expect(host.querySelector('.pilot-match')).not.toBeNull();
    expect(button(host, 'Nộp câu trả lời')).toBeTruthy();
  });
});
