import { describe, expect, it, vi } from 'vitest';
import { randomUuid } from './uuid';

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('randomUuid', () => {
  it('uses crypto.randomUUID when present', () => {
    const randomUUID = vi.fn(() => '11111111-2222-4333-8444-555555555555');
    expect(randomUuid({ randomUUID } as unknown as Crypto)).toBe(
      '11111111-2222-4333-8444-555555555555',
    );
    expect(randomUUID).toHaveBeenCalledOnce();
  });

  it('falls back to getRandomValues when randomUUID is absent (iOS Safari before 15.4)', () => {
    const getRandomValues = vi.fn(<T extends ArrayBufferView>(a: T) => {
      (a as unknown as Uint8Array).fill(0xff);
      return a;
    });
    const id = randomUuid({ getRandomValues } as unknown as Crypto);
    expect(getRandomValues).toHaveBeenCalledOnce();
    expect(id).toMatch(V4);
    expect(id).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
  });

  it('falls back to Math.random without crypto, still a v4 shape', () => {
    const ids = new Set(Array.from({ length: 50 }, () => randomUuid(null)));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(V4);
  });

  it('defaults to the global crypto', () => {
    expect(randomUuid()).toMatch(V4);
  });

  it('fits the idempotency key rule used by the API', () => {
    const key = `timeout-${randomUuid({} as Crypto)}-${randomUuid({} as Crypto)}`;
    expect(key).toMatch(/^[a-zA-Z0-9_-]{8,100}$/);
  });
});
