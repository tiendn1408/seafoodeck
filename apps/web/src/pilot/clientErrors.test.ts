import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, setCsrf } from './api';
import {
  DEDUPE_MS,
  PAUSE_AFTER_429_MS,
  installClientErrors,
  pagePath,
  reportClientEvent,
  setClientErrorsEnabled,
  stripUrlParts,
} from './clientErrors';
import { setFeedbackContext } from '../learner/feedbackContext';

type Sent = { url: string; init: RequestInit; body: Record<string, unknown> };
let sent: Sent[] = [];
let answer: (url: string) => Promise<Response> | Response;
let uninstall: () => void = () => {};

const flush = () => new Promise((r) => setTimeout(r, 0));
const events = () => sent.filter((s) => s.url === '/api/v1/client-events');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.parse('2026-12-04T03:00:00Z'));
  sent = [];
  answer = () => new Response(null, { status: 204 });
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit = {}) => {
      sent.push({
        url,
        init,
        body: typeof init.body === 'string' ? JSON.parse(init.body) : {},
      });
      return Promise.resolve(answer(url));
    }),
  );
  history.replaceState(null, '', '/?u=owner#study');
  setCsrf('csrf-1');
  setFeedbackContext({ sessionId: 'gs-1', questionId: 'q-1', targetLabel: 'Cá ngừ' });
  uninstall = installClientErrors();
  setClientErrorsEnabled(true);
});
afterEach(() => {
  uninstall();
  setClientErrorsEnabled(false);
  setFeedbackContext(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
});

const fireError = (init: ErrorEventInit) => window.dispatchEvent(new ErrorEvent('error', init));
const fireRejection = (reason: unknown) => {
  const e = new Event('unhandledrejection');
  Object.defineProperty(e, 'reason', { get: () => reason });
  window.dispatchEvent(e);
};

describe('stripUrlParts and pagePath', () => {
  it('drops query and hash of URLs and paths', () => {
    expect(stripUrlParts('Failed https://h.test/a.js?token=T#x and /api/v1/x?y=1')).toBe(
      'Failed https://h.test/a.js and /api/v1/x',
    );
  });
  it('pagePath keeps the path and the screen name, never query, hash or ids', () => {
    expect(pagePath({ pathname: '/', hash: '#study' })).toBe('/study');
    expect(pagePath({ pathname: '/app/', hash: '#profile/rev-123?x=1' })).toBe('/app/profile');
    expect(pagePath({ pathname: '/', hash: '' })).toBe('/home');
  });
});

describe('client error capture', () => {
  it('sends an uncaught error with the path, screen and session, never the query', async () => {
    fireError({
      error: new TypeError('x is undefined'),
      message: 'Uncaught TypeError: x is undefined',
      filename: 'https://hoc.test/assets/index-abc.js?v=2#z',
      lineno: 3,
      colno: 14,
    });
    await flush();
    expect(events()).toHaveLength(1);
    const [e] = events();
    expect(e.init.method).toBe('POST');
    expect(e.init.credentials).toBe('same-origin');
    expect((e.init.headers as Record<string, string>)['X-CSRF-Token']).toBe('csrf-1');
    expect(e.body).toEqual({
      kind: 'error',
      message: 'TypeError: x is undefined @ /assets/index-abc.js:3:14',
      page: '/study',
      sessionId: 'gs-1',
    });
    expect(JSON.stringify(e.body)).not.toMatch(/owner|q-1|Cá ngừ|v=2/);
  });

  it('sends an unhandled rejection; non-Error reasons send only their type', async () => {
    fireRejection(new Error('boom'));
    fireRejection('đáp án Cá ngừ vây vàng');
    fireRejection({ answer: 'secret' });
    await flush();
    expect(events().map((e) => [e.body.kind, e.body.message])).toEqual([
      ['unhandledrejection', 'Error: boom'],
      ['unhandledrejection', 'Lời từ chối không phải Error (string)'],
      ['unhandledrejection', 'Lời từ chối không phải Error (object)'],
    ]);
  });

  it('ignores aborted requests', async () => {
    fireRejection(new DOMException('The user aborted a request.', 'AbortError'));
    await flush();
    expect(events()).toHaveLength(0);
  });

  it('cuts the message to 200 characters and strips URLs inside it', async () => {
    fireRejection(new Error('see https://x.test/p?token=SECRET ' + 'z'.repeat(400)));
    await flush();
    const message = events()[0].body.message as string;
    expect(message.length).toBe(200);
    expect(message).not.toContain('SECRET');
    expect(message.startsWith('Error: see https://x.test/p z')).toBe(true);
  });

  it('dedupes identical events within 60 s', async () => {
    fireRejection(new Error('same'));
    fireRejection(new Error('same'));
    vi.setSystemTime(Date.now() + DEDUPE_MS - 1);
    fireRejection(new Error('same'));
    fireRejection(new Error('other'));
    await flush();
    expect(events()).toHaveLength(2);
    vi.setSystemTime(Date.now() + 2);
    fireRejection(new Error('same'));
    await flush();
    expect(events()).toHaveLength(3);
  });

  it('drops events when offline', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    fireRejection(new Error('offline'));
    await flush();
    expect(events()).toHaveLength(0);
  });

  it('pauses silently after a 429', async () => {
    answer = () => new Response('{"message":"x"}', { status: 429 });
    fireRejection(new Error('one'));
    await flush();
    await flush();
    answer = () => new Response(null, { status: 204 });
    fireRejection(new Error('two'));
    await flush();
    expect(events()).toHaveLength(1);
    vi.setSystemTime(Date.now() + PAUSE_AFTER_429_MS + 1);
    fireRejection(new Error('three'));
    await flush();
    expect(events().map((e) => e.body.message)).toEqual(['Error: one', 'Error: three']);
  });

  it('sends nothing until enabled (students only) and nothing after uninstall', async () => {
    setClientErrorsEnabled(false);
    fireRejection(new Error('trial'));
    await flush();
    expect(events()).toHaveLength(0);
    setClientErrorsEnabled(true);
    uninstall();
    fireRejection(new Error('after'));
    await flush();
    expect(events()).toHaveLength(0);
  });

  it('never throws and never loops, whatever fails inside the reporter', async () => {
    const onError = vi.fn();
    window.addEventListener('error', onError);
    // fetch throws synchronously
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        throw new Error('fetch broke');
      }),
    );
    expect(() => fireRejection(new Error('a'))).not.toThrow();
    // fetch rejects
    const rejecting = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    vi.stubGlobal('fetch', rejecting);
    fireRejection(new Error('b'));
    // a reason whose message getter throws
    const evil = new Error('c');
    Object.defineProperty(evil, 'message', {
      get() {
        throw new Error('getter');
      },
    });
    expect(() => fireRejection(evil)).not.toThrow();
    expect(() => reportClientEvent('error', undefined as unknown as string)).not.toThrow();
    await flush();
    await flush();
    // One fetch for "b" only; its failure produced no further report and no error event.
    expect(rejecting).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    window.removeEventListener('error', onError);
  });

  it('never sends a second report while the first is being built (re-entrancy)', async () => {
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        calls++;
        fireRejection(new Error('inside fetch ' + calls));
        return Promise.resolve(new Response(null, { status: 204 }));
      }),
    );
    fireRejection(new Error('outer'));
    await flush();
    expect(calls).toBe(1);
  });
});

describe('failed session start and answer requests', () => {
  it('reports the method, the path with ids replaced and the status, never the body', async () => {
    answer = (url) =>
      url === '/api/v1/client-events'
        ? new Response(null, { status: 204 })
        : new Response('{"message":"Lỗi máy chủ"}', { status: 503 });
    await expect(
      api('/learning/sessions/3f1c2b7e-aaaa-bbbb-cccc-1234567890ab/questions/q-9/attempts', {
        answer: 'o2',
        label: 'Cá ngừ vây vàng',
      }),
    ).rejects.toThrow();
    await expect(api('/learning/sessions', { mode: 'image', timed: true })).rejects.toThrow();
    await expect(
      api('/learning/sessions/s-1/questions/q-1/steps/2', { pick: 'x' }),
    ).rejects.toThrow();
    await flush();
    expect(events().map((e) => e.body)).toEqual([
      {
        kind: 'api',
        message: 'POST /learning/sessions/:id/questions/:id/attempts 503',
        page: '/study',
        sessionId: 'gs-1',
      },
      { kind: 'api', message: 'POST /learning/sessions 503', page: '/study', sessionId: 'gs-1' },
      {
        kind: 'api',
        message: 'POST /learning/sessions/:id/questions/:id/steps/:n 503',
        page: '/study',
        sessionId: 'gs-1',
      },
    ]);
    expect(JSON.stringify(events())).not.toMatch(/o2|Cá ngừ|image|pick/);
  });

  it('reports a network failure as status 0', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init: RequestInit = {}) => {
        if (url === '/api/v1/client-events') {
          sent.push({ url, init, body: JSON.parse(init.body as string) });
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.reject(new TypeError('Failed to fetch'));
      }),
    );
    await expect(api('/learning/sessions', { mode: 'flashcard' })).rejects.toThrow();
    await flush();
    expect(events().map((e) => e.body.message)).toEqual(['POST /learning/sessions 0']);
  });

  it('ignores expected answers (401, 409), reads, other routes and aborts', async () => {
    let status = 409;
    answer = (url) =>
      url === '/api/v1/client-events'
        ? new Response(null, { status: 204 })
        : new Response('{"message":"x"}', { status });
    await expect(api('/learning/sessions/s/questions/q/attempts', {})).rejects.toThrow();
    status = 401;
    await expect(api('/learning/sessions', {})).rejects.toThrow();
    status = 500;
    await expect(api('/learning/sessions/s')).rejects.toThrow();
    await expect(api('/feedback', { message: 'free text' })).rejects.toThrow();
    await expect(api('/learning/sessions/s/questions/q/reveal', {})).rejects.toThrow();
    await flush();
    expect(events()).toHaveLength(0);
  });
});
