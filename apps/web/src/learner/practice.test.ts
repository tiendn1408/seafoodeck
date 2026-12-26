import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Scope } from '../pilot/api';
import {
  asksOffered,
  readAsk,
  rememberAsk,
  shownAsk,
  shownVoice,
  tileState,
  voicePlayable,
  type PracticeMode,
} from './practice';

const heard = (count: number, voice: 'recording' | 'device' = 'device') => ({ count, voice });
const scope = (extra: Partial<Scope> = {}): Scope => ({
  group: null,
  species: 41,
  flashcard: 9,
  match: 5,
  quiz: { mix: 8, photo: 7, name: 8, mixPhotos: 4 },
  lookalike: 6,
  hs: 4,
  listening: { en: heard(8, 'recording'), ja: heard(7), scientific: heard(6) },
  ...extra,
});
const pair = scope({
  group: 'crustacean',
  species: 2,
  flashcard: 6,
  match: 0,
  quiz: { mix: 0, photo: 0, name: 0, mixPhotos: 0 },
  lookalike: 0,
  hs: 0,
  listening: { en: heard(0), ja: heard(0), scientific: heard(0) },
});
const how = { ask: 'mix', kind: 'en', hasVoice: true } as const;
const MODES: PracticeMode[] = ['flashcard', 'match', 'quiz', 'lookalike', 'hs', 'listening'];

describe('tileState', () => {
  it('shows each count as the server sent it, with its unit', () => {
    expect(MODES.map((m) => tileState(m, scope(), how).count)).toEqual([
      '9 thẻ',
      '5 loài',
      '8 câu',
      '6 câu',
      '4 hồ sơ',
      '8 câu',
    ]);
    expect(MODES.every((m) => tileState(m, scope(), how).open)).toBe(true);
    // No threshold of its own: one is as good as many.
    expect(tileState('match', scope({ match: 1 }), how)).toMatchObject({
      open: true,
      count: '1 loài',
    });
  });

  it('a group of two opens flashcards only and says why the rest is closed', () => {
    expect(MODES.map((m) => tileState(m, pair, how).open)).toEqual([
      true,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(tileState('flashcard', pair, how).count).toBe('6 thẻ');
    for (const m of ['match', 'quiz', 'lookalike', 'listening'] as const)
      expect(tileState(m, pair, how)).toEqual({
        open: false,
        count: 'Chưa mở',
        note: 'Nhóm này chưa đủ loài.',
      });
    expect(tileState('hs', pair, how).note).toBe('Nhóm này chưa đủ hồ sơ HS.');
  });

  it('HS codes: counted in questions; closed for want of codes', () => {
    expect(tileState('hsform', scope({ codes: 10 }), how)).toEqual({
      open: true,
      count: '10 câu',
      note: 'Biết loài và dạng hàng, chọn mã 6 số.',
    });
    expect(tileState('hsform', { ...pair, codes: 0 }, how)).toEqual({
      open: false,
      count: 'Chưa mở',
      note: 'Nhóm này chưa đủ mã HS.',
    });
    expect(tileState('hsform', scope({ codes: 0 }), how).note).toBe(
      'Bộ nội dung này chưa đủ mã HS.',
    );
  });

  it('words the reason for the whole deck differently', () => {
    const deck = { ...pair, group: null, flashcard: 0 };
    expect(tileState('quiz', deck, how).note).toBe('Bộ nội dung này chưa đủ loài.');
    expect(tileState('flashcard', deck, how).note).toBe('Bộ nội dung này chưa có loài để học.');
    expect(tileState('hs', deck, how).note).toBe('Bộ nội dung này chưa đủ hồ sơ HS.');
  });

  it('counts the question style on screen', () => {
    const count = (ask: 'mix' | 'photo' | 'name') => tileState('quiz', scope(), { ...how, ask });
    expect(count('photo')).toEqual({
      open: true,
      count: '7 câu',
      note: 'Nhìn hình, chọn tên đúng.',
    });
    expect(count('name').note).toBe('Nhìn tên, chọn tên đúng.');
    expect(count('mix').note).toBe('Nhìn hình hoặc nhìn tên, chọn tên đúng.');
  });

  it('without photos the quiz asks by name, and Dễ nhầm waits for photos', () => {
    const none = scope({ quiz: { mix: 8, photo: 0, name: 8, mixPhotos: 0 }, lookalike: 0 });
    expect(tileState('quiz', none, how)).toEqual({
      open: true,
      count: '8 câu',
      note: 'Nhìn tên, chọn tên đúng.',
    });
    expect(tileState('lookalike', none, how).note).toBe('Bộ nội dung này chưa đủ ảnh nhận diện.');
    expect(tileState('lookalike', { ...none, group: 'fish' }, how).note).toBe(
      'Nhóm này chưa đủ ảnh nhận diện.',
    );
    expect(tileState('lookalike', scope({ lookalike: 0, group: 'fish' }), how).note).toBe(
      'Nhóm này chưa đủ loài họ hàng có ảnh.',
    );
  });

  it('one or two photos: the mix says it holds photo questions, though Nhìn hình is closed', () => {
    const few = scope({ quiz: { mix: 8, photo: 0, name: 8, mixPhotos: 1 }, lookalike: 0 });
    expect(tileState('quiz', few, how).note).toBe('Nhìn hình hoặc nhìn tên, chọn tên đúng.');
    // For the note only: the styles and Dễ nhầm still go by the photo round.
    expect(asksOffered(few)).toBe(false);
    expect(tileState('lookalike', few, how).note).toBe('Bộ nội dung này chưa đủ ảnh nhận diện.');
  });

  it('names that clash are the reason when another game has enough species', () => {
    const clash = scope({
      match: 0,
      listening: { en: heard(0), ja: heard(7), scientific: heard(6) },
    });
    for (const m of ['match', 'listening'] as const) {
      expect(tileState(m, clash, how).note).toBe(
        'Bộ nội dung này có loài trùng tên, chưa đủ để mở lượt.',
      );
      expect(tileState(m, { ...clash, group: 'fish' }, how).note).toBe(
        'Nhóm này có loài trùng tên, chưa đủ để mở lượt.',
      );
    }
  });

  it('listening needs a device voice only without recordings', () => {
    const silent = { ...how, hasVoice: false };
    expect(tileState('listening', scope(), silent).open).toBe(true);
    expect(tileState('listening', scope(), { ...silent, kind: 'ja' })).toEqual({
      open: false,
      count: 'Chưa mở',
      note: 'Thiết bị chưa có giọng đọc cho ngôn ngữ này.',
    });
    // Too few species is the reason, whatever the device can do.
    expect(tileState('listening', pair, silent).note).toBe('Nhóm này chưa đủ loài.');
  });
});

describe('question styles', () => {
  it('are a choice only while photos and names can both be asked, else Trộn', () => {
    expect(asksOffered(scope())).toBe(true);
    expect(shownAsk(scope(), 'photo')).toBe('photo');
    for (const quiz of [
      { mix: 8, photo: 0, name: 8, mixPhotos: 0 },
      { mix: 8, photo: 8, name: 0, mixPhotos: 1 },
      { mix: 0, photo: 0, name: 0, mixPhotos: 0 },
    ]) {
      expect(asksOffered(scope({ quiz }))).toBe(false);
      for (const ask of ['mix', 'photo', 'name'] as const)
        expect(shownAsk(scope({ quiz }), ask)).toBe('mix');
    }
  });

  describe('memory', () => {
    beforeEach(() => localStorage.clear());
    afterEach(() => vi.unstubAllGlobals());
    it('keeps the choice, ignores what it does not know', () => {
      expect(readAsk()).toBe('mix');
      rememberAsk('name');
      expect(readAsk()).toBe('name');
      const key = localStorage.key(0)!;
      for (const bad of ['"other"', '{', '7']) {
        localStorage.setItem(key, bad);
        expect(readAsk()).toBe('mix');
      }
    });
    it('survives a storage that throws', () => {
      const no = () => {
        throw new Error('blocked');
      };
      vi.stubGlobal('localStorage', { getItem: no, setItem: no });
      expect(readAsk()).toBe('mix');
      expect(() => rememberAsk('photo')).not.toThrow();
    });
  });
});

describe('listening languages', () => {
  const all = () => true;
  const none = () => false;
  it('are playable with a count and a sound', () => {
    expect(voicePlayable(scope(), 'en', none)).toBe(true);
    expect(voicePlayable(scope(), 'ja', none)).toBe(false);
    expect(voicePlayable(pair, 'en', all)).toBe(false);
  });
  it('show the chosen one while it plays, else the first that does', () => {
    expect(shownVoice(scope(), 'ja', all)).toBe('ja');
    expect(shownVoice(scope(), 'ja', none)).toBe('en');
  });
  it('when none plays, show one that only lacks a voice, so the reason is the voice', () => {
    const s = scope({ listening: { en: heard(0), ja: heard(5), scientific: heard(0) } });
    expect(shownVoice(s, 'en', none)).toBe('ja');
    expect(shownVoice(pair, 'scientific', none)).toBe('scientific');
  });
});
