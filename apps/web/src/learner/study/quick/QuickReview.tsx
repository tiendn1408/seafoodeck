import { ChevronDown, CircleCheck, CircleX, SkipForward, TimerOff } from 'lucide-react';
import type { ApiQuestion, Score } from '../../../pilot/api';
import { SourceCredit } from '../SourceCredit';
import { KINDS } from '../board/board';
import { DRAFT_NOTE } from '../../draftNote';
import { CODE_NOTICE } from './AskedGoods';
import { OtherNames } from './OtherNames';
import { optionLang, resultNote, speciesBeside } from './quickRound';

/** What happened to a question, in the order the list shows them. */
const STATES = {
  missed: { rank: 0, Icon: CircleX, text: 'Sai' },
  late: { rank: 0, Icon: TimerOff, text: 'Hết giờ' },
  skipped: { rank: 1, Icon: SkipForward, text: 'Bỏ qua' },
  right: { rank: 2, Icon: CircleCheck, text: 'Đúng' },
};
const stateOf = (r: Score): keyof typeof STATES =>
  r.skipped ? 'skipped' : r.timedOut ? 'late' : r.correct ? 'right' : 'missed';

/**
 * "Xem lại từng câu": every question of a finished round, misses first, opened on tap. This is
 * where a photo's credit can be read: a correct answer shows it for 1.2 seconds only.
 */
export function QuickReview({ questions }: { questions: ApiQuestion[] }) {
  const rows = questions
    .flatMap((q, i) => {
      const { result } = q;
      if (!result) return [];
      const state = stateOf(result);
      const right = q.options?.find((o) => o.id === result.correctOption)?.label;
      const lang = optionLang(q);
      const species = speciesBeside(q, result);
      // A skipped question names no option: the species' name is not an answer to it.
      const answer =
        right === undefined && species
          ? { head: 'Loài', text: species }
          : { head: 'Đáp án', text: right ?? result.targetLabel, lang };
      // A code question is named by species and code; a skipped one by what was asked.
      const label = q.type === 'code' ? (result.targetLabel ?? q.prompt) : species;
      const title = label ? { text: label, lang: undefined } : answer;
      return [{ at: i + 1, q, result, state, title, answer }];
    })
    .sort((a, b) => STATES[a.state].rank - STATES[b.state].rank);
  return (
    <>
      <h2 className="haul-heading">Xem lại từng câu</h2>
      <ul className="quick-review">
        {rows.map(({ q, at, result, state, title, answer }) => {
          const { Icon, text } = STATES[state];
          const { asked, goods } = q;
          const code = q.type === 'code';
          const credit = code ? q.image && result.photoSource : result.source;
          return (
            <li key={q.id}>
              <details data-state={state}>
                <summary>
                  <Icon size={20} aria-hidden="true" />
                  <span className="quick-review-name">
                    <small>
                      Câu {at} · {text}
                    </small>
                    <strong lang={title.lang}>{title.text}</strong>
                  </span>
                  <ChevronDown className="quick-review-mark" size={20} aria-hidden="true" />
                </summary>
                <div className="quick-review-body">
                  {asked && (
                    <p>
                      Tên đã hỏi: <span lang={KINDS[asked.lang].lang}>{asked.text}</span>
                    </p>
                  )}
                  {code && !result.skipped && <p>Đã hỏi: {q.prompt}</p>}
                  {!(code && result.skipped) && (
                    <p>
                      <strong>
                        {answer.head}: <span lang={answer.lang}>{answer.text}</span>
                      </strong>
                      <OtherNames names={result.optionNames?.[result.correctOption ?? '']} />
                    </p>
                  )}
                  {goods && !goods.reviewed && <p className="quick-draft">{DRAFT_NOTE}</p>}
                  <p>{resultNote(result)}</p>
                  {code && !result.skipped && <p>{CODE_NOTICE}</p>}
                  {code && result.source && (
                    <div className="pilot-media-credit">
                      <p>Nguồn mã HS: {result.source}</p>
                    </div>
                  )}
                  {credit && <SourceCredit source={credit} />}
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </>
  );
}
