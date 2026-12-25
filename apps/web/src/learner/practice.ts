/**
 * What Home shows for one scope of the overview (the whole deck or a group). The server counts;
 * nothing here knows a threshold: 0 is closed, any other count is shown as it is.
 */
import { readLocal, writeLocal, type Ask, type MatchKind, type Scope } from '../pilot/api';

export type PracticeMode = 'flashcard' | 'match' | 'quiz' | 'lookalike' | 'hs' | 'listening';

export const ASKS: readonly [Ask, string][] = [
  ['mix', 'Trộn'],
  ['photo', 'Nhìn hình'],
  ['name', 'Nhìn tên'],
];
export const VOICES: readonly [MatchKind, string][] = [
  ['en', 'Anh'],
  ['ja', 'Nhật'],
  ['scientific', 'Khoa học'],
];

/** The count of a mode, its unit, the note of an open tile and what a closed one lacks. */
function facts(mode: PracticeMode, scope: Scope, ask: Ask, kind: MatchKind) {
  const { quiz } = scope;
  // Without enough species for any style, photos are not what is missing.
  const noPhotos = quiz.photo === 0 && quiz.mix > 0;
  switch (mode) {
    case 'flashcard':
      return {
        size: scope.flashcard,
        unit: 'thẻ',
        note: 'Tên Anh, Nhật và khoa học.',
        lacks: 'chưa có loài để học',
      };
    case 'match':
      return {
        size: scope.match,
        unit: 'loài',
        note: 'Nối tên Việt, Anh, Nhật và khoa học.',
        lacks: 'chưa đủ loài',
      };
    case 'quiz':
      return {
        size: quiz[ask],
        unit: 'câu',
        note:
          ask === 'photo'
            ? 'Nhìn hình, chọn tên đúng.'
            : ask === 'mix' && quiz.photo > 0
              ? 'Nhìn hình hoặc nhìn tên, chọn tên đúng.'
              : 'Nhìn tên, chọn tên đúng.',
        lacks: ask === 'photo' && noPhotos ? 'chưa đủ ảnh nhận diện' : 'chưa đủ loài',
      };
    case 'lookalike':
      return {
        size: scope.lookalike,
        unit: 'câu',
        note: 'Đáp án đều là loài họ hàng.',
        lacks: noPhotos
          ? 'chưa đủ ảnh nhận diện'
          : quiz.mix > 0
            ? 'chưa đủ loài họ hàng'
            : 'chưa đủ loài',
      };
    case 'hs':
      return {
        size: scope.hs,
        unit: 'hồ sơ',
        note: 'Đối chiếu quy cách, nhận biết dữ kiện còn thiếu.',
        lacks: 'chưa đủ hồ sơ HS',
      };
    case 'listening':
      return {
        size: scope.listening[kind].count,
        unit: 'câu',
        note: 'Nghe đọc tên, chọn đúng tên.',
        lacks: 'chưa đủ loài',
      };
  }
}

/** `ask` and `kind` are those on screen; `hasVoice`: this device can read `kind` aloud. */
export function tileState(
  mode: PracticeMode,
  scope: Scope,
  { ask, kind, hasVoice }: { ask: Ask; kind: MatchKind; hasVoice: boolean },
): { open: boolean; count: string; note: string } {
  const { size, unit, note, lacks } = facts(mode, scope, ask, kind);
  const closed = (why: string) => ({ open: false, count: 'Chưa mở', note: why });
  if (!size) return closed(`${scope.group === null ? 'Bộ nội dung này' : 'Nhóm này'} ${lacks}.`);
  if (mode === 'listening' && !hasVoice && scope.listening[kind].voice === 'device')
    return closed('Thiết bị chưa có giọng đọc cho ngôn ngữ này.');
  return { open: true, count: `${size} ${unit}`, note };
}

/** Question styles that can be played. */
export const askChoices = (scope: Scope): Ask[] =>
  ASKS.map(([ask]) => ask).filter((ask) => scope.quiz[ask] > 0);

/** The style to show and send: the wanted one, else "Trộn", else whatever is left. */
export function shownAsk(scope: Scope, wanted: Ask): Ask {
  const choices = askChoices(scope);
  return choices.includes(wanted) ? wanted : (choices[0] ?? 'mix');
}

const ASK_KEY = 'seafoodeck.quiz.ask.v1';
export function readAsk(): Ask {
  const saved = readLocal<unknown>(ASK_KEY, null);
  return ASKS.find(([ask]) => ask === saved)?.[0] ?? 'mix';
}
export function rememberAsk(ask: Ask): void {
  writeLocal(ASK_KEY, ask);
}

type HasVoice = (kind: MatchKind) => boolean;
export function voicePlayable(scope: Scope, kind: MatchKind, hasVoice: HasVoice): boolean {
  const { count, voice } = scope.listening[kind];
  return count > 0 && (voice === 'recording' || hasVoice(kind));
}

/**
 * The language to show and send. When none can be heard, one that only lacks a voice comes first,
 * so the tile gives that reason.
 */
export function shownVoice(scope: Scope, wanted: MatchKind, hasVoice: HasVoice): MatchKind {
  const kinds = [wanted, ...VOICES.map(([kind]) => kind)];
  return (
    kinds.find((kind) => voicePlayable(scope, kind, hasVoice)) ??
    kinds.find((kind) => scope.listening[kind].count > 0) ??
    wanted
  );
}
