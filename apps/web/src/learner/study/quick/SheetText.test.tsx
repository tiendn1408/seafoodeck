import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mount, unmountAll } from '../../testDom';
import { SheetText } from './SheetText';

let height: number;
let resized: () => void;
beforeEach(() => {
  height = 100;
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(100);
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() => height);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(run: () => void) {
        resized = run;
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  unmountAll();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const box = () => mount(<SheetText>Kết quả</SheetText>).querySelector('.quick-sheet-text')!;
const stop = (el: Element) => [el.getAttribute('tabindex'), el.getAttribute('aria-label')];

it('a text that fits is no stop for the keyboard', () => {
  expect(stop(box())).toEqual([null, null]);
});

it('a text that scrolls can be reached and scrolled with the keyboard', () => {
  height = 180;
  const el = box();
  expect(stop(el)).toEqual(['0', 'Kết quả và giải thích']);
  expect(el.getAttribute('role')).toBe('group');
});

it('follows a change of size', () => {
  const el = box();
  height = 180;
  act(() => resized());
  expect(stop(el)[0]).toBe('0');
  height = 100;
  act(() => resized());
  expect(stop(el)[0]).toBeNull();
});

it('is harmless without ResizeObserver', () => {
  vi.stubGlobal('ResizeObserver', undefined);
  expect(box().textContent).toBe('Kết quả');
});
