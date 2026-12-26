import { afterEach, expect, it, vi } from 'vitest';
import { confirmLeave, leaveGuarded, setLeaveGuard } from './leaveGuard';

afterEach(() => {
  setLeaveGuard(null);
  vi.restoreAllMocks();
});

it('one part of a screen that is done does not unguard the others', () => {
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const first = setLeaveGuard('Bỏ?');
  const second = setLeaveGuard('Bỏ?');
  first();
  first();
  expect(confirmLeave()).toBe(false);
  expect(ask).toHaveBeenCalledTimes(1);
  second();
  expect([leaveGuarded(), confirmLeave()]).toEqual([false, true]);
});

it('null clears all of them', () => {
  setLeaveGuard('a');
  setLeaveGuard('b');
  setLeaveGuard(null);
  expect(leaveGuarded()).toBe(false);
});
