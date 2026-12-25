import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, unmountAll } from '../../testDom';
import { getFront, resetFrontForTests, setFront, useFront } from './frontSetting';

const KEY = 'seafoodeck.flash.front.v1';

beforeEach(() => {
  localStorage.clear();
  resetFrontForTests();
});
afterEach(() => {
  unmountAll();
  vi.restoreAllMocks();
});

describe('frontSetting', () => {
  it('defaults to the Vietnamese name and remembers a choice', () => {
    expect(getFront()).toBe('vi');
    setFront('foreign');
    expect(localStorage.getItem(KEY)).toBe('foreign');
    resetFrontForTests();
    expect(getFront()).toBe('foreign');
  });
  it('falls back to the default for unknown stored values', () => {
    for (const bad of ['', 'en', 'null', 'PHOTO']) {
      localStorage.setItem(KEY, bad);
      resetFrontForTests();
      expect(getFront()).toBe('vi');
    }
  });
  it('still works when storage throws', () => {
    for (const name of ['getItem', 'setItem'] as const)
      vi.spyOn(Storage.prototype, name).mockImplementation(() => {
        throw new Error('denied');
      });
    expect(getFront()).toBe('vi');
    setFront('photo');
    expect(getFront()).toBe('photo');
  });
  it('re-renders its users', () => {
    const Probe = () => createElement('p', null, useFront());
    const host = mount(createElement(Probe));
    act(() => setFront('photo'));
    expect(host.textContent).toBe('photo');
  });
});
