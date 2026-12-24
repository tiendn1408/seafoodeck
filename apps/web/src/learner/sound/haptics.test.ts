import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buzz } from './haptics';
import { resetSoundSettingsForTests, updateSoundSettings } from './soundSettings';

beforeEach(() => {
  localStorage.clear();
  resetSoundSettingsForTests();
});
afterEach(() => vi.unstubAllGlobals());

describe('buzz', () => {
  it('vibrates 20 ms for a correct answer and a short triple for a wrong one', () => {
    const vibrate = vi.fn(() => true);
    vi.stubGlobal('navigator', { vibrate });
    buzz('correct');
    expect(vibrate).toHaveBeenLastCalledWith(20);
    buzz('wrong');
    expect(vibrate).toHaveBeenLastCalledWith([40, 40, 40]);
  });
  it('does nothing when the sound setting is off', () => {
    const vibrate = vi.fn(() => true);
    vi.stubGlobal('navigator', { vibrate });
    updateSoundSettings({ on: false });
    buzz('correct');
    expect(vibrate).not.toHaveBeenCalled();
  });
  it('does nothing, and does not throw, without the vibrate API', () => {
    vi.stubGlobal('navigator', {});
    expect(() => buzz('wrong')).not.toThrow();
  });
  it('swallows a vibrate that throws', () => {
    vi.stubGlobal('navigator', {
      vibrate: () => {
        throw new Error('blocked');
      },
    });
    expect(() => buzz('correct')).not.toThrow();
  });
});
