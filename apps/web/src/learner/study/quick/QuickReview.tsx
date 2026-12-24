import { ChevronDown, CircleCheck, CircleX, SkipForward, TimerOff } from 'lucide-react';
import type { ApiQuestion, Score } from '../../../pilot/api';
import { SourceCredit } from '../QuestionView';
import { OtherNames } from './OtherNames';
import { resultNote } from './quickRound';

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
      const answer =
        q.options?.find((o) => o.id === result.correctOption)?.label ?? result.targetLabel;
      const lang = q.voice && (q.voice.kind === 'scientific' ? 'la' : q.voice.kind);
      return [{ id: q.id, at: i + 1, result, state, answer, lang }];
    })
    .sort((a, b) => STATES[a.state].rank - STATES[b.state].rank);
  return (
    <>
      <h2 className="haul-heading">Xem lại từng câu</h2>
      <ul className="quick-review">
        {rows.map(({ id, at, result, state, answer, lang }) => {
          const { Icon, text } = STATES[state];
          return (
            <li key={id}>
              <details data-state={state}>
                <summary>
                  <Icon size={20} aria-hidden="true" />
                  <span className="quick-review-name">
                    <small>
                      Câu {at} · {text}
                    </small>
                    <strong lang={lang}>{answer}</strong>
                  </span>
                  <ChevronDown className="quick-review-mark" size={20} aria-hidden="true" />
                </summary>
                <div className="quick-review-body">
                  <p>
                    <strong>
                      Đáp án: <span lang={lang}>{answer}</span>
                    </strong>
                    <OtherNames names={result.optionNames?.[result.correctOption ?? '']} />
                  </p>
                  <p>{resultNote(result)}</p>
                  {result.source && <SourceCredit source={result.source} />}
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </>
  );
}
