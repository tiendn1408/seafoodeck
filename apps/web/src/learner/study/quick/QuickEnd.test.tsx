// The end of a quick round: the retry phase, then the summary with its question list.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, useEffect, useState } from 'react';
import type { ApiQuestion, Game, RoundSetup, Score } from '../../../pilot/api';
import { stopAudio } from '../../../pilot/Media';
import { getFeedbackContext, setFeedbackOpen } from '../../feedbackContext';
import { button, mount, unmountAll } from '../../testDom';
import { resetServerClockForTests } from '../serverClock';
import { Study } from '../Study';
import { disposeAll } from '../submitQueues';

vi.mock('../../sound/sfx', () => ({
  playSfx: vi.fn(() => true),
  installSoundUnlock: vi.fn(() => () => {}),
  soundSupported: vi.fn(() => false),
}));
vi.mock('../../sound/haptics', () => ({ buzz: vi.fn() }));
import { playSfx } from '../../sound/sfx';
import { buzz } from '../../sound/haptics';

type Kind = 'right' | 'wrong' | 'late' | 'skip';
const LABELS = ['Cá hồi coho', 'Cá hồi đỏ', 'Cá hồi chum', 'Cá hồi hồng'];
const NOTE = 'Lợi màu trắng.';
const nameOf = (qid: string) => 'Loài ' + qid;
/** The server's result; option `o1` is always right and is named after the question. */
function result(qid: string, kind: Kind): Score {
  const skipped = kind === 'skip';
  return {
    answered: !skipped,
    skipped,
    correct: kind === 'right',
    selfRated: false,
    questionId: qid,
    targetId: 'species-' + qid,
    targetLabel: nameOf(qid),
    skill: 'image',
    contentVersion: 'rel-1',
    explanation: skipped
      ? 'Câu bỏ qua không tính đúng/sai hoặc tạo lịch ôn.'
      : (kind === 'late' ? 'Hết giờ, tính là chưa chính xác. ' : '') + NOTE,
    ...(kind === 'late' ? { timedOut: true } : {}),
    points: kind === 'right' ? { base: 10, speed: 7 } : { base: 0, speed: 0 },
    ...(skipped
      ? {}
      : {
          correctOption: 'o1',
          source: `Ảnh ${qid} · CC BY\nhttps://example.org/${qid}`,
          optionNames: { o1: { en: 'Coho salmon', ja: 'ギンザケ' }, o2: { en: 'Sockeye' } },
        }),
  };
}
function question(id: string, kind?: Kind, listening = false): ApiQuestion {
  return {
    id,
    type: listening ? 'listening' : 'image',
    prompt: listening ? 'Nghe giọng máy, chọn đúng tên' : 'Nhìn hình, chọn đúng loài',
    options: LABELS.map((label, i) => ({ id: 'o' + (i + 1), label: i ? label : nameOf(id) })),
    ...(listening
      ? { voice: { kind: 'en' as const, text: 'Spoken ' + id } }
      : { image: { url: `https://example.invalid/${id}.jpg`, expiresIn: 120 } }),
    quick: { limitMs: 10000, remainingMs: 10000 },
    unavailable: false,
    ...(kind ? { result: result(id, kind) } : {}),
  };
}
const gameOf = (questions: ApiQuestion[], mode = 'image'): Game => ({
  id: 'g1',
  releaseId: 'rel-1',
  internal: true,
  mode,
  expiresAt: '2026-12-24T10:00:00.000Z',
  questions,
});
/** q1.. with these results; undefined is the open question. */
const round = (...kinds: (Kind | undefined)[]) =>
  gameOf(kinds.map((k, i) => question('q' + (i + 1), k)));

let requests: string[];
/** What `GET /learning/sessions/g1` answers. */
let fresh: Game | null;
let latest: Game;
let replays: RoundSetup[];
let retries: number;
type HostProps = { initial: Game; pending?: boolean; userKind?: 'student' | 'trial' };
function Host({ initial, pending = false, userKind = 'trial' }: HostProps) {
  const [g, setG] = useState(initial);
  useEffect(() => void (latest = g), [g]);
  return (
    <Study
      game={g}
      userKind={userKind}
      onChange={setG}
      onRetry={() => void retries++}
      onReplay={(setup) => void replays.push(setup)}
      pending={pending}
    />
  );
}
const tick = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
async function open(g: Game, pending = false, userKind?: 'student' | 'trial') {
  const host = mount(<Host initial={g} pending={pending} userKind={userKind} />);
  await tick();
  return host;
}
const tap = async (el: HTMLElement) => {
  act(() => el.click());
  await tick();
};
const options = (host: HTMLElement) =>
  [...host.querySelectorAll('.quick-option .study-option-label > span')].map((x) => x.textContent);
const sheet = (host: HTMLElement) => host.querySelector<HTMLElement>('.quick-sheet')!;
const retrying = (host: HTMLElement) => host.textContent!.includes('Làm lại câu sai');
const find = (host: HTMLElement, text: string) =>
  [...host.querySelectorAll('button')].some((b) => b.textContent?.includes(text));
/** Answers the round's last open question (right unless told otherwise) and moves on. */
async function finish(host: HTMLElement, qid: string, right = true) {
  await tap(button(host, right ? nameOf(qid) : LABELS[1]));
  if (right) await tick(1200);
  else await tap(button(host, 'Tiếp'));
  await tick(300);
}

beforeEach(() => {
  requests = [];
  fresh = null;
  replays = [];
  retries = 0;
  localStorage.clear();
  resetServerClockForTests();
  vi.mocked(playSfx).mockClear();
  vi.mocked(buzz).mockClear();
  vi.useFakeTimers();
  vi.stubGlobal('scrollTo', () => {});
  vi.stubGlobal('scrollBy', () => {});
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = String(url).replace('/api/v1/learning/sessions/g1', '');
      if (!path.startsWith('/api')) requests.push(`${init?.method ?? 'GET'} ${path}`);
      const m = /questions\/(\w+)\/attempts$/.exec(path);
      const answer = m && JSON.parse(String(init?.body)).answer;
      const body =
        path === '' && fresh
          ? fresh
          : m
            ? result(m[1], answer.skip ? 'skip' : answer.optionId === 'o1' ? 'right' : 'wrong')
            : null;
      return Promise.resolve(
        new Response(JSON.stringify(body ?? { message: 'none' }), { status: body ? 200 : 404 }),
      );
    }),
  );
});
afterEach(() => {
  act(() => setFeedbackOpen(false));
  unmountAll();
  stopAudio();
  disposeAll();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('retry phase', () => {
  it('follows the last question when something was missed: no clock, no points, no skip', async () => {
    const host = await open(round('wrong', 'late', 'skip', undefined));
    await finish(host, 'q4');
    expect(host.querySelector('h2')!.textContent).toBe('Làm lại câu sai');
    // The skipped question is not asked again.
    expect(host.textContent).toContain('Còn 2 câu');
    expect(find(host, 'Xem tổng kết')).toBe(true);
    expect(find(host, 'Bỏ qua')).toBe(false);
    expect(host.querySelector('.study-timer')).toBeNull();
    expect(host.textContent).not.toContain('điểm');
    // Nothing of the first answer shows before the new one.
    expect(host.querySelector('.is-right, .quick-names, figcaption')).toBeNull();
    expect(sheet(host).textContent).toBe('');
    expect(document.activeElement).toBe(host.querySelector('.quick-question'));
  });
  it('includes the last question itself when it was the only miss', async () => {
    const host = await open(round('right', 'right', undefined));
    await finish(host, 'q3', false);
    expect(host.textContent).toContain('Còn 1 câu');
    expect(options(host)).toContain(nameOf('q3'));
  });
  it('grades from the stored answer; wrong goes to the end, right leaves, then the summary', async () => {
    const host = await open(round('wrong', 'late', undefined));
    await finish(host, 'q3');
    const before = latest;
    requests = [];
    vi.mocked(playSfx).mockClear();
    vi.mocked(buzz).mockClear();
    act(() => void host.querySelector('img')!.dispatchEvent(new Event('load')));
    await tap(button(host, LABELS[2]));
    expect(sheet(host).textContent).toContain('Đáp án: ' + nameOf('q1'));
    expect(sheet(host).textContent).toContain(NOTE);
    expect(vi.mocked(playSfx).mock.calls).toEqual([['wrong']]);
    expect(vi.mocked(buzz).mock.calls).toEqual([['wrong']]);
    await tick(60_000);
    expect(options(host)).toContain(nameOf('q1'));
    await tap(button(host, 'Tiếp'));
    // q2 was a timeout: here it is an ordinary question.
    expect(host.textContent).toContain('Còn 2 câu');
    expect(options(host)).toContain(nameOf('q2'));
    await tick(300);
    await tap(button(host, nameOf('q2')));
    expect(sheet(host).textContent).toBe('Chính xác!');
    expect(button(host, nameOf('q2')).textContent).toContain('Coho salmon · ギンザケ');
    await tick(1199);
    expect(options(host)).toContain(nameOf('q2'));
    await tick(1);
    expect(host.textContent).toContain('Còn 1 câu');
    expect(options(host)).toContain(nameOf('q1'));
    expect(sheet(host).textContent).toBe('');
    // The only one left, wrong again: it comes back as a new, open question.
    await tick(300);
    await tap(button(host, LABELS[1]));
    await tap(button(host, 'Tiếp'));
    expect(host.textContent).toContain('Còn 1 câu');
    expect(sheet(host).textContent).toBe('');
    await tick(300);
    await tap(button(host, nameOf('q1')));
    await tick(1200);
    expect(retrying(host)).toBe(false);
    expect(host.querySelector('.haul')).not.toBeNull();
    expect(document.activeElement).toBe(host.querySelector('#haul-title'));
    expect(requests).toEqual([]);
    expect(latest).toBe(before);
  });
  it('a timeout missed again reads as a plain wrong answer', async () => {
    const host = await open(round('late', undefined));
    await finish(host, 'q2');
    await tap(button(host, LABELS[1]));
    expect(sheet(host).textContent).toContain('Đáp án: ' + nameOf('q1'));
    expect(sheet(host).textContent).not.toContain('Hết giờ');
  });
  it('ignores taps in the first 300 ms of each question', async () => {
    const host = await open(round('wrong', undefined));
    await tap(button(host, nameOf('q2')));
    await tick(1200);
    await tick(299);
    await tap(button(host, nameOf('q1')));
    expect(sheet(host).textContent).toBe('');
    await tick(1);
    await tap(button(host, nameOf('q1')));
    expect(sheet(host).textContent).toContain('Chính xác!');
  });
  it('shuffles the options', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const host = await open(round('wrong', undefined));
    const first = [nameOf('q1'), ...LABELS.slice(1)];
    await finish(host, 'q2');
    expect(options(host)).not.toEqual(first);
    expect(options(host).sort()).toEqual([...first].sort());
    // A second go is a new shuffle, not the same order kept.
    const shown = options(host);
    vi.mocked(Math.random).mockReturnValue(0.99);
    await tap(button(host, LABELS[1]));
    await tap(button(host, 'Tiếp'));
    expect(options(host)).not.toEqual(shown);
  });
  it('an expired photo is refreshed in place: same phase, same results', async () => {
    const host = await open(round('wrong', 'wrong', undefined));
    await finish(host, 'q3');
    fresh = round('wrong', 'wrong', 'right');
    fresh.questions[0].image = { url: 'https://example.invalid/renewed.jpg', expiresIn: 120 };
    act(() => void host.querySelector('img')!.dispatchEvent(new Event('error')));
    await tick();
    expect(host.querySelector('img')!.src).toBe('https://example.invalid/renewed.jpg');
    expect(host.textContent).toContain('Còn 2 câu');
    expect(options(host)).toContain(nameOf('q1'));
    expect(latest.questions.map((q) => q.result?.correct)).toEqual([false, false, true]);
    await tap(button(host, nameOf('q1')));
    await tick(1200);
    expect(host.textContent).toContain('Còn 1 câu');
  });
  it('"Xem tổng kết" leaves at any time; nothing fires afterwards', async () => {
    const host = await open(round('wrong', 'wrong', undefined));
    await finish(host, 'q3');
    await tap(button(host, nameOf('q1')));
    await tap(button(host, 'Xem tổng kết'));
    expect(host.querySelector('.haul')).not.toBeNull();
    await tick(5000);
    expect(host.querySelector('.haul')).not.toBeNull();
    expect(retrying(host)).toBe(false);
  });
  it('auto-advance waits for "Góp ý", which attaches the question on screen', async () => {
    const host = await open(round('wrong', 'wrong', undefined));
    await finish(host, 'q3');
    expect(getFeedbackContext()).toMatchObject({ sessionId: 'g1', questionId: 'q1' });
    await tap(button(host, nameOf('q1')));
    act(() => setFeedbackOpen(true));
    await tick(30_000);
    expect(host.textContent).toContain('Còn 2 câu');
    act(() => setFeedbackOpen(false));
    await tick(1200);
    expect(host.textContent).toContain('Còn 1 câu');
    expect(getFeedbackContext()).toMatchObject({ questionId: 'q2' });
    await tap(button(host, 'Xem tổng kết'));
    expect(getFeedbackContext()).toEqual({});
  });
  it('leaves no timer behind on unmount', async () => {
    const host = await open(round('wrong', undefined));
    await finish(host, 'q2');
    await tap(button(host, nameOf('q1')));
    unmountAll();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('listening questions still play', async () => {
    const spoken: string[] = [];
    class FakeUtterance {
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(public text: string) {}
    }
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => [{ name: 'Samantha', lang: 'en-US', voiceURI: 's' }],
      speak: (u: FakeUtterance) => {
        if (!u.text.trim()) return;
        spoken.push(u.text);
        u.onstart?.();
      },
      cancel: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    const host = await open(
      gameOf([question('q1', 'wrong', true), question('q2', undefined, true)], 'listening'),
    );
    await finish(host, 'q2');
    expect(retrying(host)).toBe(true);
    expect(spoken).toEqual(['Spoken q1']);
    await tap(button(host, 'Nghe'));
    expect(spoken).toEqual(['Spoken q1', 'Spoken q1']);
    expect(requests.filter((r) => r.includes('/shown'))).toEqual([]);
  });
  it('is skipped without misses, and when every question was answered before mounting', async () => {
    const clean = await open(round('right', 'skip', undefined));
    await finish(clean, 'q3');
    expect(clean.querySelector('.haul')).not.toBeNull();
    expect(retrying(clean)).toBe(false);
    unmountAll();
    const done = await open(round('wrong', 'late', 'right'));
    expect(done.querySelector('.haul')).not.toBeNull();
    expect(retrying(done)).toBe(false);
  });
});

describe('summary', () => {
  const rows = (host: HTMLElement) => [...host.querySelectorAll('details')];

  it('shows points, accuracy and best combo', async () => {
    const host = await open(round('right', 'right', 'wrong', 'skip'));
    expect(host.querySelector('.haul-points')!.textContent).toBe('34 điểm');
    expect(host.querySelector('.haul-figures')!.textContent).toContain('67%');
    expect(host.textContent).toContain('Combo cao nhất: ×2');
    expect(host.textContent).not.toContain('thẻ tự đánh giá');
  });
  it('lists every question, misses first, with answer, explanation and photo credit', async () => {
    const host = await open(round('right', 'late', 'skip', 'wrong'));
    expect([...host.querySelectorAll('h2')].map((h) => h.textContent)).toContain(
      'Xem lại từng câu',
    );
    const heads = rows(host).map((d) => d.querySelector('summary')!.textContent!);
    expect(heads.map((h) => /Câu \d/.exec(h)![0])).toEqual(['Câu 2', 'Câu 4', 'Câu 3', 'Câu 1']);
    expect(heads[0]).toContain('Hết giờ');
    expect(heads[1]).toContain('Sai');
    expect(heads[2]).toContain('Bỏ qua');
    expect(heads[3]).toContain('Đúng');
    // Wrong, late and correct alike.
    for (const [i, id] of [
      [0, 'q2'],
      [1, 'q4'],
      [3, 'q1'],
    ] as const) {
      const row = rows(host)[i];
      expect(row.open).toBe(false);
      expect(row.textContent).toContain('Đáp án: ' + nameOf(id));
      expect(row.textContent).toContain('Coho salmon · ギンザケ');
      expect(row.textContent).toContain(NOTE);
      expect(row.textContent).not.toContain('tính là chưa chính xác');
      expect(row.textContent).toContain(`Ảnh ${id} · CC BY`);
      const link = row.querySelector('a')!;
      expect(link.textContent).toBe('Nguồn ảnh và quyền sử dụng');
      expect(link.getAttribute('href')).toBe('https://example.org/' + id);
    }
    expect(rows(host)[2].querySelector('a, .quick-names')).toBeNull();
  });
  it('a timeout is not promised a review; a wrong answer is', async () => {
    const host = await open(round('right', 'late', 'wrong'), false, 'student');
    const lede = host.querySelector('.haul-lede')!.textContent;
    expect(lede).toBe('1 loài sổng lưới, ôn lại vào ngày mai. 1 loài hết giờ, chưa lên lịch ôn.');
    const notes = [...host.querySelectorAll('[data-state=missed] .haul-note')];
    expect(notes.map((n) => n.textContent)).toEqual([
      'Hết giờ · chưa lên lịch ôn',
      'Sổng lưới · ôn lại ngày mai',
    ]);
    // The pooled clock's sentence does not hold here: every question was asked.
    expect(host.textContent).not.toContain('các câu chưa làm');
    unmountAll();
    const late = await open(round('right', 'late'), false, 'student');
    expect(late.querySelector('.haul-lede')!.textContent).not.toContain('ngày mai');
  });
  it('a trial learner, who has no review schedule, is promised no date', async () => {
    const host = await open(round('right', 'wrong'));
    expect(host.querySelector('.haul-lede')!.textContent).toBe('1 loài sổng lưới.');
    expect(host.querySelector('[data-state=missed] .haul-note')!.textContent).toBe('Sổng lưới');
    expect(host.textContent).not.toContain('ôn lại');
  });
  it('"Chơi lại" replays with the same names and replaces "Ôn lỗi và câu bỏ qua"', async () => {
    const g = gameOf([question('q1', 'wrong', true)], 'listening');
    g.questions[0].result!.targetId = 'item-1/listening/ja';
    const host = await open(g);
    expect(button(host, 'Chơi lại').className).toContain('primary');
    expect(find(host, 'Ôn lỗi và câu bỏ qua')).toBe(false);
    await tap(button(host, 'Chơi lại'));
    expect(replays).toEqual([{ kind: 'ja' }]);
    expect(retries).toBe(0);
    unmountAll();
    const busy = await open(round('right'), true);
    expect(button(busy, 'Chơi lại').disabled).toBe(true);
  });
  it('a round where everything was skipped says so, without 0%', async () => {
    const host = await open(round('skip', 'skip', 'skip'));
    expect(host.textContent).toContain('Chưa có câu chấm tự động được trả lời.');
    expect(host.textContent).not.toContain('0%');
  });
});
