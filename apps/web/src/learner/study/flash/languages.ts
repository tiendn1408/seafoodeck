import type { VoiceKind } from '../../../pilot/speechVoice';

/** The flashcard prompt names the language being asked; the code, lang and voice follow from it. */
export const answerLanguage: Record<
  string,
  { code: string; lang: string; skill: string; voice: VoiceKind }
> = {
  'Tên tiếng Anh': { code: 'EN', lang: 'en', skill: 'name:en', voice: 'en' },
  'Tên tiếng Nhật': { code: 'JP', lang: 'ja', skill: 'name:ja', voice: 'ja' },
  'Tên khoa học': { code: 'LAT', lang: 'la', skill: 'name:scientific', voice: 'scientific' },
};
