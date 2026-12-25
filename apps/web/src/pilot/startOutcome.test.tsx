// What `start` tells the screen that called it.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import type { StartSession } from './api';
import { mount, unmountAll } from '../learner/testDom';

let start: StartSession;
vi.mock('../learner/Home', () => ({
  Home: ({ onStart }: { onStart: StartSession }) => {
    start = onStart;
    return null;
  },
}));
import PilotApp from './PilotApp';

let reply: () => Promise<Response>;
const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
const tick = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));
beforeEach(() => {
  location.hash = '#home';
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      String(url).endsWith('/auth/me')
        ? json({ role: 'learner', internal: false, csrf: 'c', expiresAt: 'x' })
        : reply(),
    ),
  );
});
afterEach(() => {
  unmountAll();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

it.each([
  ['a 400: refused, no button', 400, 'refused', null],
  ['a 503: failed, "Thử lại" as before', 503, 'failed', 'Thử lại'],
] as const)('%s', async (_, status, outcome, retry) => {
  reply = () => json({ message: 'Chưa mở được lượt.' }, status);
  const host = mount(<PilotApp />);
  await tick();
  let got: unknown;
  await act(async () => void (got = await start('quiz', { ask: 'photo' })));
  expect(got).toBe(outcome);
  const note = host.querySelector('.pilot-error')!;
  expect(note.textContent).toContain('Chưa mở được lượt.');
  expect(note.querySelector('button')?.textContent ?? null).toBe(retry);
});

it('an opened round', async () => {
  reply = () =>
    json({
      id: 's1',
      releaseId: 'r',
      internal: false,
      mode: 'quiz',
      expiresAt: 'x',
      questions: [],
    });
  mount(<PilotApp />);
  await tick();
  let got: unknown;
  await act(async () => void (got = await start('quiz')));
  expect(got).toBe('opened');
});
